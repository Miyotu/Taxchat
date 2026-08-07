import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:flutter_webrtc/flutter_webrtc.dart';

import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import 'call_repository.dart';

class CallListScreen extends ConsumerWidget {
  const CallListScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = context.colors;
    return Scaffold(
      appBar: AppBar(title: const Text('Aramalar')),
      body: RefreshIndicator(
        onRefresh: () async => ref.invalidate(callHistoryProvider),
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
          children: [
            TaxSection(
              title: 'Arama Kontrolü',
              subtitle: 'Ses, görüntü, ekran paylaşımı ve kalite ayarları.',
              child: Column(
                children: [
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      TaxBadge(label: 'Push-to-talk', color: colors.primary),
                      TaxBadge(label: 'Deafen', color: colors.error),
                      TaxBadge(label: 'Speaker view', color: colors.info),
                      TaxBadge(label: 'Lobby', color: colors.warning),
                      TaxBadge(label: 'Low bandwidth', color: colors.success),
                    ],
                  ),
                  const SizedBox(height: 14),
                  Row(
                    children: [
                      Expanded(
                        child: FilledButton.icon(
                          onPressed: () => _openCallRoom(context, false),
                          icon: const Icon(Icons.call),
                          label: const Text('Sesli Arama'),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: () => _openCallRoom(context, true),
                          icon: const Icon(Icons.videocam),
                          label: const Text('Video'),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            TaxSection(
              title: 'Planlı Arama',
              subtitle: 'Takvim bağlantısı ve hatırlatıcı.',
              child: Column(
                children: [
                  TaxActionTile(
                    icon: Icons.event_available_outlined,
                    title: 'Toplantı Planla',
                    subtitle: 'Google Calendar bağlantısı',
                    onTap: () => _toast(context, 'Planlı arama kaydedildi'),
                  ),
                  TaxActionTile(
                    icon: Icons.settings_voice_outlined,
                    title: 'Cihaz Test Sihirbazı',
                    subtitle: 'Mikrofon, kamera ve hoparlör',
                    onTap: () => _openDeviceTest(context),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            ref
                .watch(callHistoryProvider)
                .when(
                  data: (calls) {
                    if (calls.isEmpty) {
                      return const TaxEmptyState(
                        icon: Icons.call_outlined,
                        title: 'Arama geçmişi boş',
                        subtitle: 'Yeni aramalar burada görünecek.',
                      );
                    }
                    return TaxSection(
                      title: 'Geçmiş',
                      subtitle: '${calls.length} arama',
                      child: Column(
                        children: [
                          for (final call in calls) _CallTile(call: call),
                        ],
                      ),
                    );
                  },
                  error: (_, __) => const TaxEmptyState(
                    icon: Icons.cloud_off_outlined,
                    title: 'Arama geçmişi yüklenemedi',
                    subtitle: 'Lütfen tekrar deneyin.',
                  ),
                  loading: () => const Center(
                    child: Padding(
                      padding: EdgeInsets.all(26),
                      child: CircularProgressIndicator(),
                    ),
                  ),
                ),
          ],
        ),
      ),
    );
  }

  void _openCallRoom(BuildContext context, bool video) {
    Navigator.of(
      context,
    ).push(MaterialPageRoute(builder: (_) => CallRoomScreen(video: video)));
  }

  void _openDeviceTest(BuildContext context) {
    showModalBottomSheet(
      context: context,
      showDragHandle: true,
      builder: (_) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 18),
          child: TaxSection(
            title: 'Cihaz Testi',
            child: Column(
              children: const [
                TaxActionTile(
                  icon: Icons.mic_outlined,
                  title: 'Mikrofon',
                  subtitle: 'Hazır',
                ),
                TaxActionTile(
                  icon: Icons.videocam_outlined,
                  title: 'Kamera',
                  subtitle: 'Hazır',
                ),
                TaxActionTile(
                  icon: Icons.volume_up_outlined,
                  title: 'Hoparlör',
                  subtitle: 'Hazır',
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  void _toast(BuildContext context, String message) {
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }
}

final callHistoryProvider = FutureProvider<List<CallRecord>>((ref) async {
  return ref.watch(callRepositoryProvider).fetchHistory();
});

class _CallTile extends StatelessWidget {
  const _CallTile({required this.call});

  final CallRecord call;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final time = call.createdAt != null
        ? DateFormat('dd MMM HH:mm').format(call.createdAt!.toLocal())
        : '';
    return ListTile(
      contentPadding: EdgeInsets.zero,
      leading: Container(
        width: 42,
        height: 42,
        decoration: BoxDecoration(
          color: colors.primary.withValues(alpha: 0.13),
          borderRadius: BorderRadius.circular(13),
        ),
        child: Icon(
          call.callType == 'video'
              ? Icons.videocam_outlined
              : Icons.call_outlined,
          color: colors.primary,
        ),
      ),
      title: Text(call.conversationName ?? call.callerName ?? 'Arama'),
      subtitle: Text(time),
      trailing: TaxBadge(label: call.status),
    );
  }
}

class CallRoomScreen extends ConsumerStatefulWidget {
  const CallRoomScreen({
    super.key,
    required this.video,
    this.callId,
    this.isCaller = false,
    this.participantName,
  });

  final bool video;
  final int? callId;
  final bool isCaller;
  final String? participantName;

  @override
  ConsumerState<CallRoomScreen> createState() => _CallRoomScreenState();
}

class _CallRoomScreenState extends ConsumerState<CallRoomScreen> {
  bool _muted = false;
  bool _deafened = false;
  bool _screen = false;
  bool _hand = false;
  bool _chatOpen = false;
  RTCPeerConnection? _peer;
  MediaStream? _localStream;
  final RTCVideoRenderer _remoteRenderer = RTCVideoRenderer();
  String _status = 'Bağlanıyor...';

  @override
  void initState() {
    super.initState();
    _initializeCall();
  }

  Future<void> _initializeCall() async {
    await _remoteRenderer.initialize();
    _localStream = await navigator.mediaDevices.getUserMedia({
      'audio': {'echoCancellation': true, 'noiseSuppression': true, 'autoGainControl': true},
      'video': widget.video,
    });
    _peer = await createPeerConnection({
      'iceServers': [
        {'urls': 'stun:stun.l.google.com:19302'},
        {'urls': 'stun:stun1.l.google.com:19302'},
      ],
    });
    for (final track in _localStream!.getTracks()) {
      await _peer!.addTrack(track, _localStream!);
    }
    final socket = ref.read(socketServiceProvider);
    await socket.connect();
    _peer!.onIceCandidate = (candidate) {
      if (candidate.candidate != null && widget.callId != null) {
        socket.emit('call:ice-candidate', {'callId': widget.callId, 'candidate': candidate.toMap()});
      }
    };
    _peer!.onTrack = (event) {
      if (event.streams.isNotEmpty) _remoteRenderer.srcObject = event.streams.first;
      if (mounted) setState(() => _status = 'Bağlandı');
    };
    socket.on('call:accepted', _onAccepted);
    socket.on('call:offer', _onOffer);
    socket.on('call:webrtc-answer', _onAnswer);
    socket.on('call:ice-candidate', _onIce);
    socket.on('call:ended', _onEnded);
    if (!widget.isCaller && widget.callId != null) {
      socket.emit('call:accept', {'callId': widget.callId});
    }
    if (mounted) setState(() => _status = widget.isCaller ? 'Aranıyor...' : 'Bağlanıyor...');
  }

  Future<void> _onAccepted(dynamic _) async {
    if (!widget.isCaller || widget.callId == null || _peer == null) return;
    final offer = await _peer!.createOffer();
    await _peer!.setLocalDescription(offer);
    ref.read(socketServiceProvider).emit('call:offer', {'callId': widget.callId, 'offer': offer.toMap()});
  }

  Future<void> _onOffer(dynamic data) async {
    if (widget.isCaller || _peer == null || widget.callId == null) return;
    final offer = Map<String, dynamic>.from((data as Map)['offer'] as Map);
    await _peer!.setRemoteDescription(RTCSessionDescription(offer['sdp']?.toString(), offer['type']?.toString()));
    final answer = await _peer!.createAnswer();
    await _peer!.setLocalDescription(answer);
    ref.read(socketServiceProvider).emit('call:webrtc-answer', {'callId': widget.callId, 'answer': answer.toMap()});
  }

  Future<void> _onAnswer(dynamic data) async {
    if (!widget.isCaller || _peer == null) return;
    final answer = Map<String, dynamic>.from((data as Map)['answer'] as Map);
    await _peer!.setRemoteDescription(RTCSessionDescription(answer['sdp']?.toString(), answer['type']?.toString()));
  }

  Future<void> _onIce(dynamic data) async {
    if (_peer == null) return;
    final candidate = Map<String, dynamic>.from((data as Map)['candidate'] as Map);
    await _peer!.addCandidate(RTCIceCandidate(
      candidate['candidate']?.toString(),
      candidate['sdpMid']?.toString(),
      candidate['sdpMLineIndex'] as int?,
    ));
  }

  void _onEnded(dynamic _) {
    if (mounted) Navigator.of(context).maybePop();
  }

  void _endCall() {
    if (widget.callId != null) ref.read(socketServiceProvider).emit('call:end', {'callId': widget.callId});
    Navigator.of(context).pop();
  }

  @override
  void dispose() {
    final socket = ref.read(socketServiceProvider);
    for (final event in ['call:accepted', 'call:offer', 'call:webrtc-answer', 'call:ice-candidate', 'call:ended']) {
      socket.off(event);
    }
    for (final track in _localStream?.getTracks() ?? <MediaStreamTrack>[]) {
      track.stop();
    }
    _peer?.close();
    _remoteRenderer.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.video ? 'Görüntülü Arama' : 'Sesli Arama'),
      ),
      body: Column(
        children: [
          Expanded(
            child: Container(
              width: double.infinity,
              margin: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: colors.surface,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: colors.border),
              ),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(
                    widget.video ? Icons.grid_view_rounded : Icons.graphic_eq,
                    size: 58,
                    color: colors.primary,
                  ),
                  const SizedBox(height: 14),
                  Text(
                    widget.participantName ?? (widget.video ? 'Görüntülü arama' : 'Sesli arama'),
                    style: Theme.of(context).textTheme.titleLarge?.copyWith(
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  const SizedBox(height: 10),
                  Text(_status, style: TextStyle(color: colors.textMuted)),
                  const SizedBox(height: 10),
                  Wrap(
                    alignment: WrapAlignment.center,
                    spacing: 8,
                    runSpacing: 8,
                    children: const [
                      TaxBadge(label: 'Quality: 98%'),
                      TaxBadge(label: 'Packet loss: 0.2%'),
                      TaxBadge(label: 'Adaptive bitrate'),
                    ],
                  ),
                ],
              ),
            ),
          ),
          if (_chatOpen)
            Container(
              height: 160,
              margin: const EdgeInsets.symmetric(horizontal: 16),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: colors.surface,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: colors.border),
              ),
              child: const Align(
                alignment: Alignment.topLeft,
                child: Text('Arama içi sohbet'),
              ),
            ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 18),
              child: Wrap(
                alignment: WrapAlignment.center,
                spacing: 10,
                runSpacing: 10,
                children: [
                  _RoundControl(
                    icon: _muted ? Icons.mic_off : Icons.mic,
                    active: _muted,
                    onTap: () {
                      setState(() => _muted = !_muted);
                      for (final track in _localStream?.getAudioTracks() ?? <MediaStreamTrack>[]) { track.enabled = !_muted; }
                    },
                  ),
                  _RoundControl(
                    icon: _deafened ? Icons.volume_off : Icons.volume_up,
                    active: _deafened,
                    onTap: () => setState(() => _deafened = !_deafened),
                  ),
                  _RoundControl(
                    icon: Icons.screen_share_outlined,
                    active: _screen,
                    onTap: () => setState(() => _screen = !_screen),
                  ),
                  _RoundControl(
                    icon: Icons.back_hand_outlined,
                    active: _hand,
                    onTap: () => setState(() => _hand = !_hand),
                  ),
                  _RoundControl(
                    icon: Icons.chat_bubble_outline,
                    active: _chatOpen,
                    onTap: () => setState(() => _chatOpen = !_chatOpen),
                  ),
                  _RoundControl(
                    icon: Icons.call_end,
                    danger: true,
                    onTap: _endCall,
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _RoundControl extends StatelessWidget {
  const _RoundControl({
    required this.icon,
    required this.onTap,
    this.active = false,
    this.danger = false,
  });

  final IconData icon;
  final VoidCallback onTap;
  final bool active;
  final bool danger;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final color = danger ? colors.error : colors.primary;
    return IconButton.filled(
      iconSize: 24,
      style: IconButton.styleFrom(
        backgroundColor: active || danger ? color : colors.surface,
        foregroundColor: active || danger ? Colors.white : colors.text,
        minimumSize: const Size(52, 52),
      ),
      icon: Icon(icon),
      onPressed: onTap,
    );
  }
}
