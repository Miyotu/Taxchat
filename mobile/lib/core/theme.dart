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

  // Masaüstündeki türetilmiş renkler (main.css / chat.css).
  /// --accent-solid: beyaz yazı taşıyan vurgu yüzeyleri.
  Color get accentSolid => Color.lerp(Colors.black, primary, 0.82)!;

  /// --surface-panel ve --surface-card.
  Color get panel => Color.lerp(sidebar, text, 0.05)!;
  Color get card => Color.lerp(sidebar, text, 0.08)!;

  /// --surface-border.
  Color get hairline => text.withValues(alpha: 0.12);
}

class AppTheme {
  // Değerler masaüstü temalarıyla birebir aynıdır:
  // client/src/css/themes/<ad>.css
  static const darkPalette = TaxChatPalette(
    name: 'dark',
    label: 'Karanlık',
    brightness: Brightness.dark,
    primary: Color(0xFF2F9E74),
    primaryHover: Color(0xFF278664),
    background: Color(0xFF000000),
    sidebar: Color(0xFF0A0A0A),
    surface: Color(0xFF141414),
    surfaceAlt: Color(0xFF1A1A1A),
    border: Color(0xFF1F1F1F),
    text: Color(0xFFFFFFFF),
    textMuted: Color(0xFFB5B5B5),
    textFaint: Color(0xFF8A8A8A),
    success: Color(0xFF3BA55C),
    warning: Color(0xFFFAA61A),
    error: Color(0xFFED4245),
    info: Color(0xFF4C8DFF),
    sent: Color(0xFF1F6D4C),
    received: Color(0xFF1A1A1A),
  );

  static const lightPalette = TaxChatPalette(
    name: 'light',
    label: 'Aydınlık',
    brightness: Brightness.light,
    primary: Color(0xFF1F8A62),
    primaryHover: Color(0xFF187352),
    background: Color(0xFFFFFFFF),
    sidebar: Color(0xFFF8F9FA),
    surface: Color(0xFFE9ECEF),
    surfaceAlt: Color(0xFFDEE2E6),
    border: Color(0xFFDEE2E6),
    text: Color(0xFF1A1A2E),
    textMuted: Color(0xFF495057),
    textFaint: Color(0xFF6C757D),
    success: Color(0xFF22C55E),
    warning: Color(0xFFF59E0B),
    error: Color(0xFFEF4444),
    info: Color(0xFF3B82F6),
    sent: Color(0xFF1F8A62),
    received: Color(0xFFE9ECEF),
  );

  static const classicPalette = TaxChatPalette(
    name: 'classic',
    label: 'Klasik',
    brightness: Brightness.dark,
    primary: Color(0xFF7C3AED),
    primaryHover: Color(0xFF6D28D9),
    background: Color(0xFF0F0F1A),
    sidebar: Color(0xFF1A1A2E),
    surface: Color(0xFF252542),
    surfaceAlt: Color(0xFF2D2D4A),
    border: Color(0xFF2D2D4A),
    text: Color(0xFFFFFFFF),
    textMuted: Color(0xFFA0A0B0),
    textFaint: Color(0xFF8A8AA0),
    success: Color(0xFF22C55E),
    warning: Color(0xFFF59E0B),
    error: Color(0xFFEF4444),
    info: Color(0xFF3B82F6),
    sent: Color(0xFF7C3AED),
    received: Color(0xFF252542),
  );

  static const purplePalette = TaxChatPalette(
    name: 'purple',
    label: 'Mor',
    brightness: Brightness.dark,
    primary: Color(0xFFA855F7),
    primaryHover: Color(0xFF9333EA),
    background: Color(0xFF1E1033),
    sidebar: Color(0xFF2D1F4E),
    surface: Color(0xFF3D2B68),
    surfaceAlt: Color(0xFF4A3578),
    border: Color(0xFF4A3578),
    text: Color(0xFFF5F3FF),
    textMuted: Color(0xFFC4B5FD),
    textFaint: Color(0xFFA78BFA),
    success: Color(0xFF34D399),
    warning: Color(0xFFFBBF24),
    error: Color(0xFFF87171),
    info: Color(0xFF60A5FA),
    sent: Color(0xFFA855F7),
    received: Color(0xFF3D2B68),
  );

  static const sagePalette = TaxChatPalette(
    name: 'sage',
    label: 'Adaçayı',
    brightness: Brightness.light,
    primary: Color(0xFF2F8F6B),
    primaryHover: Color(0xFF27775A),
    background: Color(0xFFF4F8F3),
    sidebar: Color(0xFFE7F0E8),
    surface: Color(0xFFD6E5D8),
    surfaceAlt: Color(0xFFDBE9DC),
    border: Color(0xFFCAD8CE),
    text: Color(0xFF153126),
    textMuted: Color(0xFF436457),
    textFaint: Color(0xFF6C857A),
    success: Color(0xFF3D9F6F),
    warning: Color(0xFFC99034),
    error: Color(0xFFD25D5D),
    info: Color(0xFF2F8F6B),
    sent: Color(0xFF2F8F6B),
    received: Color(0xFFE6EFE8),
  );

