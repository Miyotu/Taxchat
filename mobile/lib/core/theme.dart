import 'package:flutter/material.dart';

class TaxChatPalette {
  const TaxChatPalette({
    required this.name,
    required this.label,
    required this.brightness,
    required this.primary,
    required this.primaryHover,
    required this.background,
    required this.sidebar,
    required this.surface,
    required this.surfaceAlt,
    required this.border,
    required this.text,
    required this.textMuted,
    required this.textFaint,
    required this.success,
    required this.warning,
    required this.error,
    required this.info,
    required this.sent,
    required this.received,
  });

  final String name;
  final String label;
  final Brightness brightness;
  final Color primary;
  final Color primaryHover;
  final Color background;
  final Color sidebar;
  final Color surface;
  final Color surfaceAlt;
  final Color border;
  final Color text;
  final Color textMuted;
  final Color textFaint;
  final Color success;
  final Color warning;
  final Color error;
  final Color info;
  final Color sent;
  final Color received;

  bool get isDark => brightness == Brightness.dark;
}

class AppTheme {
  static const darkPalette = TaxChatPalette(
    name: 'dark',
    label: 'Karanlık',
    brightness: Brightness.dark,
    primary: Color(0xFFAD91FF),
    primaryHover: Color(0xFF9477F2),
    background: Color(0xFF0E1118),
    sidebar: Color(0xFF151924),
    surface: Color(0xFF1B2030),
    surfaceAlt: Color(0xFF242B3D),
    border: Color(0xFF2F374B),
    text: Color(0xFFF3F5FA),
    textMuted: Color(0xFFB7BFCE),
    textFaint: Color(0xFF80899B),
    success: Color(0xFF43B581),
    warning: Color(0xFFFAA61A),
    error: Color(0xFFF04747),
    info: Color(0xFF5B8DEF),
    sent: Color(0xFF6D5DF2),
    received: Color(0xFF252D40),
  );

  static const lightPalette = TaxChatPalette(
    name: 'light',
    label: 'Aydınlık',
    brightness: Brightness.light,
    primary: Color(0xFF5865F2),
    primaryHover: Color(0xFF4752C4),
    background: Color(0xFFF6F7FB),
    sidebar: Color(0xFFFFFFFF),
    surface: Color(0xFFFFFFFF),
    surfaceAlt: Color(0xFFEFF2F8),
    border: Color(0xFFDDE3EF),
    text: Color(0xFF172033),
    textMuted: Color(0xFF56627A),
    textFaint: Color(0xFF8A94A8),
    success: Color(0xFF2F9E64),
    warning: Color(0xFFB87500),
    error: Color(0xFFD83C3E),
    info: Color(0xFF3A6BE8),
    sent: Color(0xFF5865F2),
    received: Color(0xFFFFFFFF),
  );

  static const classicPalette = TaxChatPalette(
    name: 'classic',
    label: 'Klasik',
    brightness: Brightness.dark,
    primary: Color(0xFF7289DA),
    primaryHover: Color(0xFF5F73BC),
    background: Color(0xFF202225),
    sidebar: Color(0xFF2F3136),
    surface: Color(0xFF36393F),
    surfaceAlt: Color(0xFF40444B),
    border: Color(0xFF24262B),
    text: Color(0xFFDCDDDE),
    textMuted: Color(0xFFB9BBBE),
    textFaint: Color(0xFF72767D),
    success: Color(0xFF43B581),
    warning: Color(0xFFFAA61A),
    error: Color(0xFFF04747),
    info: Color(0xFF7289DA),
    sent: Color(0xFF5865F2),
    received: Color(0xFF40444B),
  );

  static const purplePalette = TaxChatPalette(
    name: 'purple',
    label: 'Mor',
    brightness: Brightness.dark,
    primary: Color(0xFFC084FC),
    primaryHover: Color(0xFFA855F7),
    background: Color(0xFF14111E),
    sidebar: Color(0xFF1D1730),
    surface: Color(0xFF251D3D),
    surfaceAlt: Color(0xFF30264D),
    border: Color(0xFF46346D),
    text: Color(0xFFF7F2FF),
    textMuted: Color(0xFFCFC3E8),
    textFaint: Color(0xFF978AB4),
    success: Color(0xFF2DD4BF),
    warning: Color(0xFFFBBF24),
    error: Color(0xFFFB7185),
    info: Color(0xFFA78BFA),
    sent: Color(0xFF8B5CF6),
    received: Color(0xFF352953),
  );

