import 'dart:convert';
import 'dart:math';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/storage.dart';
import '../../core/socket_service.dart';
import 'auth_captcha.dart';
import 'auth_state.dart';
import 'auth_models.dart';

class AuthController extends StateNotifier<AuthState> {
  AuthController(this._api, this._storage, this._socket)
    : super(AuthState.initial());

  final ApiClient _api;
  final AppStorage _storage;
  final SocketService _socket;

  static const _deviceIdKey = 'mobile_device_id';

  Future<void> bootstrap() async {
    try {
      final token = _storage.getToken();
      final rawUser = _storage.getUserJson();
      if (token != null && rawUser != null) {
        try {
          final json = jsonDecode(rawUser) as Map<String, dynamic>;
          final user = UserProfile.fromJson(
            json,
          ).copyWith(status: _storage.getPreferredStatus() ?? 'online');
          final isAdmin = await _fetchAdminStatus();
          state = state.copyWith(
            isLoading: false,
            isAuthenticated: true,
            hasBootstrapped: true,
            user: user,
            isAdmin: isAdmin,
          );
          // Connect to socket but don't wait for it
          _socket.connect().catchError((e) {
            print('Socket connection failed during bootstrap: $e');
          });
          return;
        } catch (_) {
          await _storage.setToken(null);
          await _storage.setRefreshToken(null);
          await _storage.setUserJson(null);
        }
      }
      state = AuthState.initial().copyWith(
        isLoading: false,
        hasBootstrapped: true,
      );
    } catch (e) {
      print('Bootstrap error: $e');
      state = AuthState.initial().copyWith(
        isLoading: false,
        hasBootstrapped: true,
      );
    }
  }

  Future<AuthCaptchaChallenge?> loadCaptcha() async {
    try {
      final response = await _api.dio.get('/auth/captcha');
      final data = response.data as Map<String, dynamic>? ?? {};
      final payload = data['data'] is Map<String, dynamic>
          ? data['data'] as Map<String, dynamic>
          : data;
      final challenge = AuthCaptchaChallenge.fromJson(payload);
      return challenge.enabled ? challenge : null;
    } catch (_) {
      return null;
    }
  }

  Future<bool> login({
    required String email,
    required String password,
    AuthCaptchaAnswer? captcha,
  }) async {
    state = state.copyWith(
      isLoading: true,
      errorMessage: null,
      clearErrorCode: true,
    );
    try {
      final response = await _api.dio.post(
        '/auth/login',
        data: {
          'email': email.trim(),
          'password': password,
          ...await _devicePayload(),
          if (captcha != null) ...captcha.toPayload(),
        },
      );

      final data = response.data as Map<String, dynamic>;
      if (data['success'] != true) {
        state = state.copyWith(
          isLoading: false,
          isAuthenticated: false,
          errorMessage: data['message'] as String?,
          errorCode: data['code'] as String?,
        );
        return false;
      }

      final payload = data['data'] as Map<String, dynamic>? ?? {};
      if (payload['twoFactorRequired'] == true) {
        state = state.copyWith(
          isLoading: false,
          isAuthenticated: false,
          errorMessage: null,
          clearErrorCode: true,
          twoFactorToken:
              payload['twoFactorToken'] as String? ??
              payload['two_factor_token'] as String? ??
              payload['token'] as String?,
          pendingEmail: email.trim(),
          clearDeviceApproval: true,
        );
        return false;
      }

      if (payload['deviceApprovalRequired'] == true) {
        state = state.copyWith(
          isLoading: false,
          isAuthenticated: false,
          errorMessage: 'Bu cihaz için onay bekleniyor.',
          clearErrorCode: true,
          deviceApprovalToken:
              payload['approvalToken'] as String? ??
              payload['deviceApprovalToken'] as String? ??
              payload['approval_token'] as String?,
          pendingEmail: email.trim(),
          clearTwoFactor: true,
        );
        return false;
      }

      return _completeAuth(payload);
    } on DioException catch (error) {
      state = state.copyWith(
        isLoading: false,
        isAuthenticated: false,
        errorMessage: _errorMessage(error, 'Giriş başarısız'),
        errorCode: _errorCode(error),
      );
      return false;
    } catch (error) {
      state = state.copyWith(
        isLoading: false,
        isAuthenticated: false,
        errorMessage: 'Beklenmeyen bir hata oluştu',
        clearErrorCode: true,
      );
      return false;
    }
  }

