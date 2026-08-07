import 'auth_models.dart';

class AuthState {
  AuthState({
    required this.isLoading,
    required this.isAuthenticated,
    required this.hasBootstrapped,
    this.user,
    this.isAdmin = false,
    this.errorMessage,
    this.errorCode,
    this.twoFactorToken,
    this.deviceApprovalToken,
    this.pendingEmail,
  });

  final bool isLoading;
  final bool isAuthenticated;
  final bool hasBootstrapped;
  final UserProfile? user;
  final bool isAdmin;
  final String? errorMessage;
  final String? errorCode;
  final String? twoFactorToken;
  final String? deviceApprovalToken;
  final String? pendingEmail;

  bool get requiresTwoFactor =>
      twoFactorToken != null && twoFactorToken!.isNotEmpty;
  bool get requiresDeviceApproval =>
      deviceApprovalToken != null && deviceApprovalToken!.isNotEmpty;

  AuthState copyWith({
    bool? isLoading,
    bool? isAuthenticated,
    bool? hasBootstrapped,
    UserProfile? user,
    bool? isAdmin,
    String? errorMessage,
    String? errorCode,
    String? twoFactorToken,
    String? deviceApprovalToken,
    String? pendingEmail,
    bool clearErrorCode = false,
    bool clearTwoFactor = false,
    bool clearDeviceApproval = false,
    bool clearPendingEmail = false,
  }) {
    return AuthState(
      isLoading: isLoading ?? this.isLoading,
      isAuthenticated: isAuthenticated ?? this.isAuthenticated,
      hasBootstrapped: hasBootstrapped ?? this.hasBootstrapped,
      user: user ?? this.user,
      isAdmin: isAdmin ?? this.isAdmin,
      errorMessage: errorMessage,
      errorCode: clearErrorCode ? null : (errorCode ?? this.errorCode),
      twoFactorToken: clearTwoFactor
          ? null
          : (twoFactorToken ?? this.twoFactorToken),
      deviceApprovalToken: clearDeviceApproval
          ? null
          : (deviceApprovalToken ?? this.deviceApprovalToken),
      pendingEmail: clearPendingEmail
          ? null
          : (pendingEmail ?? this.pendingEmail),
    );
  }

  factory AuthState.initial() => AuthState(
    isLoading: true,
    isAuthenticated: false,
    hasBootstrapped: false,
  );
}
