import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/providers.dart';
import 'auth_captcha.dart';
import 'auth_widgets.dart';
import 'register_screen.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  AuthCaptchaChallenge? _captcha;
  AuthCaptchaAnswer? _captchaAnswer;
  String? _localMessage;
  bool _captchaLoading = false;
  bool _obscure = true;
  bool _remember = true;

  @override
  void dispose() {
    _emailController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _loadCaptcha() async {
    setState(() {
      _captchaLoading = true;
      _captchaAnswer = null;
    });
    final challenge = await ref
        .read(authControllerProvider.notifier)
        .loadCaptcha();
    if (!mounted) return;
    setState(() {
      _captcha = challenge;
      _captchaLoading = false;
      if (challenge == null) {
        _localMessage = 'Güvenlik doğrulaması alınamadı';
      }
    });
  }

  Future<void> _submit() async {
    final email = _emailController.text.trim();
    final password = _passwordController.text;
    setState(() => _localMessage = null);

    if (!_looksLikeEmail(email) || password.isEmpty) {
      setState(() => _localMessage = 'E-posta ve şifreyi kontrol edin');
      return;
    }
    if (_captcha != null && _captchaAnswer == null) {
      setState(() => _localMessage = 'Güvenlik doğrulamasını tamamlayın');
      return;
    }

    final success = await ref
        .read(authControllerProvider.notifier)
        .login(email: email, password: password, captcha: _captchaAnswer);
    if (success || !mounted) return;

    final state = ref.read(authControllerProvider);
    if (state.requiresTwoFactor) {
      await Navigator.of(
        context,
      ).push(MaterialPageRoute(builder: (_) => const TwoFactorScreen()));
      return;
    }
    if (state.requiresDeviceApproval) {
      await Navigator.of(
        context,
      ).push(MaterialPageRoute(builder: (_) => const DeviceApprovalScreen()));
      return;
    }
    if (_needsCaptcha(state.errorCode)) {
      setState(
        () =>
            _localMessage = 'Güvenlik doğrulamasını tamamlayıp tekrar deneyin.',
      );
      await _loadCaptcha();
      return;
    }
    setState(() {
      _localMessage =
          state.errorMessage ?? 'Giriş yapılamadı. Bilgilerinizi kontrol edin.';
    });
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    final message = _localMessage ?? authState.errorMessage;

    return AuthPageShell(
      title: 'Hoş Geldiniz',
      subtitle: 'Hesabınıza giriş yapın',
      footer: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          const Text(
            'Hesabınız yok mu? ',
            style: TextStyle(color: AuthColors.textSecondary, fontSize: 14),
          ),
          AuthLinkText(
            text: 'Kayıt Olun',
            onTap: () => Navigator.of(
              context,
            ).push(MaterialPageRoute(builder: (_) => const RegisterScreen())),
          ),
        ],
      ),
      children: [
        if (message != null) ...[AuthInlineMessage(message: message)],
        AuthTextField(
          label: 'E-posta',
          controller: _emailController,
          icon: Icons.mail_outline,
          keyboardType: TextInputType.emailAddress,
          textInputAction: TextInputAction.next,
          autofillHints: const [AutofillHints.email],
          hint: 'ornek@email.com',
        ),
        AuthTextField(
          label: 'Şifre',
          controller: _passwordController,
          icon: Icons.lock_outline,
          obscureText: _obscure,
          textInputAction: TextInputAction.done,
          autofillHints: const [AutofillHints.password],
          onSubmitted: (_) => _submit(),
          hint: '••••••••',
          suffix: AuthPasswordToggle(
            obscure: _obscure,
            onPressed: () => setState(() => _obscure = !_obscure),
          ),
        ),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            AuthCheckbox(
              value: _remember,
              onChanged: (value) => setState(() => _remember = value),
              label: const Text(
                'Beni hatırla',
                style: TextStyle(color: AuthColors.textSecondary, fontSize: 14),
              ),
            ),
            AuthLinkText(
              text: 'Şifremi unuttum',
              onTap: authState.isLoading
                  ? () {}
                  : () => Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => const ForgotPasswordScreen(),
                      ),
                    ),
            ),
          ],
        ),
        if (_captcha != null || _captchaLoading) ...[
          AuthCaptchaPanel(
            challenge: _captcha,
            answer: _captchaAnswer,
            loading: _captchaLoading,
            onRefresh: _loadCaptcha,
            onChanged: (answer) => setState(() => _captchaAnswer = answer),
          ),
        ],
        AuthPrimaryButton(
          label: 'Giriş Yap',
          loading: authState.isLoading,
          onPressed: _submit,
        ),
      ],
    );
  }
}

