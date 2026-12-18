import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_webrtc/flutter_webrtc.dart';

import '../../core/app_nav.dart';
import '../../core/providers.dart';
import '../../core/socket_service.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../servers/server_voice.dart';
import 'rtc_support.dart';

/// Aramayı başlatır; sunucu arama numarasını verince arama ekranını açar.
Future<void> startUserCall({
  required int targetUserId,
  required String name,
  required bool video,
  int? conversationId,
  String? avatarUrl,
}) async {
  final socket = appContainer.read(socketServiceProvider);
  await socket.connect();
  final reply = Completer<int?>();
  void onInitiated(dynamic data) {
    if (data is Map && !reply.isCompleted) {
      reply.complete(int.tryParse('${data['callId']}'));
    }
  }

  socket.on('call:initiated', onInitiated);
  socket.emit('call:initiate', {
    'targetUserId': targetUserId,
    'callType': video ? 'video' : 'voice',
    'conversationId': conversationId,
  });
  final callId = await reply.future.timeout(
    const Duration(seconds: 10),
    onTimeout: () => null,
  );
  socket.off('call:initiated', onInitiated);
  if (callId == null) {
    toast('Arama başlatılamadı');
    return;
  }
  await pushPage(
    CallRoomScreen(
      video: video,
      callId: callId,
      isCaller: true,
      participantName: name,
      participantAvatar: avatarUrl,
    ),
  );
}

class CallRoomScreen extends ConsumerStatefulWidget {
  const CallRoomScreen({
    super.key,
    required this.video,
    required this.callId,
    this.isCaller = false,
    this.participantName,
    this.participantAvatar,
  });

  final bool video;
  final int callId;
  final bool isCaller;
  final String? participantName;
  final String? participantAvatar;

  @override
  ConsumerState<CallRoomScreen> createState() => _CallRoomScreenState();
}

class _CallRoomScreenState extends ConsumerState<CallRoomScreen> {
  static const _self = 0;
  static const _other = 1;

  late final SocketService _socket;
  final _localRenderer = RTCVideoRenderer();
  final _meter = SpeakingMeter();
  MediaStream? _microphone;
  MediaStream? _camera;
  RtcPeer? _peer;
  Timer? _levels;
  bool _muted = false;
  bool _deafened = false;
  bool _remoteMuted = false;
  bool _remoteVideoOff = false;
  bool _ended = false;
  late bool _speaker = widget.video;
  String? _presenter;
  String _status = 'Bağlanıyor...';

  late final Map<String, SocketHandler> _bindings = {
    'call:accepted': _onAccepted,
    'call:offer': _onOffer,
    'call:webrtc-answer': _onAnswer,
    'call:ice-candidate': _onIce,
    'call:audio-toggled': (data) =>
        _update(() => _remoteMuted = data is Map && data['isMuted'] == true),
    'call:video-toggled': (data) => _update(
      () => _remoteVideoOff = data is Map && data['isVideoOff'] == true,
    ),
    'call:screen-share-started': (data) => _update(
      () => _presenter = data is Map && data['userName'] != null
          ? '${data['userName']}'
          : widget.participantName ?? 'Karşı taraf',
    ),
    'call:screen-share-stopped': (_) => _update(() => _presenter = null),
    'call:ended': (data) => _remoteEnd(data, 'Arama sonlandırıldı'),
    'call:user-left': (data) =>
        _remoteEnd(data, 'Karşı taraf aramadan ayrıldı'),
    'call:declined': (data) => _remoteEnd(data, 'Arama reddedildi'),
    'call:timeout': (data) => _remoteEnd(data, 'Arama yanıtlanmadı'),
  };

  @override
  void initState() {
    super.initState();
    _socket = ref.read(socketServiceProvider);
    // Aynı anda hem ses kanalında hem aramada olunmaz.
    ref.read(serverVoiceProvider).leave();
    _bindings.forEach(_socket.on);
    _start();
  }

  void _update(VoidCallback change) {
    if (mounted) setState(change);
  }

