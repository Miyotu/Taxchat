import 'package:dio/dio.dart';

import '../../core/api_client.dart';
import '../../core/uploads.dart';

class AdminMetric {
  const AdminMetric({
    required this.label,
    required this.value,
    required this.icon,
  });

  final String label;
  final String value;
  final String icon;
}

class AdminUser {
  const AdminUser({
    required this.id,
    required this.username,
    this.displayName,
    this.email,
    this.role,
    this.status,
    this.createdAt,
    this.isBanned = false,
  });

  final int id;
  final String username;
  final String? displayName;
  final String? email;
  final String? role;
  final String? status;
  final DateTime? createdAt;
  final bool isBanned;

  String get visibleName =>
      displayName?.isNotEmpty == true ? displayName! : username;

  factory AdminUser.fromJson(Map<String, dynamic> json) {
    return AdminUser(
      id: _int(json['id']),
      username: _string(json['username'], 'kullanici'),
      displayName:
          json['displayName'] as String? ?? json['display_name'] as String?,
      email: json['email'] as String?,
      role: json['role'] as String?,
      status: json['status'] as String?,
      createdAt: _date(json['createdAt'] ?? json['created_at']),
      isBanned: json['isBanned'] == true || json['is_banned'] == true,
    );
  }
}

class AdminCommand {
  const AdminCommand({
    required this.name,
    required this.description,
    required this.usage,
  });

  final String name;
  final String description;
  final String usage;

  factory AdminCommand.fromJson(Map<String, dynamic> json) {
    return AdminCommand(
      name: _string(json['name'], '/komut'),
      description: _string(json['description'], 'Admin işlemi'),
      usage: _string(json['usage'], json['name']?.toString() ?? ''),
    );
  }
}

class AdminRepository {
  AdminRepository(this._api);

  final ApiClient _api;

  /// Yanıtın tamamı (`message`, `data`, …).
  Future<Map<String, dynamic>> send(
    String method,
    String path, {
    Object? data,
    Map<String, dynamic>? query,
  }) async {
    final response = await _api.dio.request<dynamic>(
      path,
      data: data,
      queryParameters: query,
      options: Options(method: method),
    );
    return Map<String, dynamic>.from(response.data as Map);
  }

  Future<Map<String, dynamic>> fetchMap(String path) async =>
      Map<String, dynamic>.from((await send('GET', path))['data'] as Map);

  Future<Map<String, dynamic>> fetchPage(
    String path, {
    required int page,
    String search = '',
  }) => send(
    'GET',
    path,
    query: {'page': page, if (search.isNotEmpty) 'search': search},
  );

  /// Değişikliği gönderir, sunucunun açıklamasını döndürür.
  Future<String> change(String method, String path, {Object? data}) async =>
      (await send(method, path, data: data))['message']?.toString() ??
      'Kaydedildi';

  Future<FormData> imageForm(String field, String path, String name) async =>
      FormData.fromMap({field: await uploadPart(path, name)});

  Future<Map<String, dynamic>> fetchDashboard() async {
    final response = await _api.dio.get('/admin/dashboard');
    return _payload(response.data);
  }

  Future<List<AdminMetric>> fetchDashboardMetrics() async {
    final data = await fetchDashboard();
    final metrics = <AdminMetric>[];
    void add(String key, String label, String icon) {
      final value = data[key];
      if (value != null)
        metrics.add(AdminMetric(label: label, value: '$value', icon: icon));
    }

    add('totalUsers', 'Toplam kullanıcı', 'people');
    add('onlineUsers', 'Çevrimiçi', 'online');
    add('totalMessages', 'Mesaj', 'chat');
    add('totalGroups', 'Grup', 'group');
    add('reportsOpen', 'Açık rapor', 'report');
    add('premiumUsers', 'Premium', 'star');
    if (metrics.isEmpty) {
      data.forEach((key, value) {
        if (value is num || value is String) {
          metrics.add(AdminMetric(label: key, value: '$value', icon: 'chart'));
        }
      });
    }
    return metrics;
  }

  Future<List<AdminUser>> fetchUsers({String? query}) async {
    final response = await _api.dio.get(
      '/admin/users',
      queryParameters: {if (query != null && query.isNotEmpty) 'q': query},
    );
    return _list(response.data).map(AdminUser.fromJson).toList();
  }