  static const sagePalette = TaxChatPalette(
    name: 'sage',
    label: 'Adaçayı',
    brightness: Brightness.light,
    primary: Color(0xFF3B8F6D),
    primaryHover: Color(0xFF2F765A),
    background: Color(0xFFF4F7F2),
    sidebar: Color(0xFFFFFFFF),
    surface: Color(0xFFFFFFFF),
    surfaceAlt: Color(0xFFE9F0E7),
    border: Color(0xFFD6E0D2),
    text: Color(0xFF16251D),
    textMuted: Color(0xFF526357),
    textFaint: Color(0xFF819082),
    success: Color(0xFF2F9E64),
    warning: Color(0xFFB7791F),
    error: Color(0xFFC24141),
    info: Color(0xFF2F80ED),
    sent: Color(0xFF3B8F6D),
    received: Color(0xFFFFFFFF),
  );

  static const midnightPalette = TaxChatPalette(
    name: 'midnight',
    label: 'Midnight',
    brightness: Brightness.dark,
    primary: Color(0xFF5B8DEF),
    primaryHover: Color(0xFF4776D1),
    background: Color(0xFF050816),
    sidebar: Color(0xFF0A1022),
    surface: Color(0xFF10182C),
    surfaceAlt: Color(0xFF17223A),
    border: Color(0xFF223250),
    text: Color(0xFFF4F7FF),
    textMuted: Color(0xFFB2BED6),
    textFaint: Color(0xFF78849E),
    success: Color(0xFF34D399),
    warning: Color(0xFFF59E0B),
    error: Color(0xFFEF4444),
    info: Color(0xFF60A5FA),
    sent: Color(0xFF5B8DEF),
    received: Color(0xFF17223A),
  );

  static const carbonPalette = TaxChatPalette(
    name: 'carbon',
    label: 'Carbon',
    brightness: Brightness.dark,
    primary: Color(0xFF22D3EE),
    primaryHover: Color(0xFF06B6D4),
    background: Color(0xFF090A0C),
    sidebar: Color(0xFF111316),
    surface: Color(0xFF191C20),
    surfaceAlt: Color(0xFF24282E),
    border: Color(0xFF303640),
    text: Color(0xFFF2F5F7),
    textMuted: Color(0xFFB4BCC5),
    textFaint: Color(0xFF78828E),
    success: Color(0xFF22C55E),
    warning: Color(0xFFEAB308),
    error: Color(0xFFEF4444),
    info: Color(0xFF38BDF8),
    sent: Color(0xFF0891B2),
    received: Color(0xFF24282E),
  );

  static const palettes = <TaxChatPalette>[
    darkPalette,
    classicPalette,
    lightPalette,
    purplePalette,
    sagePalette,
    midnightPalette,
    carbonPalette,
  ];

  static TaxChatPalette paletteFor(String name, Brightness systemBrightness) {
    if (name == 'system') {
      return systemBrightness == Brightness.dark ? darkPalette : lightPalette;
    }
    return palettes.firstWhere(
      (palette) => palette.name == name,
      orElse: () => darkPalette,
    );
  }

