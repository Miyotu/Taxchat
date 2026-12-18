import 'dart:async';

import 'package:flutter_webrtc/flutter_webrtc.dart';

/// Masaüstüyle (call.js / voice.js) aynı STUN/TURN sunucuları.
const rtcConfiguration = <String, dynamic>{
  'iceServers': [
    {'urls': 'stun:stun.l.google.com:19302'},
    {'urls': 'stun:stun1.l.google.com:19302'},
    {
      'urls': 'turn:openrelay.metered.ca:80',
      'username': 'openrelayproject',
      'credential': 'openrelayproject',
    },
    {
      'urls': 'turn:openrelay.metered.ca:443',
      'username': 'openrelayproject',
      'credential': 'openrelayproject',
    },
    {
      'urls': 'turn:openrelay.metered.ca:443?transport=tcp',
      'username': 'openrelayproject',
      'credential': 'openrelayproject',
    },
  ],
  'sdpSemantics': 'unified-plan',
};

Future<MediaStream> openMicrophone() => navigator.mediaDevices.getUserMedia({
  'audio': {
    'echoCancellation': true,
    'noiseSuppression': true,
    'autoGainControl': true,
  },
  'video': false,
});

Future<MediaStream> openCamera() => navigator.mediaDevices.getUserMedia({
  'audio': false,
  'video': {'facingMode': 'user', 'width': 1280, 'height': 720},
});

Future<void> stopStream(MediaStream? stream) async {
  for (final track in stream?.getTracks() ?? <MediaStreamTrack>[]) {
    await track.stop();
  }
  await stream?.dispose();
}

/// Masaüstü görüntü satırını hiçbir akışa bağlamadan ekler (`msid:-`).
/// flutter_webrtc akışsız bir izi sonraki ilk işlemde bırakır ve ekran
/// paylaşımı hiç çizilmez; satıra bir akış kimliği vermek izi kalıcı kılar.
String withVideoStream(String sdp) =>
    sdp.replaceAll('msid:- ', 'msid:aethro-video ');

/// Tek bir karşı tarafla WebRTC bağlantısı: teklif/yanıt, ICE kuyruğu, uzak
/// görüntü ve sonradan açılabilen kamera.
class RtcPeer {
  RtcPeer._(this._pc, this.renderer);

  final RTCPeerConnection _pc;
  final RTCVideoRenderer renderer;
  final List<RTCIceCandidate> _pendingIce = [];
  RTCRtpTransceiver? _video;
  MediaStreamTrack? _outgoingVideo;
  bool _remoteReady = false;
  bool _closed = false;
  bool remoteAudioEnabled = true;

  static Future<RtcPeer> create({
    required MediaStream microphone,
    required void Function(Map<String, dynamic> candidate) onIce,
    required void Function() onChange,
    void Function(RTCPeerConnectionState state)? onState,
  }) async {
    final renderer = RTCVideoRenderer();
    await renderer.initialize();
    final pc = await createPeerConnection(rtcConfiguration);
    final peer = RtcPeer._(pc, renderer);
    pc.onIceCandidate = (candidate) {
      if (candidate.candidate != null) {
        onIce(Map<String, dynamic>.from(candidate.toMap() as Map));
      }
    };
    pc.onTrack = (event) {
      if (event.track.kind == 'audio') {
        event.track.enabled = peer.remoteAudioEnabled;
      } else if (event.streams.isNotEmpty && !peer._closed) {
        renderer.srcObject = event.streams.first;
      }
      onChange();
    };
    pc.onConnectionState = onState;
    renderer.onResize = onChange;
    for (final track in microphone.getAudioTracks()) {
      await pc.addTrack(track, microphone);
    }
    return peer;
  }

  bool get isStable =>
      _pc.signalingState == null ||
      _pc.signalingState == RTCSignalingState.RTCSignalingStateStable;