  Future<List<AdminCommand>> fetchCommands() async {
    final response = await _api.dio.get('/admin/commands');
    final commands = _list(response.data).map(AdminCommand.fromJson).toList();
    if (commands.isNotEmpty) return commands;
    return const [
      AdminCommand(
        name: '/clear',
        description: 'Seçili sohbette mesaj temizler',
        usage: '/clear 10',
      ),
      AdminCommand(
        name: '/premium',
        description: 'Premium verir veya geri alır',
        usage: '/premium ver pro @kullanici',
      ),
      AdminCommand(
        name: '/badge',
        description: 'Rozet ve doğrulama yönetir',
        usage: '/badge ver "Kurucu" @kullanici #AD91FF',
      ),
      AdminCommand(
        name: '/ban',
        description: 'Kullanıcıyı banlar',
        usage: '/ban 7 @kullanici sebep',
      ),
    ];
  }

  Future<List<Map<String, dynamic>>> fetchReports() async {
    final response = await _api.dio.get('/admin/reports');
    return _list(response.data);
  }

  Future<List<Map<String, dynamic>>> fetchAuditLogs() async {
    final response = await _api.dio.get('/admin/audit-logs');
    return _list(response.data);
  }

  Future<List<Map<String, dynamic>>> fetchFeatureFlags() async {
    final response = await _api.dio.get('/admin/feature-flags');
    return _list(response.data);
  }

  Future<List<Map<String, dynamic>>> fetchSystemSettings() async {
    final response = await _api.dio.get('/admin/system-settings');
    return _list(response.data);
  }

  Future<void> reauth({required String password, String? code}) async {
    await _api.dio.post(
      '/auth/reauth',
      data: {
        'password': password,
        if (code != null && code.isNotEmpty) 'code': code,
      },
    );
  }

  Future<void> setUserRole(int userId, String role) async {
    await _api.dio.post(
      '/admin/users/role',
      data: {'userId': userId, 'role': role},
    );
  }

  Future<void> banUser(int userId, {String? reason, DateTime? until}) async {
    await _api.dio.post(
      '/admin/users/ban',
      data: {
        'userId': userId,
        if (reason != null && reason.isNotEmpty) 'reason': reason,
        if (until != null) 'until': until.toIso8601String(),
      },
    );
  }

  Future<void> unbanUser(int userId) async {
    await _api.dio.post('/admin/users/unban', data: {'userId': userId});
  }

  Future<void> sendNotification({
    required String title,
    required String message,
  }) async {
    await _api.dio.post(
      '/admin/notifications',
      data: {'title': title, 'body': message, 'broadcast': true},
    );
  }

  Future<void> setFeatureFlag({
    required String key,
    required bool enabled,
  }) async {
    await _api.dio.post(
      '/admin/feature-flags',
      data: {'key': key, 'enabled': enabled},
    );
  }
}

List<Map<String, dynamic>> _list(dynamic responseData) {
  if (responseData is Map<String, dynamic>) {
    final data = responseData['data'];
    if (data is List<dynamic>) {
      return data.whereType<Map<String, dynamic>>().toList();
    }
    if (data is Map<String, dynamic>) {
      for (final key in [
        'items',
        'rows',
        'users',
        'reports',
        'logs',
        'commands',
      ]) {
        final nested = data[key];
        if (nested is List<dynamic>) {
          return nested.whereType<Map<String, dynamic>>().toList();
        }
      }
    }
  }
  return const [];
}

Map<String, dynamic> _payload(dynamic responseData) {
  if (responseData is Map<String, dynamic>) {
    final data = responseData['data'];
    if (data is Map<String, dynamic>) return data;
    return responseData;
  }
  return const {};
}

int _int(dynamic value) {
  if (value is int) return value;
  if (value is num) return value.toInt();
  if (value is String) return int.tryParse(value) ?? 0;
  return 0;
}

String _string(dynamic value, String fallback) {
  if (value is String && value.isNotEmpty) return value;
  return fallback;
}

DateTime? _date(dynamic value) {
  if (value is String) return DateTime.tryParse(value);
  return null;
}
