import 'package:socket_io_client/socket_io_client.dart' as io;

import 'api_client.dart';
import 'config.dart';
import 'storage.dart';

class SocketService {
  SocketService(this._api, this._storage);

  final ApiClient _api;
  final AppStorage _storage;
  io.Socket? _socket;

  bool get isConnected => _socket?.connected ?? false;

  Future<void> connect() async {
    if (isConnected) return;

    try {
      final token = await _resolveSocketToken();
      if (token == null || token.isEmpty) return;

      final socket = io.io(
        AppConfig.socketUrl,
        io.OptionBuilder()
            .setTransports(['websocket'])
            .disableAutoConnect()
            .setAuth({'token': token})
            .setTimeout(10000)
            .setReconnectionDelay(2000)
            .setReconnectionDelayMax(5000)
            .build(),
      );

      socket.onConnect((_) {
        print('Socket connected');
      });

      socket.onConnectError((error) {
        print('Socket connection error: $error');
      });

      socket.onError((error) {
        print('Socket error: $error');
      });

      socket.connect();
      _socket = socket;
    } catch (e) {
      print('Failed to connect socket: $e');
      // Don't throw, allow app to continue without socket
    }
  }

  Future<void> disconnect() async {
    _socket?.disconnect();
    _socket?.dispose();
    _socket = null;
  }

  void emit(String event, dynamic data) {
    _socket?.emit(event, data);
  }

  void on(String event, Function(dynamic) handler) {
    _socket?.on(event, handler);
  }

  void off(String event, [Function(dynamic)? handler]) {
    if (handler != null) {
      _socket?.off(event, handler);
    } else {
      _socket?.off(event);
    }
  }

  Future<String?> _resolveSocketToken() async {
    try {
      final response = await _api.dio.get('/auth/socket-token');
      final data = response.data as Map<String, dynamic>;
      if (data['success'] == true) {
        return data['token'] as String?;
      }
    } catch (_) {
      // fallback to stored auth token
    }
    return _storage.getToken();
  }
}