class ForgotPasswordScreen extends ConsumerStatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  ConsumerState<ForgotPasswordScreen> createState() =>
      _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends ConsumerState<ForgotPasswordScreen> {
  final _emailController = TextEditingController();
  AuthCaptchaChallenge? _captcha;
  AuthCaptchaAnswer? _captchaAnswer;
  String? _message;
  bool _captchaLoading = false;
  bool _loading = false;

  @override
  void dispose() {
    _emailController.dispose();
    super.dispose();
  }

  Future<void> _loadCaptcha() async {
    setState(() {
      _captchaLoading = true;
      _captchaAnswer = null;
    });
    final challenge = await ref
        .read(authControllerProvider.notifier)
        .loadCaptcha();
    if (!mounted) return;
    setState(() {
      _captcha = challenge;
      _captchaLoading = false;
    });
  }

  Future<void> _submit() async {
    final email = _emailController.text.trim();
    setState(() => _message = null);
    if (!_looksLikeEmail(email)) {
      setState(() => _message = 'Geçerli bir e-posta girin');
      return;
    }
    if (_captcha != null && _captchaAnswer == null) {
      setState(() => _message = 'Güvenlik doğrulamasını tamamlayın');
      return;
    }
    setState(() => _loading = true);
    final ok = await ref
        .read(authControllerProvider.notifier)
        .forgotPassword(email, captcha: _captchaAnswer);
    if (!mounted) return;
    setState(() => _loading = false);
    if (ok) {
      setState(() => _message = 'Şifre sıfırlama isteği gönderildi.');
      return;
    }
    final state = ref.read(authControllerProvider);
    if (_needsCaptcha(state.errorCode)) {
      await _loadCaptcha();
      return;
    }
    setState(() => _message = state.errorMessage ?? 'İstek gönderilemedi');
  }

  @override
  Widget build(BuildContext context) {
    return AuthPageShell(
      title: 'Şifre Sıfırlama',
      subtitle:
          'E-posta adresinizi girin, size şifre sıfırlama bağlantısı gönderelim.',
      leading: IconButton(
        tooltip: 'Kapat',
        onPressed: () => Navigator.of(context).pop(),
        icon: const Icon(Icons.close, color: AuthColors.textTertiary),
      ),
      children: [
        if (_message != null) ...[
          AuthInlineMessage(
            message: _message!,
            isError: !_message!.contains('gönderildi'),
          ),
        ],
        AuthTextField(
          label: 'E-posta',
          controller: _emailController,
          icon: Icons.mail_outline,
          keyboardType: TextInputType.emailAddress,
          textInputAction: TextInputAction.done,
          onSubmitted: (_) => _submit(),
          hint: 'ornek@email.com',
        ),
        if (_captcha != null || _captchaLoading) ...[
          AuthCaptchaPanel(
            challenge: _captcha,
            answer: _captchaAnswer,
            loading: _captchaLoading,
            onRefresh: _loadCaptcha,
            onChanged: (answer) => setState(() => _captchaAnswer = answer),
          ),
        ],
        AuthPrimaryButton(
          label: 'Şifre Sıfırlama Bağlantısı Gönder',
          loading: _loading,
          onPressed: _submit,
        ),
      ],
    );
  }
}

class TwoFactorScreen extends ConsumerStatefulWidget {
  const TwoFactorScreen({super.key});

  @override
  ConsumerState<TwoFactorScreen> createState() => _TwoFactorScreenState();
}

class _TwoFactorScreenState extends ConsumerState<TwoFactorScreen> {
  final _codeController = TextEditingController();

  @override
  void dispose() {
    _codeController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final code = _codeController.text.trim();
    if (code.isEmpty) return;
    final ok = await ref
        .read(authControllerProvider.notifier)
        .verifyTwoFactor(code);
    if (!mounted) return;
    if (!ok) return;
    Navigator.of(context).popUntil((route) => route.isFirst);
  }

  @override
  Widget build(BuildContext context) {
    final loading = ref.watch(authControllerProvider).isLoading;
    final message = ref.watch(authControllerProvider).errorMessage;
    return AuthPageShell(
      title: 'İki adımlı doğrulama',
      subtitle: 'Authenticator kodunu veya yedek kodunu gir.',
      leading: IconButton(
        tooltip: 'Kapat',
        onPressed: () => Navigator.of(context).pop(),
        icon: const Icon(Icons.close, color: AuthColors.textTertiary),
      ),
      children: [
        if (message != null) ...[AuthInlineMessage(message: message)],
        AuthTextField(
          label: 'Kod',
          controller: _codeController,
          icon: Icons.verified_user_outlined,
          autofocus: true,
          keyboardType: TextInputType.number,
          textInputAction: TextInputAction.done,
          onSubmitted: (_) => _submit(),
          hint: '6 haneli veya yedek kod',
        ),
        AuthPrimaryButton(
          label: 'Doğrula',
          loading: loading,
          onPressed: _submit,
        ),
      ],
    );
  }
}

class DeviceApprovalScreen extends ConsumerWidget {
  const DeviceApprovalScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(authControllerProvider);
    return AuthPageShell(
      title: 'Cihaz onayı',
      subtitle: 'Bu telefon için güvenli cihaz onayı bekleniyor.',
      leading: IconButton(
        tooltip: 'Kapat',
        onPressed: () => Navigator.of(context).pop(),
        icon: const Icon(Icons.close, color: AuthColors.textTertiary),
      ),
      children: [
        if (state.errorMessage != null) ...[
          AuthInlineMessage(message: state.errorMessage!),
        ],
        Text(
          'Onay tamamlandıktan sonra tekrar kontrol et.',
          textAlign: TextAlign.center,
          style: const TextStyle(color: AuthColors.textSecondary),
        ),
        AuthPrimaryButton(
          label: 'Kontrol Et',
          loading: state.isLoading,
          onPressed: state.isLoading
              ? null
              : () async {
                  final ok = await ref
                      .read(authControllerProvider.notifier)
                      .checkDeviceApproval();
                  if (!context.mounted) return;
                  if (ok) {
                    Navigator.of(context).popUntil((route) => route.isFirst);
                  }
                },
        ),
      ],
    );
  }
}

bool _looksLikeEmail(String value) {
  return RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(value);
}

bool _needsCaptcha(String? code) {
  return code == 'CAPTCHA_REQUIRED' || code == 'CAPTCHA_INVALID';
}
