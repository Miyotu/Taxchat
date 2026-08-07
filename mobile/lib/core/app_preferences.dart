import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'storage.dart';

class AppPreferences {
  const AppPreferences({
    this.themeName = 'dark',
    this.fontScale = 1,
    this.lineHeight = 1.4,
    this.fontFamily = 'Segoe UI',
    this.bubbleStyle = 'rounded',
    this.compactMode = false,
    this.listDensity = 'comfortable',
    this.animationLevel = 0.65,
    this.wallpaperOpacity = 0.0,
    this.wallpaperBlur = 0.0,
    this.timeFormat = '24',
    this.dateFormat = 'local',
    this.scrollbarStyle = 'auto',
    this.iconSet = 'line',
    this.codeTheme = 'taxchat-dark',
    this.colorBlindMode = 'none',
    this.globalMute = false,
    this.dndEnabled = false,
    this.dndStart = '22:00',
    this.dndEnd = '08:00',
    this.notificationSound = 'AethroWire Pop',
    this.vibration = true,
    this.popups = true,
    this.mediaAutoDownload = false,
    this.locationSharing = false,
    this.noiseSuppression = true,
    this.echoCancellation = true,
    this.autoGainControl = true,
    this.pushToTalk = false,
    this.voiceActivationThreshold = 0.45,
    this.lowBandwidthMode = false,
  });

  final String themeName;
  final double fontScale;
  final double lineHeight;
  final String fontFamily;
  final String bubbleStyle;
  final bool compactMode;
  final String listDensity;
  final double animationLevel;
  final double wallpaperOpacity;
  final double wallpaperBlur;
  final String timeFormat;
  final String dateFormat;
  final String scrollbarStyle;
  final String iconSet;
  final String codeTheme;
  final String colorBlindMode;
  final bool globalMute;
  final bool dndEnabled;
  final String dndStart;
  final String dndEnd;
  final String notificationSound;
  final bool vibration;
  final bool popups;
  final bool mediaAutoDownload;
  final bool locationSharing;
  final bool noiseSuppression;
  final bool echoCancellation;
  final bool autoGainControl;
  final bool pushToTalk;
  final double voiceActivationThreshold;
  final bool lowBandwidthMode;

  double get messageMaxWidthFactor => compactMode ? 0.78 : 0.74;
  double get listVerticalPadding => listDensity == 'compact' ? 8 : 12;
  double get bubbleRadius => bubbleStyle == 'flat' ? 8 : 18;

  AppPreferences copyWith({
    String? themeName,
    double? fontScale,
    double? lineHeight,
    String? fontFamily,
    String? bubbleStyle,
    bool? compactMode,
    String? listDensity,
    double? animationLevel,
    double? wallpaperOpacity,
    double? wallpaperBlur,
    String? timeFormat,
    String? dateFormat,
    String? scrollbarStyle,
    String? iconSet,
    String? codeTheme,
    String? colorBlindMode,
    bool? globalMute,
    bool? dndEnabled,
    String? dndStart,
    String? dndEnd,
    String? notificationSound,
    bool? vibration,
    bool? popups,
    bool? mediaAutoDownload,
    bool? locationSharing,
    bool? noiseSuppression,
    bool? echoCancellation,
    bool? autoGainControl,
    bool? pushToTalk,
    double? voiceActivationThreshold,
    bool? lowBandwidthMode,
  }) {
    return AppPreferences(
      themeName: themeName ?? this.themeName,
      fontScale: fontScale ?? this.fontScale,
      lineHeight: lineHeight ?? this.lineHeight,
      fontFamily: fontFamily ?? this.fontFamily,
      bubbleStyle: bubbleStyle ?? this.bubbleStyle,
      compactMode: compactMode ?? this.compactMode,
      listDensity: listDensity ?? this.listDensity,
      animationLevel: animationLevel ?? this.animationLevel,
      wallpaperOpacity: wallpaperOpacity ?? this.wallpaperOpacity,
      wallpaperBlur: wallpaperBlur ?? this.wallpaperBlur,
      timeFormat: timeFormat ?? this.timeFormat,
      dateFormat: dateFormat ?? this.dateFormat,
      scrollbarStyle: scrollbarStyle ?? this.scrollbarStyle,
      iconSet: iconSet ?? this.iconSet,
      codeTheme: codeTheme ?? this.codeTheme,
      colorBlindMode: colorBlindMode ?? this.colorBlindMode,
      globalMute: globalMute ?? this.globalMute,
      dndEnabled: dndEnabled ?? this.dndEnabled,
      dndStart: dndStart ?? this.dndStart,
      dndEnd: dndEnd ?? this.dndEnd,
      notificationSound: notificationSound ?? this.notificationSound,
      vibration: vibration ?? this.vibration,
      popups: popups ?? this.popups,
      mediaAutoDownload: mediaAutoDownload ?? this.mediaAutoDownload,
      locationSharing: locationSharing ?? this.locationSharing,
      noiseSuppression: noiseSuppression ?? this.noiseSuppression,
      echoCancellation: echoCancellation ?? this.echoCancellation,
      autoGainControl: autoGainControl ?? this.autoGainControl,
      pushToTalk: pushToTalk ?? this.pushToTalk,
      voiceActivationThreshold:
          voiceActivationThreshold ?? this.voiceActivationThreshold,
      lowBandwidthMode: lowBandwidthMode ?? this.lowBandwidthMode,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'themeName': themeName,
      'fontScale': fontScale,
      'lineHeight': lineHeight,
      'fontFamily': fontFamily,
      'bubbleStyle': bubbleStyle,
      'compactMode': compactMode,
      'listDensity': listDensity,
      'animationLevel': animationLevel,
      'wallpaperOpacity': wallpaperOpacity,
      'wallpaperBlur': wallpaperBlur,
      'timeFormat': timeFormat,
      'dateFormat': dateFormat,
      'scrollbarStyle': scrollbarStyle,
      'iconSet': iconSet,
      'codeTheme': codeTheme,
      'colorBlindMode': colorBlindMode,
      'globalMute': globalMute,
      'dndEnabled': dndEnabled,
      'dndStart': dndStart,
      'dndEnd': dndEnd,
      'notificationSound': notificationSound,
      'vibration': vibration,
      'popups': popups,
      'mediaAutoDownload': mediaAutoDownload,
      'locationSharing': locationSharing,
      'noiseSuppression': noiseSuppression,
      'echoCancellation': echoCancellation,
      'autoGainControl': autoGainControl,
      'pushToTalk': pushToTalk,
      'voiceActivationThreshold': voiceActivationThreshold,
      'lowBandwidthMode': lowBandwidthMode,
    };
  }

