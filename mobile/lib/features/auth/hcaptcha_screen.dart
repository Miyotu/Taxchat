import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../core/config.dart';
import '../../core/theme.dart';

class HcaptchaScreen extends StatefulWidget {
  const HcaptchaScreen({super.key, required this.siteKey});

  final String siteKey;

  @override
  State<HcaptchaScreen> createState() => _HcaptchaScreenState();
}

class _HcaptchaScreenState extends State<HcaptchaScreen> {
  late final WebViewController _controller;
  bool _loading = true;
  String? _message;

  @override
  void initState() {
    super.initState();
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(Colors.transparent)
      ..setNavigationDelegate(
        NavigationDelegate(
          onPageFinished: (_) {
            if (mounted) {
              setState(() {
                _loading = false;
                _message = null;
              });
            }
          },
          onWebResourceError: (error) {
            if (mounted && error.isForMainFrame == true) {
              setState(() {
                _loading = false;
                _message = 'Doğrulama yüklenemedi';
              });
            }
          },
        ),
      )
      ..addJavaScriptChannel(
        'CaptchaBridge',
        onMessageReceived: (message) {
          final token = message.message.trim();
          if (!mounted) return;
          if (token.isEmpty || token == '__captcha_error__') {
            setState(() => _message = 'Doğrulama tamamlanamadı');
            return;
          }
          Navigator.of(context).pop(token);
        },
      )
      ..loadHtmlString(_html(widget.siteKey), baseUrl: _captchaBaseUrl());
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Güvenlik Doğrulaması'),
        actions: [
          IconButton(
            tooltip: 'Yenile',
            onPressed: () {
              setState(() {
                _loading = true;
                _message = null;
              });
              _controller.reload();
            },
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: Stack(
        children: [
          WebViewWidget(controller: _controller),
          if (_loading)
            ColoredBox(
              color: colors.background,
              child: Center(
                child: CircularProgressIndicator(color: colors.primary),
              ),
            ),
          if (_message != null)
            Align(
              alignment: Alignment.bottomCenter,
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    color: colors.surface,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: colors.border),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Text(
                      _message!,
                      style: TextStyle(color: colors.text),
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

String _html(String siteKey) {
  final safeSiteKey = siteKey.replaceAll(RegExp(r'[^A-Za-z0-9_-]'), '');
  return '''
<!doctype html>
<html>
  <head>
    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
    <style>
      html, body {
        margin: 0;
        min-height: 100%;
        background: #0e1118;
        color: #f3f5fa;
        font-family: Arial, sans-serif;
      }
      main {
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
        box-sizing: border-box;
      }
      .box {
        width: 100%;
        max-width: 360px;
        display: flex;
        justify-content: center;
      }
    </style>
    <script>
      function onCaptchaSuccess(token) {
        CaptchaBridge.postMessage(token || '');
      }
      function onCaptchaError() {
        CaptchaBridge.postMessage('__captcha_error__');
      }
    </script>
    <script src="https://js.hcaptcha.com/1/api.js" async defer></script>
  </head>
  <body>
    <main>
      <div class="box">
        <div
          class="h-captcha"
          data-sitekey="$safeSiteKey"
          data-callback="onCaptchaSuccess"
          data-error-callback="onCaptchaError"
          data-expired-callback="onCaptchaError">
        </div>
      </div>
    </main>
  </body>
</html>
''';
}

String _captchaBaseUrl() {
  try {
    return Uri.parse(AppConfig.apiBaseUrl).origin;
  } catch (_) {
    return 'https://hcaptcha.com';
  }
}
