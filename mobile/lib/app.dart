import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'core/app_nav.dart';
import 'core/theme.dart';
import 'core/providers.dart';
import 'features/auth/login_screen.dart';
import 'features/home/home_shell.dart';
import 'core/onesignal_service.dart';

class TaxChatApp extends ConsumerStatefulWidget {
  const TaxChatApp({super.key});

  @override
  ConsumerState<TaxChatApp> createState() => _TaxChatAppState();
}

class _TaxChatAppState extends ConsumerState<TaxChatApp> {
  @override
  void initState() {
    super.initState();
    OneSignalService.initialize();
    Future.microtask(
      () => ref.read(authControllerProvider.notifier).bootstrap(),
    );
  }

  @override
  Widget build(BuildContext context) {
    final preferences = ref.watch(appPreferencesProvider);
    final authState = ref.watch(authControllerProvider);

    return Builder(
      builder: (context) {
        final systemBrightness =
            MediaQuery.maybeOf(context)?.platformBrightness ?? Brightness.dark;
        final palette = AppTheme.paletteFor(
          preferences.themeName,
          systemBrightness,
        );
        final theme = AppTheme.themed(palette);
        final scale = preferences.fontScale.clamp(0.85, 1.25);

        return MaterialApp(
          title: 'AethroWire',
          navigatorKey: appNavigatorKey,
          scaffoldMessengerKey: appMessengerKey,
          debugShowCheckedModeBanner: false,
          theme: theme,
          darkTheme: theme,
          themeMode: ThemeMode.light,
          builder: (context, child) {
            final media = MediaQuery.of(context);
            final inheritedScale = media.textScaler.scale(1);
            return MediaQuery(
              data: media.copyWith(
                textScaler: TextScaler.linear(
                  (inheritedScale * scale).clamp(0.85, 1.35),
                ),
              ),
              child: child ?? const SizedBox.shrink(),
            );
          },
          home: authState.isLoading && !authState.hasBootstrapped
              ? const _SplashScreen()
              : authState.isAuthenticated
              ? const HomeShell()
              : const LoginScreen(),
        );
      },
    );
  }
}

class _SplashScreen extends StatelessWidget {
  const _SplashScreen();

  @override
  Widget build(BuildContext context) {
    const splashBackground = Color(0xFF000000);
    const splashSurface = Color(0xFF1A1A1A);
    const splashPrimary = Color(0xFF2F9E74);
    const splashText = Color(0xFFFFFFFF);
    const splashMuted = Color(0xFFB5B5B5);
    const splashFaint = Color(0xFF8A8A8A);
    return Scaffold(
      backgroundColor: splashBackground,
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 40),
          child: Column(
            children: [
              const Spacer(flex: 4),
              Image.asset(
                'assets/images/dragon_logo.png',
                width: 190,
                height: 190,
                fit: BoxFit.contain,
              ),
              const SizedBox(height: 22),
              Text(
                'AethroWire',
                style: TextStyle(
                  color: splashText,
                  fontSize: 28,
                  fontWeight: FontWeight.w800,
                  letterSpacing: -0.7,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                'Bağlantın hazırlanıyor',
                style: TextStyle(
                  color: splashMuted,
                  fontSize: 14,
                  fontWeight: FontWeight.w500,
                ),
              ),
              const SizedBox(height: 34),
              SizedBox(
                width: 148,
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(999),
                  child: LinearProgressIndicator(
                    minHeight: 3,
                    color: splashPrimary,
                    backgroundColor: splashSurface,
                  ),
                ),
              ),
              const Spacer(flex: 5),
              Text(
                'GÜVENLİ • HIZLI • SENİN',
                style: TextStyle(
                  color: splashFaint,
                  fontSize: 10,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 1.5,
                ),
              ),
              const SizedBox(height: 22),
            ],
          ),
        ),
      ),
    );
  }
}
