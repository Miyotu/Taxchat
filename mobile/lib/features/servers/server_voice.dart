import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_webrtc/flutter_webrtc.dart';

import '../../core/app_nav.dart';
import '../../core/providers.dart';
import '../../core/socket_service.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../calls/call_room_screen.dart';
import '../calls/rtc_support.dart';
import 'server_models.dart';
import 'server_store.dart';

final serverVoiceProvider = ChangeNotifierProvider<ServerVoiceController>((
  ref,
) {
  final userId = ref.watch(
    authControllerProvider.select((state) => state.user?.id),
  );
  return ServerVoiceController(ref.watch(socketServiceProvider), userId ?? 0);
});

/// Sunucu ses kanalı (server/src/socket/serverVoiceHandler.js).
///
/// Masaüstündeki VoiceChannelManager ile aynı protokol: kanal `srv-<id>` ile
/// adreslenir, odadakiler yeni gelene teklif gönderir.
class ServerVoiceController extends ChangeNotifier {
  ServerVoiceController(this._socket, this.ownUserId) {
    _bindings.forEach(_socket.on);
  }

  final SocketService _socket;
  final int ownUserId;

  int? channelId;
  int? serverId;
  String channelName = '';
  String serverName = '';
  bool joining = false;
  bool muted = false;
  bool deafened = false;
  bool _mutedByDeafen = false;
  bool speakerOn = true;

  final Map<int, VoicePerson> participants = {};
  final Map<int, Future<RtcPeer>> _peers = {};
  final Map<int, RtcPeer> _ready = {};
  final _meter = SpeakingMeter();
  MediaStream? _microphone;
  MediaStream? _camera;
  RTCVideoRenderer? localRenderer;
  Timer? _levels;
  bool _disposed = false;

  bool get cameraOn => _camera != null;
  Set<int> get speaking => _meter.speaking;
  String get _roomId => 'srv-$channelId';

  late final Map<String, SocketHandler> _bindings = {
    'connect': _onReconnect,
    'voice:joined': _onJoined,
    'voice:user-joined': _onUserJoined,
    'voice:user-left': _onUserLeft,
    'voice:user-mute-changed': _onState,
    'voice:user-deafen-changed': _onState,
    'voice:user-video-changed': _onState,
    'voice:user-stream-changed': _onState,
    'voice:offer': _onOffer,
    'voice:answer': _onAnswer,
    'voice:ice-candidate': _onIce,
    'voice:error': _onError,
    'voice:removed': _onRemoved,
    'server:removed': (data) {
      if (data is Map && _id(data['serverId']) == serverId) leave();
    },
  };

  static int _id(dynamic value) => int.tryParse('$value') ?? 0;