  static const midnightPalette = TaxChatPalette(
    name: 'midnight',
    label: 'Midnight',
    brightness: Brightness.dark,
    primary: Color(0xFF4F8CFF),
    primaryHover: Color(0xFF3F74D1),
    background: Color(0xFF0F1724),
    sidebar: Color(0xFF131C2B),
    surface: Color(0xFF1A2536),
    surfaceAlt: Color(0xFF223047),
    border: Color(0xFF243247),
    text: Color(0xFFEEF4FF),
    textMuted: Color(0xFF9AA9C2),
    textFaint: Color(0xFF8695AD),
    success: Color(0xFF3DBB8A),
    warning: Color(0xFFFFB454),
    error: Color(0xFFFF6B81),
    info: Color(0xFF4F8CFF),
    sent: Color(0xFF3C7DFF),
    received: Color(0xFF182336),
  );

  static const carbonPalette = TaxChatPalette(
    name: 'carbon',
    label: 'Carbon',
    brightness: Brightness.dark,
    primary: Color(0xFF4FC3B3),
    primaryHover: Color(0xFF36A596),
    background: Color(0xFF121314),
    sidebar: Color(0xFF17191A),
    surface: Color(0xFF1D2021),
    surfaceAlt: Color(0xFF232729),
    border: Color(0xFF24292B),
    text: Color(0xFFF5F7F7),
    textMuted: Color(0xFFB4BBBD),
    textFaint: Color(0xFF7A8588),
    success: Color(0xFF40C48F),
    warning: Color(0xFFF3B14B),
    error: Color(0xFFFF6B6B),
    info: Color(0xFF4FC3B3),
    sent: Color(0xFF2F8F84),
    received: Color(0xFF1B1F21),
  );

  static const alloyPalette = TaxChatPalette(
    name: 'alloy',
    label: 'Alloy',
    brightness: Brightness.dark,
    primary: Color(0xFF78A8FF),
    primaryHover: Color(0xFF5D8FE8),
    background: Color(0xFF191A1B),
    sidebar: Color(0xFF1F2122),
    surface: Color(0xFF26282A),
    surfaceAlt: Color(0xFF2D3033),
    border: Color(0xFF2C3035),
    text: Color(0xFFF4F6FB),
    textMuted: Color(0xFFBBC2CF),
    textFaint: Color(0xFF808896),
    success: Color(0xFF48C78E),
    warning: Color(0xFFF3B35C),
    error: Color(0xFFFF7676),
    info: Color(0xFF78A8FF),
    sent: Color(0xFF4B7AD4),
    received: Color(0xFF232629),
  );

  static const slatePalette = TaxChatPalette(
    name: 'slate',
    label: 'Slate',
    brightness: Brightness.dark,
    primary: Color(0xFF8EA2FF),
    primaryHover: Color(0xFF7388EA),
    background: Color(0xFF161717),
    sidebar: Color(0xFF1B1D1D),
    surface: Color(0xFF222526),
    surfaceAlt: Color(0xFF2A2E2F),
    border: Color(0xFF2A2F31),
    text: Color(0xFFF4F6F8),
    textMuted: Color(0xFFB6BEC4),
    textFaint: Color(0xFF7B868E),
    success: Color(0xFF43C18B),
    warning: Color(0xFFF0B15A),
    error: Color(0xFFFF7474),
    info: Color(0xFF8EA2FF),
    sent: Color(0xFF5F73D4),
    received: Color(0xFF212426),
  );

  static const palettes = <TaxChatPalette>[
    darkPalette,
    lightPalette,
    classicPalette,
    purplePalette,
    sagePalette,
    midnightPalette,
    carbonPalette,
    alloyPalette,
    slatePalette,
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
      onPrimary: Colors.white,
      secondary: palette.info,
      tertiary: palette.primaryHover,
      surface: palette.surface,
      error: palette.error,
    ).copyWith(
      onSurface: palette.text,
      outline: palette.border,
      surfaceTint: Colors.transparent,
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
          backgroundColor: palette.accentSolid,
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
          side: BorderSide(color: palette.hairline),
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
        backgroundColor: palette.accentSolid,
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
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: palette.panel,
        modalBackgroundColor: palette.panel,
        surfaceTintColor: Colors.transparent,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
        ),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: palette.panel,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: palette.hairline),
        ),
      ),
      snackBarTheme: SnackBarThemeData(
        backgroundColor: palette.card,
        contentTextStyle: TextStyle(color: palette.text),
        actionTextColor: palette.primary,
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