  Future<void> _start() async {
    try {
      await _localRenderer.initialize();
      final microphone = await openMicrophone();
      if (_ended) return stopStream(microphone);
      _microphone = microphone;
      final peer = await RtcPeer.create(
        microphone: microphone,
        onIce: (candidate) => _socket.emit('call:ice-candidate', {
          'callId': widget.callId,
          'candidate': candidate,
        }),
        onChange: () => _update(() {}),
        onState: _onPeerState,
      );
      if (_ended) return peer.close();
      _peer = peer;
      if (widget.video) await _setCamera(true);
      await Helper.setSpeakerphoneOn(_speaker);
      _levels = Timer.periodic(
        const Duration(milliseconds: 250),
        (_) => _readLevels(),
      );
      if (!widget.isCaller) {
        _socket.emit('call:accept', {'callId': widget.callId});
      }
      _update(
        () => _status = widget.isCaller ? 'Aranıyor...' : 'Bağlanıyor...',
      );
    } catch (_) {
      _finish('Mikrofon veya kamera erişimi sağlanamadı', notify: true);
    }
  }

  Future<void> _readLevels() async {
    try {
      final levels = await _peer?.audioLevels();
      if (levels == null || !mounted) return;
      if (_meter.update({
        _self: _muted ? 0 : levels.local,
        _other: levels.remote,
      })) {
        setState(() {});
      }
    } catch (_) {
      // Bağlantı kapanırken istatistik okunamayabilir.
    }
  }

  bool _isThisCall(dynamic data) =>
      data is Map &&
      (data['callId'] == null || '${data['callId']}' == '${widget.callId}');