  void _changed() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _bindings.forEach(_socket.off);
    unawaited(leave());
    super.dispose();
  }

  /// Uzak görüntü gerçekten kare gönderiyorsa çizer, yoksa null.
  RTCVideoRenderer? videoOf(VoicePerson person) {
    if (person.id == ownUserId) return cameraOn ? localRenderer : null;
    if (!person.isVideoOn && !person.isStreaming) return null;
    final renderer = _ready[person.id]?.renderer;
    return renderer?.srcObject != null && renderer!.videoWidth > 0
        ? renderer
        : null;
  }

  Future<void> join(CommunityServer server, ServerChannel channel) async {
    if (channelId == channel.id || joining) return;
    if (channelId != null) await leave();
    joining = true;
    _changed();
    try {
      _microphone = await openMicrophone();
    } catch (_) {
      joining = false;
      _changed();
      toast('Mikrofon erişimi sağlanamadı');
      return;
    }
    channelId = channel.id;
    serverId = server.id;
    channelName = channel.name;
    serverName = server.name;
    await _socket.connect();
    _socket.emit('voice:join', {'channelId': _roomId});
    try {
      await Helper.setSpeakerphoneOn(speakerOn);
    } catch (_) {
      // Hoparlör seçimi olmayan cihazlarda varsayılan çıkış kullanılır.
    }
    _levels = Timer.periodic(
      const Duration(milliseconds: 250),
      (_) => _readLevels(),
    );
    _changed();
  }

  Future<void> leave() async {
    if (channelId == null) return;
    _socket.emit('voice:leave', null);
    await _teardown();
  }

  Future<void> _teardown() async {
    channelId = null;
    serverId = null;
    joining = false;
    muted = false;
    deafened = false;
    _mutedByDeafen = false;
    participants.clear();
    _levels?.cancel();
    _meter.update(const {});
    final microphone = _microphone;
    final camera = _camera;
    final preview = localRenderer;
    _microphone = null;
    _camera = null;
    localRenderer = null;
    _changed();
    await _closePeers();
    await stopStream(microphone);
    await stopStream(camera);
    preview?.srcObject = null;
    await preview?.dispose();
  }

  Future<void> _closePeers() async {
    final peers = [..._peers.values];
    _peers.clear();
    _ready.clear();
    for (final peer in peers) {
      try {
        await (await peer).close();
      } catch (_) {
        // Kurulamamış bağlantının kapatılacak bir şeyi yoktur.
      }
    }
  }

  Future<void> _closePeer(int userId) async {
    _ready.remove(userId);
    final peer = _peers.remove(userId);
    if (peer != null) await (await peer).close();
  }

  // ---- Denetimler ----

  void toggleMute() {
    muted = !muted;
    _mutedByDeafen = false;
    _applyMute();
  }

  /// Sağırlaştırmak mikrofonu da kapatır; geri açınca mikrofon da geri gelir.
  Future<void> toggleDeafen() async {
    deafened = !deafened;
    if (deafened && !muted) {
      muted = true;
      _mutedByDeafen = true;
    } else if (!deafened && _mutedByDeafen) {
      muted = false;
      _mutedByDeafen = false;
    }
    _socket.emit('voice:toggle-deafen', {'isDeafened': deafened});
    _applyMute();
    for (final peer in _ready.values) {
      await peer.setRemoteAudio(!deafened);
    }
  }

  void _applyMute() {
    for (final track in _microphone?.getAudioTracks() ?? <MediaStreamTrack>[]) {
      track.enabled = !muted;
    }
    _socket.emit('voice:toggle-mute', {'isMuted': muted});
    participants[ownUserId]?.isMuted = muted;
    _changed();
  }

  Future<void> toggleSpeaker() async {
    speakerOn = !speakerOn;
    _changed();
    await Helper.setSpeakerphoneOn(speakerOn);
  }

  Future<void> toggleCamera() async {
    if (channelId == null) return;
    try {
      if (_camera == null) {
        final camera = await openCamera();
        final preview = RTCVideoRenderer();
        await preview.initialize();
        preview.srcObject = camera;
        _camera = camera;
        localRenderer = preview;
      } else {
        final camera = _camera;
        final preview = localRenderer;
        _camera = null;
        localRenderer = null;
        _changed();
        for (final peer in _ready.values) {
          await peer.setOutgoingVideo(null);
        }
        preview?.srcObject = null;
        await stopStream(camera);
        await preview?.dispose();
      }
      final track = _camera?.getVideoTracks().firstOrNull;
      for (final peer in _ready.values) {
        await peer.setOutgoingVideo(track);
      }
      _socket.emit('voice:toggle-video', {'isVideoOn': cameraOn});
      participants[ownUserId]?.isVideoOn = cameraOn;
      _changed();
    } catch (_) {
      toast('Kamera açılamadı');
    }
  }

  // ---- Sinyalleşme ----

  Future<RtcPeer> _peer(int userId) => _peers[userId] ??= _createPeer(userId);

  Future<RtcPeer> _createPeer(int userId) async {
    final peer = await RtcPeer.create(
      microphone: _microphone!,
      onIce: (candidate) => _socket.emit('voice:ice-candidate', {
        'channelId': _roomId,
        'targetUserId': userId,
        'candidate': candidate,
      }),
      onChange: _changed,
    );
    peer.remoteAudioEnabled = !deafened;
    final track = _camera?.getVideoTracks().firstOrNull;
    if (track != null) await peer.setOutgoingVideo(track);
    if (_peers.containsKey(userId)) _ready[userId] = peer;
    return peer;
  }

  bool _isThisRoom(dynamic data) =>
      channelId != null &&
      data is Map &&
      (data['channelId'] == null || '${data['channelId']}' == _roomId);

  // Aynı hesap masaüstünde başka bir ses kanalında olabilir; sinyaller bu
  // cihaza da ulaşır. Yalnızca bu odadakiler işlenir.
  int? _sender(dynamic data) {
    if (!_isThisRoom(data)) return null;
    final id = _id(data['fromUserId']);
    return id != ownUserId && participants.containsKey(id) ? id : null;
  }

  Future<void> _onReconnect(dynamic _) async {
    if (channelId == null) return;
    await _closePeers();
    participants.clear();
    _socket.emit('voice:join', {'channelId': _roomId});
    _changed();
  }

  void _onJoined(dynamic data) {
    if (!_isThisRoom(data)) return;
    joining = false;
    participants
      ..clear()
      ..addEntries(
        VoicePerson.list(data['participants']).map((p) => MapEntry(p.id, p)),
      );
    if (muted) _applyMute();
    _changed();
  }

  Future<void> _onUserJoined(dynamic data) async {
    if (!_isThisRoom(data) || data['user'] is! Map) return;
    final person = VoicePerson.fromJson(
      Map<String, dynamic>.from(data['user'] as Map),
    );
    if (person.id == ownUserId) return;
    participants[person.id] = person;
    _changed();
    await _closePeer(person.id); // yeniden bağlanan üyenin eski bağlantısı
    try {
      final offer = await (await _peer(person.id)).offer();
      _socket.emit('voice:offer', {
        'channelId': _roomId,
        'targetUserId': person.id,
        'offer': offer,
      });
    } catch (error) {
      debugPrint('Voice offer failed: $error');
    }
  }

  Future<void> _onUserLeft(dynamic data) async {
    if (!_isThisRoom(data)) return;
    final userId = _id(data['userId']);
    participants.remove(userId);
    _changed();
    await _closePeer(userId);
  }

  void _onState(dynamic data) {
    if (channelId == null || data is! Map) return;
    final person = participants[_id(data['userId'])];
    if (person == null) return;
    if (data['isMuted'] is bool) person.isMuted = data['isMuted'] as bool;
    if (data['isDeafened'] is bool) {
      person.isDeafened = data['isDeafened'] as bool;
    }
    if (data['isVideoOn'] is bool) person.isVideoOn = data['isVideoOn'] as bool;
    if (data['isStreaming'] is bool) {
      person.isStreaming = data['isStreaming'] as bool;
    }
    _changed();
  }

  Future<void> _onOffer(dynamic data) async {
    final userId = _sender(data);
    if (userId == null) return;
    try {
      final answer = await (await _peer(userId)).answer(data['offer']);
      _socket.emit('voice:answer', {
        'channelId': _roomId,
        'targetUserId': userId,
        'answer': answer,
      });
    } catch (error) {
      debugPrint('Voice answer failed: $error');
    }
  }

  Future<void> _onAnswer(dynamic data) async {
    final userId = _sender(data);
    if (userId != null) await (await _peers[userId])?.accept(data['answer']);
  }

  Future<void> _onIce(dynamic data) async {
    final userId = _sender(data);
    if (userId != null) await (await _peer(userId)).addIce(data['candidate']);
  }

  void _onError(dynamic data) {
    if (channelId == null) return;
    toast(data is Map ? '${data['message']}' : 'Ses kanalına katılınamadı');
    if (joining) unawaited(_teardown());
  }

  void _onRemoved(dynamic data) {
    if (!_isThisRoom(data)) return;
    toast(data['message']?.toString() ?? 'Ses kanalından çıkarıldınız');
    unawaited(_teardown());
  }

  Future<void> _readLevels() async {
    final levels = <int, double>{};
    var own = 0.0;
    for (final entry in [..._ready.entries]) {
      try {
        final level = await entry.value.audioLevels();
        levels[entry.key] = level.remote;
        if (level.local > own) own = level.local;
      } catch (_) {
        // Bağlantı bu arada kapanmış olabilir.
      }
    }
    levels[ownUserId] = muted ? 0 : own;
    if (channelId != null && _meter.update(levels)) _changed();
  }
}

