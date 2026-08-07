import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'app_preferences.dart';
import 'storage.dart';
import 'api_client.dart';
import 'socket_service.dart';
import '../features/auth/auth_controller.dart';
import '../features/auth/auth_state.dart';
import '../features/chats/chat_repository.dart';
import '../features/calls/call_repository.dart';
import '../features/users/user_repository.dart';
import '../features/premium/premium_repository.dart';
import '../features/admin/admin_repository.dart';

final storageProvider = Provider<AppStorage>((ref) {
  throw UnimplementedError();
});

final apiClientProvider = Provider<ApiClient>((ref) {
  return ApiClient(ref.watch(storageProvider));
});

final socketServiceProvider = Provider<SocketService>((ref) {
  return SocketService(
    ref.watch(apiClientProvider),
    ref.watch(storageProvider),
  );
});

final authControllerProvider = StateNotifierProvider<AuthController, AuthState>(
  (ref) {
    return AuthController(
      ref.watch(apiClientProvider),
      ref.watch(storageProvider),
      ref.watch(socketServiceProvider),
    );
  },
);

final appPreferencesProvider =
    StateNotifierProvider<AppPreferencesController, AppPreferences>((ref) {
      return AppPreferencesController(ref.watch(storageProvider));
    });

final chatRepositoryProvider = Provider<ChatRepository>((ref) {
  return ChatRepository(ref.watch(apiClientProvider));
});

final callRepositoryProvider = Provider<CallRepository>((ref) {
  return CallRepository(ref.watch(apiClientProvider));
});

final userRepositoryProvider = Provider<UserRepository>((ref) {
  return UserRepository(ref.watch(apiClientProvider));
});

final premiumRepositoryProvider = Provider<PremiumRepository>((ref) {
  return PremiumRepository(ref.watch(apiClientProvider));
});

final adminRepositoryProvider = Provider<AdminRepository>((ref) {
  return AdminRepository(ref.watch(apiClientProvider));
});