  Future<void> _onAccepted(dynamic data) async {
    if (!_isThisCall(data) || !widget.isCaller) return;
    // Mikrofon izni beklenirken yanıt gelmiş olabilir.
    for (var i = 0; i < 100 && _peer == null && !_ended; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 100));
    }
    final peer = _peer;
    if (peer == null) return;
    _update(() => _status = 'Bağlanıyor...');
    _socket.emit('call:offer', {
      'callId': widget.callId,
      'offer': await peer.offer(),
    });
  }

  // Masaüstü, ekran paylaşımı başlayınca yeni bir teklif gönderir; arayan
  // taraf da olsak yanıtlarız.
  Future<void> _onOffer(dynamic data) async {
    final peer = _peer;
    if (!_isThisCall(data) || peer == null || !peer.isStable) return;
    _socket.emit('call:webrtc-answer', {
      'callId': widget.callId,
      'answer': await peer.answer(data['offer']),
    });
  }

  Future<void> _onAnswer(dynamic data) async {
    if (_isThisCall(data)) await _peer?.accept(data['answer']);
  }

  Future<void> _onIce(dynamic data) async {
    if (_isThisCall(data)) await _peer?.addIce(data['candidate']);
  }

  void _onPeerState(RTCPeerConnectionState state) {
    if (state == RTCPeerConnectionState.RTCPeerConnectionStateConnected) {
      _update(() => _status = 'Bağlandı');
      _announce();
    } else if (state == RTCPeerConnectionState.RTCPeerConnectionStateFailed) {
      _finish('Bağlantı kesildi', notify: true);
    }
  }

  void _announce() {
    _socket
      ..emit('call:toggle-audio', {'callId': widget.callId, 'isMuted': _muted})
      ..emit('call:toggle-video', {
        'callId': widget.callId,
        'isVideoOff': _camera == null,
      });
  }

  void _remoteEnd(dynamic data, String message) {
    if (_isThisCall(data)) {
      _finish(message, notify: message.contains('ayrıldı'));
    }
  }

  /// [notify]: sunucuya da haber ver (aramayı karşı taraf kapatmadıysa).
  void _finish(String? message, {bool notify = false}) {
    if (_ended) return;
    _ended = true;
    if (notify) _socket.emit('call:end', {'callId': widget.callId});
    if (message != null) toast(message);
    if (mounted) Navigator.of(context).pop();
  }

  void _toggleMute() {
    setState(() => _muted = !_muted);
    for (final track in _microphone?.getAudioTracks() ?? <MediaStreamTrack>[]) {
      track.enabled = !_muted;
    }
    _announce();
  }

  Future<void> _toggleDeafen() async {
    setState(() => _deafened = !_deafened);
    await _peer?.setRemoteAudio(!_deafened);
  }

  Future<void> _toggleSpeaker() async {
    setState(() => _speaker = !_speaker);
    await Helper.setSpeakerphoneOn(_speaker);
  }

  Future<void> _setCamera(bool on) async {
    try {
      if (on) {
        final camera = await openCamera();
        _camera = camera;
        _localRenderer.srcObject = camera;
        await _peer?.setOutgoingVideo(camera.getVideoTracks().first);
      } else {
        final camera = _camera;
        _camera = null;
        _localRenderer.srcObject = null;
        await _peer?.setOutgoingVideo(null);
        await stopStream(camera);
      }
      _update(() {});
      _announce();
    } catch (_) {
      toast('Kamera açılamadı');
    }
  }

  @override
  void dispose() {
    if (!_ended) {
      _ended = true;
      _socket.emit('call:end', {'callId': widget.callId});
    }
    _bindings.forEach(_socket.off);
    _levels?.cancel();
    unawaited(_release());
    super.dispose();
  }

  Future<void> _release() async {
    await _peer?.close();
    await stopStream(_microphone);
    await stopStream(_camera);
    _localRenderer.srcObject = null;
    await _localRenderer.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final name = widget.participantName ?? 'Katılımcı';
    final renderer = _peer?.renderer;
    final hasVideo =
        renderer?.srcObject != null &&
        renderer!.videoWidth > 0 &&
        (_presenter != null || !_remoteVideoOff);

    return Scaffold(
      backgroundColor: colors.background,
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                children: [
                  Text(
                    name,
                    style: const TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  Text(
                    _presenter != null
                        ? '$_presenter ekranını paylaşıyor'
                        : _status,
                    style: TextStyle(color: colors.textMuted),
                  ),
                ],
              ),
            ),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                child: Stack(
                  children: [
                    Positioned.fill(
                      child: CallTile(
                        name: name,
                        avatarUrl: widget.participantAvatar,
                        renderer: hasVideo ? renderer : null,
                        contain: _presenter != null,
                        speaking: _meter.speaking.contains(_other),
                        muted: _remoteMuted,
                        avatarRadius: 56,
                      ),
                    ),
                    Positioned(
                      right: 12,
                      bottom: 12,
                      width: 108,
                      height: 150,
                      child: CallTile(
                        name: 'Sen',
                        avatarUrl: ref
                            .watch(authControllerProvider)
                            .user
                            ?.avatarUrl,
                        renderer: _camera == null ? null : _localRenderer,
                        mirror: true,
                        speaking: _meter.speaking.contains(_self),
                        muted: _muted,
                        avatarRadius: 24,
                      ),
                    ),
                  ],
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(18),
              child: Wrap(
                spacing: 10,
                children: [
                  CallControl(
                    tooltip: _muted ? 'Mikrofonu aç' : 'Mikrofonu kapat',
                    icon: _muted ? Icons.mic_off : Icons.mic,
                    active: _muted,
                    onTap: _toggleMute,
                  ),
                  CallControl(
                    tooltip: _deafened ? 'Sesi aç' : 'Sağırlaştır',
                    icon: _deafened ? Icons.headset_off : Icons.headset,
                    active: _deafened,
                    onTap: _toggleDeafen,
                  ),
                  CallControl(
                    tooltip: 'Hoparlör',
                    icon: _speaker ? Icons.volume_up : Icons.phone_in_talk,
                    onTap: _toggleSpeaker,
                  ),
                  CallControl(
                    tooltip: _camera == null ? 'Kamerayı aç' : 'Kamerayı kapat',
                    icon: _camera == null ? Icons.videocam_off : Icons.videocam,
                    onTap: () => _setCamera(_camera == null),
                  ),
                  CallControl(
                    tooltip: 'Aramayı bitir',
                    icon: Icons.call_end,
                    danger: true,
                    onTap: () => _finish(null, notify: true),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Arama ve ses kanalındaki katılımcı kutusu; konuşurken yeşil halka yanar.
class CallTile extends StatelessWidget {
  const CallTile({
    super.key,
    required this.name,
    this.suffix = '',
    this.avatarUrl,
    this.renderer,
    this.contain = false,
    this.mirror = false,
    this.speaking = false,
    this.muted = false,
    this.live = false,
    this.avatarRadius = 32,
  });

  final String name;

  /// Ad etiketine eklenir ("(sen)"); baş harflere karışmaz.
  final String suffix;
  final String? avatarUrl;
  final RTCVideoRenderer? renderer;

  /// Ekran paylaşımında görüntü kırpılmaz.
  final bool contain;
  final bool mirror;
  final bool speaking;
  final bool muted;
  final bool live;
  final double avatarRadius;

  static const _ring = Color(0xFF23A55A);

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return AnimatedContainer(
      duration: const Duration(milliseconds: 120),
      clipBehavior: Clip.antiAlias,
      foregroundDecoration: BoxDecoration(
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: speaking ? _ring : colors.hairline,
          width: speaking ? 3 : 1,
        ),
      ),
      decoration: BoxDecoration(
        color: colors.card,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Stack(
        fit: StackFit.expand,
        children: [
          if (renderer != null)
            RTCVideoView(
              renderer!,
              mirror: mirror,
              objectFit: contain
                  ? RTCVideoViewObjectFit.RTCVideoViewObjectFitContain
                  : RTCVideoViewObjectFit.RTCVideoViewObjectFitCover,
            )
          else
            Center(
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 120),
                padding: const EdgeInsets.all(3),
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  border: Border.all(
                    color: speaking ? _ring : Colors.transparent,
                    width: 3,
                  ),
                ),
                child: TaxAvatar(
                  name: name,
                  avatarUrl: avatarUrl,
                  radius: avatarRadius,
                ),
              ),
            ),
          Positioned(
            left: 8,
            bottom: 8,
            right: 8,
            child: Align(
              alignment: Alignment.bottomLeft,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                decoration: BoxDecoration(
                  color: Colors.black.withValues(alpha: 0.6),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Flexible(
                      child: Text(
                        '$name$suffix',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                    if (muted) ...[
                      const SizedBox(width: 5),
                      const Icon(
                        Icons.mic_off,
                        size: 13,
                        color: Color(0xFFF23F43),
                        semanticLabel: 'Mikrofon kapalı',
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
          if (live)
            const Positioned(
              top: 8,
              right: 8,
              child: LiveTag(label: 'YAYINDA'),
            ),
        ],
      ),
    );
  }
}

class LiveTag extends StatelessWidget {
  const LiveTag({super.key, required this.label});

  final String label;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
    decoration: BoxDecoration(
      color: const Color(0xFFF23F43),
      borderRadius: BorderRadius.circular(5),
    ),
    child: Text(
      label,
      style: const TextStyle(
        color: Colors.white,
        fontSize: 9.5,
        fontWeight: FontWeight.w800,
      ),
    ),
  );
}

class CallControl extends StatelessWidget {
  const CallControl({
    super.key,
    required this.tooltip,
    required this.icon,
    required this.onTap,
    this.active = false,
    this.danger = false,
  });

  final String tooltip;
  final IconData icon;
  final VoidCallback onTap;
  final bool active;
  final bool danger;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final filled = active || danger;
    return IconButton.filled(
      tooltip: tooltip,
      iconSize: 24,
      style: IconButton.styleFrom(
        backgroundColor: filled
            ? Color.lerp(Colors.black, colors.error, 0.8)
            : colors.card,
        foregroundColor: filled ? Colors.white : colors.text,
        minimumSize: const Size(52, 52),
      ),
      icon: Icon(icon),
      onPressed: onTap,
    );
  }
}