/// Ses kanalı sahnesi: katılmadan önce lobi, sonra katılımcı ızgarası.
class ServerVoiceScreen extends ConsumerWidget {
  const ServerVoiceScreen({super.key, required this.channelId});

  final int channelId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = context.colors;
    final voice = ref.watch(serverVoiceProvider);
    final server = ref.watch(serverStoreProvider).active;
    final channel = server?.channel(channelId);
    final joined = voice.channelId == channelId && !voice.joining;

    return Scaffold(
      backgroundColor: colors.background,
      appBar: AppBar(
        title: Row(
          children: [
            Icon(Icons.volume_up_outlined, color: colors.textMuted, size: 20),
            const SizedBox(width: 8),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(channel?.name ?? voice.channelName),
                  Text(
                    server?.name ?? voice.serverName,
                    style: TextStyle(color: colors.textMuted, fontSize: 12),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
      body: SafeArea(
        child: joined
            ? _VoiceStage(voice: voice)
            : _VoiceLobby(
                people: server?.voicePresence[channelId] ?? const [],
                name: channel?.name ?? 'Ses kanalı',
                joining: voice.joining,
                inOther: voice.channelId != null && !voice.joining,
                userLimit: channel?.userLimit ?? 0,
                canConnect: channel?.canConnect ?? true,
                ignoresLimit: server?.can('manageChannels') ?? false,
                onJoin: server == null || channel == null
                    ? null
                    : () => voice.join(server, channel),
              ),
      ),
    );
  }
}

class _VoiceLobby extends StatelessWidget {
  const _VoiceLobby({
    required this.people,
    required this.name,
    required this.joining,
    required this.inOther,
    required this.userLimit,
    required this.canConnect,
    required this.ignoresLimit,
    required this.onJoin,
  });

  final List<VoicePerson> people;
  final String name;
  final bool joining;
  final bool inOther;
  final int userLimit;
  final bool canConnect;

  /// Kanalları yönetebilenler dolu kanala da girebilir.
  final bool ignoresLimit;
  final VoidCallback? onJoin;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final full = userLimit > 0 && people.length >= userLimit && !ignoresLimit;
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(
          children: [
            Icon(Icons.volume_up_outlined, size: 56, color: colors.primary),
            const SizedBox(height: 14),
            Text(
              name,
              style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 6),
            Text(
              people.isEmpty
                  ? 'Şu an kanalda kimse yok. İlk katılan sen ol!'
                  : '${people.length}${userLimit > 0 ? '/$userLimit' : ''} '
                        'kişi kanalda',
              textAlign: TextAlign.center,
              style: TextStyle(color: colors.textMuted),
            ),
            const SizedBox(height: 16),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final person in people)
                  TaxAvatar(
                    name: person.displayName,
                    avatarUrl: person.avatarUrl,
                    radius: 20,
                  ),
              ],
            ),
            const SizedBox(height: 22),
            FilledButton.icon(
              onPressed: joining || full || !canConnect ? null : onJoin,
              icon: const Icon(Icons.call),
              label: Text(
                !canConnect
                    ? 'Bağlanma yetkin yok'
                    : full
                    ? 'Kanal dolu'
                    : joining
                    ? 'Bağlanıyor…'
                    : inOther
                    ? 'Bu kanala geç'
                    : 'Ses kanalına katıl',
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _VoiceStage extends StatelessWidget {
  const _VoiceStage({required this.voice});

  final ServerVoiceController voice;

  Widget _tile(VoicePerson person, {bool focus = false}) {
    final own = person.id == voice.ownUserId;
    return CallTile(
      name: person.displayName,
      suffix: own ? ' (sen)' : '',
      avatarUrl: person.avatarUrl,
      // Ekranını paylaşanın görüntüsü yalnızca büyük sahnede çizilir.
      renderer: person.isStreaming && !focus ? null : voice.videoOf(person),
      contain: focus,
      mirror: own,
      speaking: voice.speaking.contains(person.id),
      muted: own ? voice.muted : person.isMuted,
      live: person.isStreaming,
    );
  }

  @override
  Widget build(BuildContext context) {
    final people = voice.participants.values.toList();
    final streamer = people
        .where((p) => p.isStreaming && p.id != voice.ownUserId)
        .firstOrNull;
    return Column(
      children: [
        if (streamer != null) ...[
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 6),
            child: AspectRatio(
              aspectRatio: 16 / 9,
              child: _tile(streamer, focus: true),
            ),
          ),
          Text(
            '${streamer.displayName} ekranını paylaşıyor',
            style: TextStyle(color: context.colors.textMuted, fontSize: 12.5),
          ),
        ],
        Expanded(
          child: GridView.count(
            padding: const EdgeInsets.all(12),
            crossAxisCount: people.length < 3 && streamer == null ? 1 : 2,
            mainAxisSpacing: 10,
            crossAxisSpacing: 10,
            childAspectRatio: people.length < 3 && streamer == null
                ? 16 / 10
                : 1.15,
            children: [for (final person in people) _tile(person)],
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 6, 12, 16),
          child: Wrap(
            spacing: 10,
            children: [
              CallControl(
                tooltip: voice.muted ? 'Mikrofonu aç' : 'Mikrofonu kapat',
                icon: voice.muted ? Icons.mic_off : Icons.mic,
                active: voice.muted,
                onTap: voice.toggleMute,
              ),
              CallControl(
                tooltip: voice.deafened ? 'Sesi aç' : 'Sağırlaştır',
                icon: voice.deafened ? Icons.headset_off : Icons.headset,
                active: voice.deafened,
                onTap: voice.toggleDeafen,
              ),
              CallControl(
                tooltip: 'Hoparlör',
                icon: voice.speakerOn ? Icons.volume_up : Icons.phone_in_talk,
                onTap: voice.toggleSpeaker,
              ),
              CallControl(
                tooltip: voice.cameraOn ? 'Kamerayı kapat' : 'Kamerayı aç',
                icon: voice.cameraOn ? Icons.videocam : Icons.videocam_off,
                onTap: voice.toggleCamera,
              ),
              CallControl(
                tooltip: 'Kanaldan ayrıl',
                icon: Icons.call_end,
                danger: true,
                onTap: voice.leave,
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// Ses kanalına bağlıyken kanal listesinin altında duran çubuk.
class VoiceBar extends ConsumerWidget {
  const VoiceBar({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = context.colors;
    final voice = ref.watch(serverVoiceProvider);
    final channelId = voice.channelId;
    if (channelId == null) return const SizedBox.shrink();
    return Material(
      color: colors.card,
      child: InkWell(
        onTap: () => pushPage(ServerVoiceScreen(channelId: channelId)),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 6, 6, 6),
          child: Row(
            children: [
              const Icon(
                Icons.signal_cellular_alt,
                size: 18,
                color: Color(0xFF23A55A),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Ses bağlandı',
                      style: TextStyle(
                        color: Color(0xFF23A55A),
                        fontSize: 13,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      '${voice.channelName} / ${voice.serverName}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: colors.textMuted, fontSize: 12),
                    ),
                  ],
                ),
              ),
              IconButton(
                tooltip: voice.muted ? 'Mikrofonu aç' : 'Mikrofonu kapat',
                onPressed: voice.toggleMute,
                icon: Icon(
                  voice.muted ? Icons.mic_off : Icons.mic,
                  size: 20,
                  color: voice.muted ? colors.error : colors.textMuted,
                ),
              ),
              IconButton(
                tooltip: 'Kanaldan ayrıl',
                onPressed: voice.leave,
                icon: Icon(Icons.call_end, size: 20, color: colors.error),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
