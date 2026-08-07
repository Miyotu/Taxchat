import 'package:flutter/material.dart';

import 'auth_captcha.dart';
import 'hcaptcha_screen.dart';

class AuthColors {
  static const bgPrimary = Color(0xFF000000);
  static const bgSecondary = Color(0xFF0A0A0A);
  static const bgTertiary = Color(0xFF141414);
  static const bgHover = Color(0xFF1A1A1A);
  static const primary = Color(0xFF5865F2);
  static const primaryHover = Color(0xFF4752C4);
  static const primaryLight = Color(0x1A5865F2);
  static const textPrimary = Color(0xFFFFFFFF);
  static const textSecondary = Color(0xFFB5B5B5);
  static const textTertiary = Color(0xFF6E6E6E);
  static const border = Color(0xFF1F1F1F);
  static const success = Color(0xFF3BA55C);
  static const error = Color(0xFFED4245);
  static const warning = Color(0xFFFAA61A);
  static const info = Color(0xFF5865F2);
}

class AuthPageShell extends StatelessWidget {
  const AuthPageShell({
    super.key,
    required this.title,
    required this.subtitle,
    required this.children,
    this.footer,
    this.leading,
  });

  final String title;
  final String subtitle;
  final List<Widget> children;
  final Widget? footer;
  final Widget? leading;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AuthColors.bgPrimary,
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) {
            final isCompact = constraints.maxWidth < 480;
            return SingleChildScrollView(
              padding: EdgeInsets.all(isCompact ? 16 : 24),
              child: ConstrainedBox(
                constraints: BoxConstraints(minHeight: constraints.maxHeight),
                child: Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 420),
                    child: Stack(
                      clipBehavior: Clip.none,
                      children: [
                        _AuthCard(
                          title: title,
                          subtitle: subtitle,
                          footer: footer,
                          padding: isCompact ? 24 : 32,
                          children: children,
                        ),
                        if (leading != null)
                          Positioned(top: 12, left: 12, child: leading!),
                      ],
                    ),
                  ),
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}

class _AuthCard extends StatelessWidget {
  const _AuthCard({
    required this.title,
    required this.subtitle,
    required this.children,
    required this.padding,
    this.footer,
  });

  final String title;
  final String subtitle;
  final List<Widget> children;
  final double padding;
  final Widget? footer;

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: BoxDecoration(
        color: AuthColors.bgSecondary,
        borderRadius: BorderRadius.circular(16),
        boxShadow: const [
          BoxShadow(
            color: Color(0xCC000000),
            blurRadius: 25,
            offset: Offset(0, 20),
          ),
        ],
      ),
      child: Padding(
        padding: EdgeInsets.all(padding),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            _AuthHeader(title: title, subtitle: subtitle),
            const SizedBox(height: 32),
            ..._withGaps(children, 20),
            if (footer != null) ...[
              const SizedBox(height: 24),
              const Divider(height: 1, color: AuthColors.border),
              const SizedBox(height: 24),
              footer!,
            ],
          ],
        ),
      ),
    );
  }
}

class _AuthHeader extends StatelessWidget {
  const _AuthHeader({required this.title, required this.subtitle});

  final String title;
  final String subtitle;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Text(
          title,
          textAlign: TextAlign.center,
          style: const TextStyle(
            color: AuthColors.textPrimary,
            fontSize: 24,
            fontWeight: FontWeight.w700,
            height: 1.15,
          ),
        ),
        const SizedBox(height: 8),
        Text(
          subtitle,
          textAlign: TextAlign.center,
          style: const TextStyle(
            color: AuthColors.textSecondary,
            fontSize: 16,
            height: 1.4,
          ),
        ),
      ],
    );
  }
}

class AuthTextField extends StatelessWidget {
  const AuthTextField({
    super.key,
    required this.label,
    required this.controller,
    required this.icon,
    this.hint,
    this.keyboardType,
    this.textInputAction,
    this.obscureText = false,
    this.autofillHints,
    this.autofocus = false,
    this.onChanged,
    this.onSubmitted,
    this.suffix,
  });