  static ThemeData themed(TaxChatPalette palette) {
    // NOT: ColorScheme.fromSeed bazı Material bileşenleri için yeşilimsi
    // tertiary/secondaryContainer tonları üretebiliyor. Bunları palete
    // sabitleyerek arayüzün her yerde tema renginde (ör. mor) kalmasını sağlıyoruz.
    final scheme = ColorScheme.fromSeed(
      seedColor: palette.primary,
      brightness: palette.brightness,
      primary: palette.primary,
      secondary: palette.info,
      tertiary: palette.primaryHover,
      surface: palette.surface,
      error: palette.error,
    ).copyWith(
      onSurface: palette.text,
      outline: palette.border,
      surfaceTint: palette.primary,
      primaryContainer: palette.surfaceAlt,
      secondaryContainer: palette.surfaceAlt,
      tertiaryContainer: palette.surfaceAlt,
      onSecondaryContainer: palette.text,
      onTertiaryContainer: palette.text,
      onPrimaryContainer: palette.text,
    );

    final base = ThemeData(
      colorScheme: scheme,
      brightness: palette.brightness,
      scaffoldBackgroundColor: palette.background,
      useMaterial3: true,
      fontFamily: 'Segoe UI',
    );

    return base.copyWith(
      appBarTheme: AppBarTheme(
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        backgroundColor: palette.sidebar,
        foregroundColor: palette.text,
        titleTextStyle: TextStyle(
          color: palette.text,
          fontWeight: FontWeight.w700,
          fontSize: 18,
        ),
      ),
      bottomNavigationBarTheme: BottomNavigationBarThemeData(
        backgroundColor: palette.sidebar,
        selectedItemColor: palette.primary,
        unselectedItemColor: palette.textFaint,
        type: BottomNavigationBarType.fixed,
        elevation: 0,
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: palette.sidebar,
        indicatorColor: palette.primary.withValues(alpha: 0.14),
        labelTextStyle: WidgetStateProperty.resolveWith(
          (states) => TextStyle(
            color: states.contains(WidgetState.selected)
                ? palette.primary
                : palette.textFaint,
            fontWeight: FontWeight.w600,
            fontSize: 12,
          ),
        ),
        iconTheme: WidgetStateProperty.resolveWith(
          (states) => IconThemeData(
            color: states.contains(WidgetState.selected)
                ? palette.primary
                : palette.textFaint,
          ),
        ),
      ),
      cardTheme: CardThemeData(
        elevation: 0,
        color: palette.surface,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: BorderSide(color: palette.border),
        ),
      ),
      dividerTheme: DividerThemeData(color: palette.border, thickness: 1),
      chipTheme: base.chipTheme.copyWith(
        backgroundColor: palette.surfaceAlt,
        selectedColor: palette.primary.withValues(alpha: 0.18),
        side: BorderSide(color: palette.border),
        labelStyle: TextStyle(color: palette.text),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: palette.primary,
          foregroundColor: Colors.white,
          disabledBackgroundColor: palette.surfaceAlt,
          disabledForegroundColor: palette.textFaint,
          minimumSize: const Size(44, 44),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
          ),
          textStyle: const TextStyle(fontWeight: FontWeight.w700),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: palette.text,
          minimumSize: const Size(44, 44),
          side: BorderSide(color: palette.border),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
          ),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: palette.primary,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(10),
          ),
        ),
      ),
      floatingActionButtonTheme: FloatingActionButtonThemeData(
        backgroundColor: palette.primary,
        foregroundColor: Colors.white,
        elevation: 4,
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: palette.surfaceAlt,
        hintStyle: TextStyle(color: palette.textFaint),
        labelStyle: TextStyle(color: palette.textMuted),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 14,
          vertical: 13,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: palette.border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: palette.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: palette.primary, width: 1.5),
        ),
      ),
      snackBarTheme: SnackBarThemeData(
        backgroundColor: palette.surface,
        contentTextStyle: TextStyle(color: palette.text),
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
      switchTheme: SwitchThemeData(
        thumbColor: WidgetStateProperty.resolveWith(
          (states) => states.contains(WidgetState.selected)
              ? palette.primary
              : palette.textFaint,
        ),
        trackColor: WidgetStateProperty.resolveWith(
          (states) => states.contains(WidgetState.selected)
              ? palette.primary.withValues(alpha: 0.35)
              : palette.surfaceAlt,
        ),
      ),
      sliderTheme: SliderThemeData(
        activeTrackColor: palette.primary,
        thumbColor: palette.primary,
        inactiveTrackColor: palette.surfaceAlt,
      ),
      textTheme: base.textTheme.apply(
        bodyColor: palette.text,
        displayColor: palette.text,
      ),
      extensions: <ThemeExtension<dynamic>>[TaxChatColors(palette)],
    );
  }
}

class TaxChatColors extends ThemeExtension<TaxChatColors> {
  const TaxChatColors(this.palette);

  final TaxChatPalette palette;

  @override
  TaxChatColors copyWith({TaxChatPalette? palette}) {
    return TaxChatColors(palette ?? this.palette);
  }

  @override
  TaxChatColors lerp(ThemeExtension<TaxChatColors>? other, double t) {
    if (other is! TaxChatColors) return this;
    Color mix(Color a, Color b) => Color.lerp(a, b, t) ?? a;
    final b = other.palette;
    return TaxChatColors(
      TaxChatPalette(
        name: t < 0.5 ? palette.name : b.name,
        label: t < 0.5 ? palette.label : b.label,
        brightness: t < 0.5 ? palette.brightness : b.brightness,
        primary: mix(palette.primary, b.primary),
        primaryHover: mix(palette.primaryHover, b.primaryHover),
        background: mix(palette.background, b.background),
        sidebar: mix(palette.sidebar, b.sidebar),
        surface: mix(palette.surface, b.surface),
        surfaceAlt: mix(palette.surfaceAlt, b.surfaceAlt),
        border: mix(palette.border, b.border),
        text: mix(palette.text, b.text),
        textMuted: mix(palette.textMuted, b.textMuted),
        textFaint: mix(palette.textFaint, b.textFaint),
        success: mix(palette.success, b.success),
        warning: mix(palette.warning, b.warning),
        error: mix(palette.error, b.error),
        info: mix(palette.info, b.info),
        sent: mix(palette.sent, b.sent),
        received: mix(palette.received, b.received),
      ),
    );
  }
}

extension TaxChatTheme on BuildContext {
  TaxChatPalette get colors {
    final extension = Theme.of(this).extension<TaxChatColors>();
    return extension?.palette ?? AppTheme.darkPalette;
  }
}