  factory AppPreferences.fromJson(Map<String, dynamic> json) {
    return AppPreferences(
      themeName: _string(json['themeName'], 'dark'),
      fontScale: _double(json['fontScale'], 1),
      lineHeight: _double(json['lineHeight'], 1.4),
      fontFamily: _string(json['fontFamily'], 'Segoe UI'),
      bubbleStyle: _string(json['bubbleStyle'], 'rounded'),
      compactMode: _bool(json['compactMode'], false),
      listDensity: _string(json['listDensity'], 'comfortable'),
      animationLevel: _double(json['animationLevel'], 0.65),
      wallpaperOpacity: _double(json['wallpaperOpacity'], 0.0),
      wallpaperBlur: _double(json['wallpaperBlur'], 0.0),
      timeFormat: _string(json['timeFormat'], '24'),
      dateFormat: _string(json['dateFormat'], 'local'),
      scrollbarStyle: _string(json['scrollbarStyle'], 'auto'),
      iconSet: _string(json['iconSet'], 'line'),
      codeTheme: _string(json['codeTheme'], 'taxchat-dark'),
      colorBlindMode: _string(json['colorBlindMode'], 'none'),
      globalMute: _bool(json['globalMute'], false),
      dndEnabled: _bool(json['dndEnabled'], false),
      dndStart: _string(json['dndStart'], '22:00'),
      dndEnd: _string(json['dndEnd'], '08:00'),
      notificationSound: _string(json['notificationSound'], 'AethroWire Pop'),
      vibration: _bool(json['vibration'], true),
      popups: _bool(json['popups'], true),
      mediaAutoDownload: _bool(json['mediaAutoDownload'], false),
      locationSharing: _bool(json['locationSharing'], false),
      noiseSuppression: _bool(json['noiseSuppression'], true),
      echoCancellation: _bool(json['echoCancellation'], true),
      autoGainControl: _bool(json['autoGainControl'], true),
      pushToTalk: _bool(json['pushToTalk'], false),
      voiceActivationThreshold: _double(json['voiceActivationThreshold'], 0.45),
      lowBandwidthMode: _bool(json['lowBandwidthMode'], false),
    );
  }

  static String _string(dynamic value, String fallback) {
    return value is String && value.isNotEmpty ? value : fallback;
  }

  static bool _bool(dynamic value, bool fallback) {
    return value is bool ? value : fallback;
  }

  static double _double(dynamic value, double fallback) {
    if (value is num) return value.toDouble();
    if (value is String) return double.tryParse(value) ?? fallback;
    return fallback;
  }
}

class AppPreferencesController extends StateNotifier<AppPreferences> {
  AppPreferencesController(this._storage) : super(_read(_storage));

  final AppStorage _storage;

  static AppPreferences _read(AppStorage storage) {
    final raw = storage.getString('taxchat.preferences');
    if (raw == null || raw.isEmpty) return const AppPreferences();
    try {
      return AppPreferences.fromJson(jsonDecode(raw) as Map<String, dynamic>);
    } catch (_) {
      return const AppPreferences();
    }
  }

  Future<void> update(AppPreferences preferences) async {
    state = preferences;
    await _storage.setString(
      'taxchat.preferences',
      jsonEncode(preferences.toJson()),
    );
  }

  Future<void> patch(AppPreferences Function(AppPreferences value) updater) {
    return update(updater(state));
  }
}
