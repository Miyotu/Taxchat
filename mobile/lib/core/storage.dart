import 'package:shared_preferences/shared_preferences.dart';

class AppStorage {
  AppStorage(this._prefs);

  final SharedPreferences _prefs;

  static Future<AppStorage> init() async {
    final prefs = await SharedPreferences.getInstance();
    return AppStorage(prefs);
  }

  static const _tokenKey = 'auth_token';
  static const _refreshTokenKey = 'refresh_token';
  static const _userKey = 'user_json';
  static const _themeModeKey = 'theme_mode';
  static const _preferredStatusKey = 'preferredStatus';

  /// Kullanıcının seçebildiği durumlar; `offline` = Görünmez.
  static const statuses = ['online', 'away', 'busy', 'offline'];

  String? getToken() => _prefs.getString(_tokenKey);
  Future<void> setToken(String? token) async {
    if (token == null) {
      await _prefs.remove(_tokenKey);
    } else {
      await _prefs.setString(_tokenKey, token);
    }
  }

  String? getRefreshToken() => _prefs.getString(_refreshTokenKey);
  Future<void> setRefreshToken(String? token) async {
    if (token == null) {
      await _prefs.remove(_refreshTokenKey);
    } else {
      await _prefs.setString(_refreshTokenKey, token);
    }
  }

  String? getUserJson() => _prefs.getString(_userKey);
  Future<void> setUserJson(String? json) async {
    if (json == null) {
      await _prefs.remove(_userKey);
    } else {
      await _prefs.setString(_userKey, json);
    }
  }

  String? getPreferredStatus() {
    final value = _prefs.getString(_preferredStatusKey);
    return statuses.contains(value) ? value : null;
  }

  Future<void> setPreferredStatus(String? value) =>
      setString(_preferredStatusKey, value);

  String? getThemeMode() => _prefs.getString(_themeModeKey);
  Future<void> setThemeMode(String? value) async {
    if (value == null) {
      await _prefs.remove(_themeModeKey);
    } else {
      await _prefs.setString(_themeModeKey, value);
    }
  }

  String? getString(String key) => _prefs.getString(key);

  List<String> getStringList(String key) => _prefs.getStringList(key) ?? [];

  Future<void> setStringList(String key, List<String> value) async {
    await _prefs.setStringList(key, value);
  }

  Future<void> setString(String key, String? value) async {
    if (value == null) {
      await _prefs.remove(key);
    } else {
      await _prefs.setString(key, value);
    }
  }

  bool? getBool(String key) => _prefs.getBool(key);

  Future<void> setBool(String key, bool? value) async {
    if (value == null) {
      await _prefs.remove(key);
    } else {
      await _prefs.setBool(key, value);
    }
  }

  double? getDouble(String key) => _prefs.getDouble(key);

  Future<void> setDouble(String key, double? value) async {
    if (value == null) {
      await _prefs.remove(key);
    } else {
      await _prefs.setDouble(key, value);
    }
  }
}