  final String label;
  final TextEditingController controller;
  final IconData icon;
  final String? hint;
  final TextInputType? keyboardType;
  final TextInputAction? textInputAction;
  final bool obscureText;
  final Iterable<String>? autofillHints;
  final bool autofocus;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;
  final Widget? suffix;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(
            color: AuthColors.textSecondary,
            fontSize: 14,
            fontWeight: FontWeight.w500,
          ),
        ),
        const SizedBox(height: 8),
        TextField(
          controller: controller,
          keyboardType: keyboardType,
          textInputAction: textInputAction,
          obscureText: obscureText,
          autofillHints: autofillHints,
          autofocus: autofocus,
          onChanged: onChanged,
          onSubmitted: onSubmitted,
          style: const TextStyle(color: AuthColors.textPrimary, fontSize: 16),
          cursorColor: AuthColors.primary,
          decoration: InputDecoration(
            hintText: hint,
            hintStyle: const TextStyle(color: AuthColors.textTertiary),
            filled: true,
            fillColor: AuthColors.bgTertiary,
            prefixIcon: Icon(icon, color: AuthColors.textTertiary, size: 20),
            suffixIcon: suffix,
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 12,
              vertical: 13,
            ),
            border: _border(AuthColors.border),
            enabledBorder: _border(AuthColors.border),
            focusedBorder: _border(AuthColors.primary),
          ),
        ),
      ],
    );
  }

  OutlineInputBorder _border(Color color) {
    return OutlineInputBorder(
      borderRadius: BorderRadius.circular(8),
      borderSide: BorderSide(color: color),
    );
  }
}

class AuthPasswordToggle extends StatelessWidget {
  const AuthPasswordToggle({
    super.key,
    required this.obscure,
    required this.onPressed,
  });

  final bool obscure;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return IconButton(
      tooltip: obscure ? 'Göster' : 'Gizle',
      onPressed: onPressed,
      icon: Icon(
        obscure ? Icons.visibility_outlined : Icons.visibility_off_outlined,
        color: AuthColors.textTertiary,
        size: 20,
      ),
    );
  }
}

class AuthCheckbox extends StatelessWidget {
  const AuthCheckbox({
    super.key,
    required this.value,
    required this.label,
    required this.onChanged,
  });

  final bool value;
  final Widget label;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(4),
      onTap: () => onChanged(!value),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          AnimatedContainer(
            duration: const Duration(milliseconds: 150),
            width: 18,
            height: 18,
            decoration: BoxDecoration(
              color: value ? AuthColors.primary : Colors.transparent,
              borderRadius: BorderRadius.circular(4),
              border: Border.all(
                color: value ? AuthColors.primary : AuthColors.border,
                width: 2,
              ),
            ),
            child: value
                ? const Icon(Icons.check, color: Colors.white, size: 14)
                : null,
          ),
          const SizedBox(width: 8),
          label,
        ],
      ),
    );
  }
}

class AuthPrimaryButton extends StatelessWidget {
  const AuthPrimaryButton({
    super.key,
    required this.label,
    required this.loading,
    required this.onPressed,
  });

  final String label;
  final bool loading;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 48,
      child: FilledButton(
        onPressed: loading ? null : onPressed,
        style: FilledButton.styleFrom(
          backgroundColor: AuthColors.primary,
          foregroundColor: Colors.white,
          disabledBackgroundColor: AuthColors.primary.withValues(alpha: 0.5),
          disabledForegroundColor: Colors.white,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
          textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w500),
        ),
        child: loading
            ? const SizedBox(
                width: 20,
                height: 20,
                child: CircularProgressIndicator(
                  color: Colors.white,
                  strokeWidth: 2.5,
                ),
              )
            : Text(label),
      ),
    );
  }
}

class AuthLinkText extends StatelessWidget {
  const AuthLinkText({super.key, required this.text, required this.onTap});

  final String text;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(4),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 2),
        child: Text(
          text,
          style: const TextStyle(
            color: AuthColors.primary,
            fontSize: 14,
            fontWeight: FontWeight.w500,
          ),
        ),
      ),
    );
  }
}

class AuthInlineMessage extends StatelessWidget {
  const AuthInlineMessage({
    super.key,
    required this.message,
    this.isError = true,
  });

  final String message;
  final bool isError;

  @override
  Widget build(BuildContext context) {
    final tone = isError ? AuthColors.error : AuthColors.success;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: tone.withValues(alpha: 0.1),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: tone.withValues(alpha: 0.3)),
      ),
      child: Text(
        message,
        textAlign: TextAlign.center,
        style: TextStyle(color: tone, fontSize: 14, height: 1.35),
      ),
    );
  }
}

class AuthCaptchaPanel extends StatefulWidget {
  const AuthCaptchaPanel({
    super.key,
    required this.challenge,
    required this.answer,
    required this.loading,
    required this.onChanged,
    required this.onRefresh,
  });

  final AuthCaptchaChallenge? challenge;
  final AuthCaptchaAnswer? answer;
  final bool loading;
  final ValueChanged<AuthCaptchaAnswer?> onChanged;
  final VoidCallback onRefresh;

  @override
  State<AuthCaptchaPanel> createState() => _AuthCaptchaPanelState();
}

class _AuthCaptchaPanelState extends State<AuthCaptchaPanel> {
  final _answerController = TextEditingController();
  String? _challengeToken;