  Future<bool> register({
    required String username,
    required String email,
    required String password,
    String? displayName,
    AuthCaptchaAnswer? captcha,
  }) async {
    state = state.copyWith(
      isLoading: true,
      errorMessage: null,
      clearErrorCode: true,
    );
    try {
      final response = await _api.dio.post(
        '/auth/register',
        data: {
          'username': username.trim(),
          'displayName': displayName?.trim().isEmpty == true
              ? null
              : displayName?.trim(),
          'email': email.trim(),
          'password': password,
          ...await _devicePayload(),
          if (captcha != null) ...captcha.toPayload(),
        },
      );
      final data = response.data as Map<String, dynamic>;
      if (data['success'] != true) {
        state = state.copyWith(
          isLoading: false,
          isAuthenticated: false,
          errorMessage: data['message'] as String? ?? 'Kayıt başarısız',
          errorCode: data['code'] as String?,
        );
        return false;
      }
      return _completeAuth(data['data'] as Map<String, dynamic>? ?? {});
    } on DioException catch (error) {
      state = state.copyWith(
        isLoading: false,
        isAuthenticated: false,
        errorMessage: _errorMessage(error, 'Kayıt başarısız'),
        errorCode: _errorCode(error),
      );
      return false;
    } catch (_) {
      state = state.copyWith(
        isLoading: false,
        isAuthenticated: false,
        errorMessage: 'Kayıt başarısız',
        clearErrorCode: true,
      );
      return false;
    }
  }

