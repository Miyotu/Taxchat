import 'package:dio/dio.dart';

import 'config.dart';
import 'storage.dart';

class ApiClient {
  ApiClient(this._storage) {
    _baseUrl = _normalizeApiBaseUrl(AppConfig.apiBaseUrl);
    _dio = Dio(
      BaseOptions(
        baseUrl: _baseUrl,
        connectTimeout: const Duration(seconds: 15),
        receiveTimeout: const Duration(seconds: 25),
        headers: {'Accept': 'application/json'},
      ),
    );

    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final token = _storage.getToken();
          if (token != null && token.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $token';
          }
          handler.next(options);
        },
        onError: (error, handler) async {
          final requestOptions = error.requestOptions;
          final isAuthEndpoint = requestOptions.path.contains('/auth/');
          final alreadyRetried = requestOptions.extra['__retried'] == true;

          // Access token süresi dolduysa (401) refresh token ile yenile ve
          // isteği bir kez daha dene. Böylece "oturum süresi doldu" hatası
          // yalnızca refresh de başarısız olursa gösterilir.
          if (error.response?.statusCode == 401 &&
              !isAuthEndpoint &&
              !alreadyRetried) {
            final newToken = await _refreshToken();
            if (newToken != null && newToken.isNotEmpty) {
              try {
                requestOptions.extra['__retried'] = true;
                requestOptions.headers['Authorization'] = 'Bearer $newToken';
                final retryResponse = await _dio.fetch(requestOptions);
                return handler.resolve(retryResponse);
              } on DioException catch (retryError) {
                return handler.next(retryError);
              }
            }
          }

          handler.next(error);
        },
      ),
    );
  }

  final AppStorage _storage;
  late final String _baseUrl;
  late final Dio _dio;

  // Aynı anda birden fazla 401 gelirse tek bir refresh çağrısı yapılır.
  Future<String?>? _refreshFuture;

  Dio get dio => _dio;

  Future<String?> _refreshToken() {
    _refreshFuture ??= _performRefresh().whenComplete(() {
      _refreshFuture = null;
    });
    return _refreshFuture!;
  }

  Future<String?> _performRefresh() async {
    final refreshToken = _storage.getRefreshToken();
    if (refreshToken == null || refreshToken.isEmpty) {
      return null;
    }

    try {
      // Interceptor'a takılmamak için ayrı bir Dio örneği kullanılır.
      final refreshDio = Dio(
        BaseOptions(
          baseUrl: _baseUrl,
          connectTimeout: const Duration(seconds: 15),
          receiveTimeout: const Duration(seconds: 15),
          headers: {'Accept': 'application/json'},
        ),
      );
      final response = await refreshDio.post(
        '/auth/refresh-token',
        data: {'refreshToken': refreshToken},
      );
      final data = response.data as Map<String, dynamic>?;
      if (data != null && data['success'] == true) {
        final payload = data['data'] as Map<String, dynamic>? ?? const {};
        final newToken = payload['token'] as String?;
        final newRefresh =
            payload['refreshToken'] as String? ??
            payload['refresh_token'] as String?;
        if (newToken != null && newToken.isNotEmpty) {
          await _storage.setToken(newToken);
          if (newRefresh != null && newRefresh.isNotEmpty) {
            await _storage.setRefreshToken(newRefresh);
          }
          return newToken;
        }
      }
    } catch (_) {
      // Refresh başarısız — aşağıda token'lar temizlenir.
    }

    // Yenileme başarısızsa oturumu temizle ki UI giriş ekranına düşsün.
    await _storage.setToken(null);
    await _storage.setRefreshToken(null);
    return null;
  }
}

String _normalizeApiBaseUrl(String value) {
  var normalized = value.trim();
  while (normalized.endsWith('/')) {
    normalized = normalized.substring(0, normalized.length - 1);
  }

  if (!normalized.toLowerCase().endsWith('/api')) {
    normalized = '$normalized/api';
  }

  return normalized;
}