  @override
  void didUpdateWidget(covariant AuthCaptchaPanel oldWidget) {
    super.didUpdateWidget(oldWidget);
    final token = widget.challenge?.challengeToken ?? widget.challenge?.siteKey;
    if (token != _challengeToken) {
      _challengeToken = token;
      _answerController.clear();
    }
  }

  @override
  void dispose() {
    _answerController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final challenge = widget.challenge;
    if (challenge == null && !widget.loading) return const SizedBox.shrink();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text(
          'Doğrulama',
          style: TextStyle(
            color: AuthColors.textSecondary,
            fontSize: 14,
            fontWeight: FontWeight.w500,
          ),
        ),
        const SizedBox(height: 8),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: AuthColors.bgTertiary,
            borderRadius: BorderRadius.circular(8),
            border: Border.all(color: AuthColors.border),
          ),
          child: widget.loading
              ? const LinearProgressIndicator(
                  minHeight: 3,
                  color: AuthColors.primary,
                  backgroundColor: AuthColors.bgHover,
                )
              : challenge?.isLocal == true
              ? _LocalCaptchaFields(
                  challenge: challenge!,
                  controller: _answerController,
                  onChanged: widget.onChanged,
                )
              : challenge?.isHcaptcha == true
              ? _HcaptchaButton(
                  siteKey: challenge!.siteKey,
                  completed: widget.answer != null,
                  onChanged: widget.onChanged,
                )
              : const Text(
                  'Doğrulama şu anda başlatılamıyor.',
                  style: TextStyle(color: AuthColors.textSecondary),
                ),
        ),
      ],
    );
  }
}

class _LocalCaptchaFields extends StatelessWidget {
  const _LocalCaptchaFields({
    required this.challenge,
    required this.controller,
    required this.onChanged,
  });

  final AuthCaptchaChallenge challenge;
  final TextEditingController controller;
  final ValueChanged<AuthCaptchaAnswer?> onChanged;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Expanded(
          child: Text(
            challenge.question ?? '',
            style: const TextStyle(
              color: AuthColors.textPrimary,
              fontSize: 14,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
        const SizedBox(width: 10),
        SizedBox(
          width: 92,
          child: TextField(
            controller: controller,
            keyboardType: TextInputType.number,
            textInputAction: TextInputAction.done,
            style: const TextStyle(color: AuthColors.textPrimary, fontSize: 14),
            cursorColor: AuthColors.primary,
            decoration: InputDecoration(
              hintText: 'Cevap',
              hintStyle: const TextStyle(color: AuthColors.textTertiary),
              filled: true,
              fillColor: AuthColors.bgSecondary,
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 10,
                vertical: 8,
              ),
              border: _smallBorder(AuthColors.border),
              enabledBorder: _smallBorder(AuthColors.border),
              focusedBorder: _smallBorder(AuthColors.primary),
            ),
            onChanged: (value) {
              final token = challenge.challengeToken;
              if (token == null || value.trim().isEmpty) {
                onChanged(null);
                return;
              }
              onChanged(AuthCaptchaAnswer(token: token, answer: value));
            },
          ),
        ),
      ],
    );
  }

  OutlineInputBorder _smallBorder(Color color) {
    return OutlineInputBorder(
      borderRadius: BorderRadius.circular(4),
      borderSide: BorderSide(color: color),
    );
  }
}

class _HcaptchaButton extends StatelessWidget {
  const _HcaptchaButton({
    required this.siteKey,
    required this.completed,
    required this.onChanged,
  });

  final String? siteKey;
  final bool completed;
  final ValueChanged<AuthCaptchaAnswer?> onChanged;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 48,
      child: OutlinedButton(
        onPressed: siteKey == null
            ? null
            : () async {
                final token = await Navigator.of(context).push<String>(
                  MaterialPageRoute(
                    builder: (_) => HcaptchaScreen(siteKey: siteKey!),
                  ),
                );
                if (token == null || token.trim().isEmpty) return;
                onChanged(AuthCaptchaAnswer(token: token.trim()));
              },
        style: OutlinedButton.styleFrom(
          foregroundColor: completed
              ? AuthColors.success
              : AuthColors.textPrimary,
          side: const BorderSide(color: AuthColors.border),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        ),
        child: Text(completed ? 'Doğrulandı' : 'Doğrulamayı Aç'),
      ),
    );
  }
}

List<Widget> _withGaps(List<Widget> children, double gap) {
  final result = <Widget>[];
  for (var i = 0; i < children.length; i++) {
    if (i > 0) result.add(SizedBox(height: gap));
    result.add(children[i]);
  }
  return result;
}