  /// Görüntü satırını yalnızca teklif eden ekler. Yanıtlayan kendi satırını
  /// eklerse karşı tarafın teklifiyle eşleşmez ve görüntüsü hiç ulaşmaz.
  Future<Map<String, dynamic>> offer() async {
    _video ??= await _pc.addTransceiver(
      kind: RTCRtpMediaType.RTCRtpMediaTypeVideo,
      init: RTCRtpTransceiverInit(direction: TransceiverDirection.SendRecv),
    );
    if (_outgoingVideo != null) {
      await _video!.sender.replaceTrack(_outgoingVideo);
    }
    final description = await _pc.createOffer();
    await _pc.setLocalDescription(description);
    return Map<String, dynamic>.from(description.toMap() as Map);
  }

  Future<Map<String, dynamic>> answer(dynamic offer) async {
    await _setRemote(offer);
    for (final transceiver in await _pc.getTransceivers()) {
      if (transceiver.receiver.track?.kind != 'video') continue;
      _video = transceiver;
      await transceiver.setDirection(TransceiverDirection.SendRecv);
      if (_outgoingVideo != null) {
        await transceiver.sender.replaceTrack(_outgoingVideo);
      }
      break;
    }
    final description = await _pc.createAnswer();
    await _pc.setLocalDescription(description);
    return Map<String, dynamic>.from(description.toMap() as Map);
  }

  Future<void> accept(dynamic answer) => _setRemote(answer);

  Future<void> _setRemote(dynamic raw) async {
    final map = raw as Map;
    await _pc.setRemoteDescription(
      RTCSessionDescription(
        withVideoStream(map['sdp']?.toString() ?? ''),
        map['type']?.toString(),
      ),
    );
    _remoteReady = true;
    final pending = [..._pendingIce];
    _pendingIce.clear();
    for (final candidate in pending) {
      await _pc.addCandidate(candidate);
    }
  }

  /// Karşı tarafın tanımı gelmeden ulaşan adaylar sırada bekler.
  Future<void> addIce(dynamic raw) async {
    if (raw is! Map || _closed) return;
    final candidate = RTCIceCandidate(
      raw['candidate']?.toString(),
      raw['sdpMid']?.toString(),
      (raw['sdpMLineIndex'] as num?)?.toInt(),
    );
    if (_remoteReady) {
      await _pc.addCandidate(candidate);
    } else {
      _pendingIce.add(candidate);
    }
  }

  Future<void> setOutgoingVideo(MediaStreamTrack? track) async {
    _outgoingVideo = track;
    await _video?.sender.replaceTrack(track);
  }

  Future<void> setRemoteAudio(bool enabled) async {
    remoteAudioEnabled = enabled;
    for (final receiver in await _pc.getReceivers()) {
      if (receiver.track?.kind == 'audio') receiver.track!.enabled = enabled;
    }
  }

  /// WebRTC'nin kendi ölçtüğü ses düzeyleri (0–1).
  Future<({double local, double remote})> audioLevels() async {
    var local = 0.0;
    var remote = 0.0;
    if (_closed) return (local: local, remote: remote);
    for (final report in await _pc.getStats()) {
      final values = report.values;
      if ((values['kind'] ?? values['mediaType']) != 'audio') continue;
      final level = double.tryParse('${values['audioLevel']}') ?? 0;
      if (report.type == 'inbound-rtp' && level > remote) remote = level;
      if (report.type == 'media-source' && level > local) local = level;
    }
    return (local: local, remote: remote);
  }

  Future<void> close() async {
    if (_closed) return;
    _closed = true;
    renderer.srcObject = null;
    await _pc.close();
    await renderer.dispose();
  }
}

/// Konuşma göstergesi: ses eşiği geçince hemen yanar, kısa sessizlikte sönmez.
class SpeakingMeter {
  static const threshold = 0.02;
  static const _holdTicks = 3;
  final Map<int, int> _hold = {};

  Set<int> get speaking => {
    for (final entry in _hold.entries)
      if (entry.value > 0) entry.key,
  };

  /// Konuşanlar kümesi değiştiyse true.
  bool update(Map<int, double> levels) {
    final before = speaking;
    _hold.removeWhere((id, _) => !levels.containsKey(id));
    levels.forEach((id, level) {
      final left = _hold[id] ?? 0;
      _hold[id] = level >= threshold
          ? _holdTicks
          : left > 0
          ? left - 1
          : 0;
    });
    final after = speaking;
    return before.length != after.length || !before.containsAll(after);
  }
}
