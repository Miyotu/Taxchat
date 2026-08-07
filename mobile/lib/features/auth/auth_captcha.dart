class AuthCaptchaChallenge {
  const AuthCaptchaChallenge({
    required this.enabled,
    this.provider,
    this.siteKey,
    this.question,
    this.challengeToken,
    this.expiresInMs,
  });

  final bool enabled;
  final String? provider;
  final String? siteKey;
  final String? question;
  final String? challengeToken;
  final int? expiresInMs;

  bool get isLocal =>
      provider == 'local' || (challengeToken != null && question != null);

  bool get isHcaptcha =>
      provider == 'hcaptcha' || (siteKey != null && challengeToken == null);

  factory AuthCaptchaChallenge.fromJson(Map<String, dynamic> json) {
    final provider = _string(json['provider'])?.toLowerCase();
    final siteKey = _string(json['siteKey'] ?? json['site_key']);
    final question = _string(json['question']);
    final challengeToken = _string(
      json['challengeToken'] ?? json['challenge_token'],
    );
    final resolvedProvider =
        provider ??
        (challengeToken != null
            ? 'local'
            : siteKey != null
            ? 'hcaptcha'
            : null);

    return AuthCaptchaChallenge(
      enabled:
          json['enabled'] == true ||
          resolvedProvider != null ||
          siteKey != null ||
          challengeToken != null,
      provider: resolvedProvider,
      siteKey: siteKey,
      question: question,
      challengeToken: challengeToken,
      expiresInMs: _int(json['expiresInMs'] ?? json['expires_in_ms']),
    );
  }
}

class AuthCaptchaAnswer {
  const AuthCaptchaAnswer({required this.token, this.answer});

  final String token;
  final String? answer;

  Map<String, dynamic> toPayload() {
    return {
      'captchaToken': token,
      if (answer != null && answer!.trim().isNotEmpty)
        'captchaAnswer': answer!.trim(),
    };
  }
}

String? _string(Object? value) {
  if (value == null) return null;
  final text = value.toString().trim();
  return text.isEmpty ? null : text;
}

int? _int(Object? value) {
  if (value is int) return value;
  if (value is num) return value.toInt();
  if (value is String) return int.tryParse(value);
  return null;
}
