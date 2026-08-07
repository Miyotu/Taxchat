import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/providers.dart';
import 'auth_captcha.dart';
import 'auth_widgets.dart';

class RegisterScreen extends ConsumerStatefulWidget {
  const RegisterScreen({super.key});

  @override
  ConsumerState<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends ConsumerState<RegisterScreen> {
  final _usernameController = TextEditingController();
  final _displayNameController = TextEditingController();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();
  AuthCaptchaChallenge? _captcha;
  AuthCaptchaAnswer? _captchaAnswer;
  String? _localMessage;
  bool _captchaLoading = false;
  bool _obscure = true;
  bool _termsAccepted = false;

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadCaptcha);
  }

  @override
  void dispose() {
    _usernameController.dispose();
    _displayNameController.dispose();
    _emailController.dispose();
    _passwordController.dispose();
    _confirmPasswordController.dispose();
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
    final username = _usernameController.text.trim();
    final displayName = _displayNameController.text.trim();
    final email = _emailController.text.trim();
    final password = _passwordController.text;
    final confirmPassword = _confirmPasswordController.text;
    setState(() => _localMessage = null);

    final validation = _validate(
      username: username,
      email: email,
      password: password,
      confirmPassword: confirmPassword,
    );
    if (validation != null) {
      setState(() => _localMessage = validation);
      return;
    }
    if (!_termsAccepted) {
      setState(() => _localMessage = 'Kullanım şartlarını kabul edin');
      return;
    }
    if (_captcha != null && _captchaAnswer == null) {
      setState(() => _localMessage = 'Güvenlik doğrulamasını tamamlayın');
      return;
    }

    final success = await ref
        .read(authControllerProvider.notifier)
        .register(
          username: username,
          displayName: displayName.isEmpty ? null : displayName,
          email: email,
          password: password,
          captcha: _captchaAnswer,
        );
    if (!mounted) return;
    if (success) {
      Navigator.of(context).popUntil((route) => route.isFirst);
      return;
    }

    final state = ref.read(authControllerProvider);
    if (_needsCaptcha(state.errorCode)) {
      await _loadCaptcha();
      return;
    }
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    final score = _passwordScore(_passwordController.text);
    final message = _localMessage ?? authState.errorMessage;

    return AuthPageShell(
      title: 'Hesap Oluştur',
      subtitle: 'AethroWire hesabınızı oluşturun',
      footer: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          const Text(
            'Zaten hesabınız var mı? ',
            style: TextStyle(color: AuthColors.textSecondary, fontSize: 14),
          ),
          AuthLinkText(
            text: 'Giriş Yapın',
            onTap: () => Navigator.of(context).pop(),
          ),
        ],
      ),
      children: [
        if (message != null) ...[AuthInlineMessage(message: message)],
        AuthTextField(
          label: 'Kullanıcı Adı',
          controller: _usernameController,
          icon: Icons.person_outline,
          textInputAction: TextInputAction.next,
          hint: 'kullanici_adi',
        ),
        AuthTextField(
          label: 'Görünen Ad',
          controller: _displayNameController,
          icon: Icons.account_circle_outlined,
          textInputAction: TextInputAction.next,
          hint: 'Görünen Adınız',
        ),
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
          textInputAction: TextInputAction.next,
          autofillHints: const [AutofillHints.newPassword],
          onChanged: (_) => setState(() {}),
          hint: '••••••••',
          suffix: AuthPasswordToggle(
            obscure: _obscure,
            onPressed: () => setState(() => _obscure = !_obscure),
          ),
        ),
        _PasswordStrength(score: score),
        AuthTextField(
          label: 'Şifre Tekrar',
          controller: _confirmPasswordController,
          icon: Icons.lock_outline,
          obscureText: _obscure,
          textInputAction: TextInputAction.done,
          onSubmitted: (_) => _submit(),
          hint: '••••••••',
        ),
        AuthCheckbox(
          value: _termsAccepted,
          onChanged: (value) => setState(() => _termsAccepted = value),
          label: RichText(
            text: const TextSpan(
              style: TextStyle(color: AuthColors.textSecondary, fontSize: 14),
              children: [
                TextSpan(
                  text: 'Kullanım şartlarını',
                  style: TextStyle(color: AuthColors.primary),
                ),
                TextSpan(text: ' kabul ediyorum'),
              ],
            ),
          ),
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
          label: 'Kayıt Ol',
          loading: authState.isLoading,
          onPressed: _submit,
        ),
      ],
    );
  }
}

class _PasswordStrength extends StatelessWidget {
  const _PasswordStrength({required this.score});

  final int score;

  @override
  Widget build(BuildContext context) {
    final labels = ['Zayıf', 'Orta', 'İyi', 'Güçlü'];
    final tone = [
      AuthColors.error,
      AuthColors.warning,
      AuthColors.info,
      AuthColors.success,
    ][score.clamp(0, 3)];

    return Row(
      children: [
        for (var i = 0; i < 4; i++) ...[
          Expanded(
            child: Container(
              height: 6,
              decoration: BoxDecoration(
                color: i <= score ? tone : AuthColors.bgHover,
                borderRadius: BorderRadius.circular(999),
              ),
            ),
          ),
          if (i != 3) const SizedBox(width: 4),
        ],
        const SizedBox(width: 12),
        Text(
          labels[score.clamp(0, 3)],
          style: TextStyle(
            color: AuthColors.textTertiary,
            fontSize: 12,
            fontWeight: FontWeight.w500,
          ),
        ),
      ],
    );
  }
}

String? _validate({
  required String username,
  required String email,
  required String password,
  required String confirmPassword,
}) {
  if (username.isEmpty || email.isEmpty || password.isEmpty) {
    return 'Zorunlu alanları doldurun';
  }
  if (username.length < 3 || username.length > 50) {
    return 'Kullanıcı adı 3-50 karakter olmalı';
  }
  if (!RegExp(r'^[A-Za-z0-9]+$').hasMatch(username)) {
    return 'Kullanıcı adı sadece harf ve rakam içerebilir';
  }
  if (!RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(email)) {
    return 'Geçerli bir e-posta girin';
  }
  if (password != confirmPassword) {
    return 'Şifreler eşleşmiyor';
  }
  return _passwordError(password);
}

String? _passwordError(String password) {
  if (password.length < 8) {
    return 'Şifre en az 8 karakter olmalı';
  }
  final hasLower = RegExp(r'[a-z]').hasMatch(password);
  final hasUpper = RegExp(r'[A-Z]').hasMatch(password);
  final hasDigit = RegExp(r'[0-9]').hasMatch(password);
  final hasSymbol = RegExp(r'[^A-Za-z0-9]').hasMatch(password);
  final categories = [
    hasLower,
    hasUpper,
    hasDigit,
    hasSymbol,
  ].where((value) => value).length;
  if (categories < 3) {
    return 'Şifre en az üç farklı karakter türü içermeli';
  }
  return null;
}

int _passwordScore(String password) {
  if (password.isEmpty) return 0;
  var score = 0;
  if (password.length >= 8) score++;
  if (RegExp(r'[A-Z]').hasMatch(password) &&
      RegExp(r'[a-z]').hasMatch(password)) {
    score++;
  }
  if (RegExp(r'\d').hasMatch(password)) score++;
  if (RegExp(r'[^A-Za-z0-9]').hasMatch(password)) score++;
  return score.clamp(0, 3);
}

bool _needsCaptcha(String? code) {
  return code == 'CAPTCHA_REQUIRED' || code == 'CAPTCHA_INVALID';
}