  Future<bool> verifyTwoFactor(String code) async {
    final token = state.twoFactorToken;
    if (token == null || token.isEmpty) {
      state = state.copyWith(errorMessage: '2FA oturumu bulunamadı');
      return false;
    }
    state = state.copyWith(
      isLoading: true,
      errorMessage: null,
      clearErrorCode: true,
    );
    try {
      final response = await _api.dio.post(
        '/auth/2fa/verify',
        data: {'twoFactorToken': token, 'code': code},
      );
      final data = response.data as Map<String, dynamic>;
      if (data['success'] != true) {
        state = state.copyWith(
          isLoading: false,
          errorMessage: data['message'] as String? ?? 'Kod doğrulanamadı',
        );
        return false;
      }
      return _completeAuth(data['data'] as Map<String, dynamic>? ?? {});
    } on DioException catch (error) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: _errorMessage(error, 'Kod doğrulanamadı'),
        errorCode: _errorCode(error),
      );
      return false;
    } catch (_) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: 'Kod doğrulanamadı',
        clearErrorCode: true,
      );
      return false;
    }
  }

  Future<bool> checkDeviceApproval() async {
    final token = state.deviceApprovalToken;
    if (token == null || token.isEmpty) {
      state = state.copyWith(errorMessage: 'Cihaz onay oturumu bulunamadı');
      return false;
    }
    state = state.copyWith(
      isLoading: true,
      errorMessage: null,
      clearErrorCode: true,
    );
    try {
      final response = await _api.dio.post(
        '/auth/device-approval',
        data: {'approvalToken': token},
      );
      final data = response.data as Map<String, dynamic>;
      if (data['success'] != true) {
        state = state.copyWith(
          isLoading: false,
          errorMessage: data['message'] as String? ?? 'Cihaz henüz onaylanmadı',
          errorCode: data['code'] as String?,
        );
        return false;
      }
      final payload = data['data'] as Map<String, dynamic>? ?? {};
      if (payload['pending'] == true) {
        state = state.copyWith(
          isLoading: false,
          errorMessage: 'Cihaz onayı bekleniyor.',
          clearErrorCode: true,
        );
        return false;
      }
      return _completeAuth(payload);
    } on DioException catch (error) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: _errorMessage(error, 'Cihaz henüz onaylanmadı'),
        errorCode: _errorCode(error),
      );
      return false;
    } catch (_) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: 'Cihaz henüz onaylanmadı',
        clearErrorCode: true,
      );
      return false;
    }
  }

  Future<bool> forgotPassword(
    String email, {
    AuthCaptchaAnswer? captcha,
  }) async {
    try {
      await _api.dio.post(
        '/auth/forgot-password',
        data: {'email': email, if (captcha != null) ...captcha.toPayload()},
      );
      return true;
    } on DioException catch (error) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: _errorMessage(
          error,
          'Şifre sıfırlama isteği gönderilemedi',
        ),
        errorCode: _errorCode(error),
      );
      return false;
    } catch (_) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: 'Şifre sıfırlama isteği gönderilemedi',
        clearErrorCode: true,
      );
      return false;
    }
  }

  Future<void> logout() async {
    try {
      await _api.dio.post('/auth/logout');
    } catch (_) {
      // ignore network logout errors
    }
    await _socket.disconnect();
    await _storage.setToken(null);
    await _storage.setRefreshToken(null);
    await _storage.setUserJson(null);
    await _storage.setPreferredStatus(null);
    state = AuthState.initial().copyWith(
      isLoading: false,
      hasBootstrapped: true,
    );
  }

  // Kullanıcının kendi durumunu ayarlar ve cihazda saklar. Soket her
  // bağlandığında saklanan değer yeniden gönderilir. `offline` = Görünmez.
  Future<bool> setPresence(String status) async {
    if (!AppStorage.statuses.contains(status)) return false;
    try {
      await _api.dio.put('/users/me/status', data: {'status': status});
    } catch (_) {
      return false;
    }
    await _storage.setPreferredStatus(status);
    _socket.emit('status:update', status);

    final currentUser = state.user;
    if (currentUser != null) {
      final updated = currentUser.copyWith(status: status);
      state = state.copyWith(user: updated);
      await _storage.setUserJson(jsonEncode(updated.toJson()));
    }
    return true;
  }

  // Profil ekranında değişen ad/avatar bilgisini oturuma yansıtır.
  Future<void> updateLocalUser({String? displayName, String? avatarUrl}) async {
    final currentUser = state.user;
    if (currentUser == null) return;
    final updated = currentUser.copyWith(
      displayName: displayName,
      avatarUrl: avatarUrl,
    );
    state = state.copyWith(user: updated);
    await _storage.setUserJson(jsonEncode(updated.toJson()));
  }

  Future<bool> reauth({required String password, String? code}) async {
    try {
      final response = await _api.dio.post(
        '/auth/reauth',
        data: {
          'password': password,
          if (code != null && code.isNotEmpty) 'code': code,
        },
      );
      final data = response.data as Map<String, dynamic>;
      return data['success'] == true;
    } catch (_) {
      return false;
    }
  }

  Future<bool> _fetchAdminStatus() async {
    try {
      final response = await _api.dio.get('/admin/status');
      final data = response.data as Map<String, dynamic>;
      return data['isAdmin'] == true;
    } catch (_) {
      return false;
    }
  }

  Future<bool> _completeAuth(Map<String, dynamic> payload) async {
    final token = payload['token'] as String?;
    final refreshToken =
        payload['refreshToken'] as String? ??
        payload['refresh_token'] as String?;
    final userJson = payload['user'] as Map<String, dynamic>? ?? {};
    if (token == null || token.isEmpty || userJson.isEmpty) {
      state = state.copyWith(
        isLoading: false,
        isAuthenticated: false,
        errorMessage: 'Oturum başlatılamadı',
        clearErrorCode: true,
      );
      return false;
    }
    final user = UserProfile.fromJson(
      userJson,
    ).copyWith(status: _storage.getPreferredStatus() ?? 'online');

    await _storage.setToken(token);
    await _storage.setRefreshToken(refreshToken);
    await _storage.setUserJson(jsonEncode(user.toJson()));
    final isAdmin = await _fetchAdminStatus();

    state = state.copyWith(
      isLoading: false,
      isAuthenticated: true,
      user: user,
      isAdmin: isAdmin,
      errorMessage: null,
      clearErrorCode: true,
      clearTwoFactor: true,
      clearDeviceApproval: true,
      clearPendingEmail: true,
    );
    _socket.connect().catchError((e) {
      print('Socket connection failed after auth: $e');
    });
    return true;
  }

  Future<Map<String, String>> _devicePayload() async {
    var deviceId = _storage.getString(_deviceIdKey);
    if (deviceId == null || deviceId.isEmpty) {
      final suffix = Random().nextInt(0x7fffffff).toRadixString(16);
      deviceId = 'mobile_${DateTime.now().microsecondsSinceEpoch}_$suffix';
      await _storage.setString(_deviceIdKey, deviceId);
    }
    return {
      'appName': 'AethroWire',
      'deviceName': 'Mobile Device',
      'deviceId': deviceId,
    };
  }

  String _errorMessage(DioException error, String fallback) {
    if (error.response?.data is Map<String, dynamic>) {
      final data = error.response!.data as Map<String, dynamic>;
      final errors = data['errors'];
      if (errors is List && errors.isNotEmpty) {
        final first = errors.first;
        if (first is Map<String, dynamic>) {
          return first['message'] as String? ?? fallback;
        }
      }
      return data['message'] as String? ?? fallback;
    }
    if (error.type == DioExceptionType.connectionTimeout ||
        error.type == DioExceptionType.receiveTimeout) {
      return 'Sunucuya bağlanılamıyor. İnternet bağlantınızı kontrol edin.';
    }
    if (error.type == DioExceptionType.connectionError) {
      return 'Sunucuya ulaşılamıyor. Lütfen daha sonra tekrar deneyin.';
    }
    return fallback;
  }

  String? _errorCode(DioException error) {
    if (error.response?.data is Map<String, dynamic>) {
      return (error.response!.data as Map<String, dynamic>)['code'] as String?;
    }
    return null;
  }
}
