import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;

import 'api_client.dart';
import 'config.dart';
import 'storage.dart';

typedef SocketHandler = void Function(dynamic data);

/// Tek soket bağlantısını yönetir.
///
/// Dinleyiciler burada saklanır; soket henüz yokken eklenenler bağlantı
/// kurulunca, çıkış/giriş sonrasında da yeni sokete otomatik bağlanır.
/// `connect` olayı her (yeniden) bağlantıda tetiklenir.
class SocketService {
  SocketService(this._api, this._storage);

  final ApiClient _api;
  final AppStorage _storage;
  final Map<String, List<SocketHandler>> _handlers = {};
  io.Socket? _socket;
  Future<void>? _connecting;
  Timer? _retry;

  bool get isConnected => _socket?.connected ?? false;

  Future<void> connect() {
    if (_socket != null) {
      // Soket zaten var: kopuksa kendi yeniden bağlanma döngüsü sürüyor.
      return Future.value();
    }
    return _connecting ??= _open().whenComplete(() => _connecting = null);
  }

  Future<void> _open() async {
    try {
      final token = await _resolveSocketToken();
      if (token == null || token.isEmpty) return;

      final socket = io.io(
        AppConfig.socketUrl,
        io.OptionBuilder()
            .setTransports(['websocket'])
            .disableAutoConnect()
            .enableForceNew()
            // Soket belirteci kısa ömürlü: her bağlantıda yenisi alınır.
            .setAuthFn((callback) async {
              callback({'token': await _resolveSocketToken() ?? ''});
            })
            .setTimeout(10000)
            .setReconnectionDelay(2000)
            .setReconnectionDelayMax(5000)
            .build(),
      );
      _socket = socket;

      socket.onConnect((_) {
        // Kütüphane bağlantı koparken `disconnecting` olayını da kuyruğa alır.
        // Bu ad ayrılmıştır; yeniden bağlanınca giderse sunucu bağlantıyı
        // kapatır. Kuyruk bu dinleyiciden sonra boşaltılır.
        socket.sendBuffer.removeWhere(
          (packet) => (packet['data'] as List?)?.firstOrNull == 'disconnecting',
        );
        _restorePreferredStatus();
      });
      socket.onConnectError((error) {
        debugPrint('Socket connection error: $error');
        _retryLater(socket);
      });
      // Kimlik doğrulaması reddedildiğinde `error` gelir ve kütüphane kendisi
      // tekrar denemez. Bağlıyken gelen `error` uygulama mesajıdır.
      socket.on('error', (_) => _retryLater(socket));
      socket.onDisconnect((_) => _retryLater(socket));
      _handlers.forEach((event, handlers) {
        for (final handler in handlers) {
          socket.on(event, handler);
        }
      });
      socket.connect();
    } catch (error) {
      debugPrint('Failed to connect socket: $error');
      // Uygulama soketsiz de çalışmaya devam eder.
    }
  }

  void _retryLater(io.Socket socket) {
    if (_retry?.isActive ?? false) return;
    _retry = Timer(const Duration(seconds: 8), () {
      if (identical(_socket, socket) &&
          !socket.connected &&
          _storage.getToken() != null) {
        socket.connect();
      }
    });
  }

  // Seçilen durum (Uzakta, Rahatsız Etmeyin, Görünmez) her (yeniden)
  // bağlantıda tekrar gönderilir; uygulama yeniden açılınca sıfırlanmaz.
  void _restorePreferredStatus() {
    _socket?.emit('status:update', _storage.getPreferredStatus() ?? 'online');
  }

  Future<void> disconnect() async {
    final socket = _socket;
    _socket = null;
    _retry?.cancel();
    socket?.disconnect();
    socket?.dispose();
  }

  void emit(String event, dynamic data) {
    _socket?.emit(event, data);
  }

  void on(String event, SocketHandler handler) {
    _handlers.putIfAbsent(event, () => []).add(handler);
    _socket?.on(event, handler);
  }

  void off(String event, SocketHandler handler) {
    _handlers[event]?.remove(handler);
    _socket?.off(event, handler);
  }

  Future<String?> _resolveSocketToken() async {
    try {
      final response = await _api.dio.get('/auth/socket-token');
      final data = response.data as Map<String, dynamic>;
      if (data['success'] == true) {
        return data['token'] as String?;
      }
    } catch (_) {
      // Kayıtlı oturum belirtecine dön.
    }
    return _storage.getToken();
  }
}
