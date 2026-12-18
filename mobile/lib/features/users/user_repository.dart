import 'package:dio/dio.dart';

import '../../core/api_client.dart';
import '../../core/uploads.dart';

/// Profil rozeti. `iconUrl` yüklenmiş bir görsel ya da `builtin:beta` olabilir.
class ProfileBadge {
  const ProfileBadge({
    required this.name,
    this.description = '',
    this.iconUrl,
    this.color,
    this.rarityLabel = '',
    this.rarityColor,
    this.grantedAt,
  });

  final String name;
  final String description;
  final String? iconUrl;
  final String? color;

  /// Nadirlik adı ve rengi; eski sunucular göndermez.
  final String rarityLabel;
  final String? rarityColor;
  final DateTime? grantedAt;

  String get tooltip => [
    name,
    rarityLabel,
    description,
  ].where((part) => part.isNotEmpty).join(' — ');

  factory ProfileBadge.fromJson(Map<String, dynamic> json) => ProfileBadge(
    name: json['name']?.toString() ?? '',
    description: json['description']?.toString() ?? '',
    iconUrl: json['iconUrl']?.toString(),
    color: json['color']?.toString(),
    rarityLabel: json['rarityLabel']?.toString() ?? '',
    rarityColor: json['rarityColor']?.toString(),
    grantedAt: _date(json['grantedAt']),
  );
}

class ProfileLink {
  const ProfileLink({
    this.id,
    this.platform = '',
    this.label = '',
    required this.url,
  });

  final String? id;
  final String platform;
  final String label;
  final String url;

  String get host =>
      (Uri.tryParse(url)?.host ?? '').replaceFirst(RegExp(r'^www\.'), '');

  factory ProfileLink.fromJson(Map<String, dynamic> json) => ProfileLink(
    id: json['id']?.toString(),
    platform: (json['platform'] ?? json['key'])?.toString() ?? '',
    label: json['label']?.toString() ?? '',
    url: json['url']?.toString() ?? '',
  );

  Map<String, dynamic> toJson() => {
    if (id != null) 'id': id,
    if (platform.isNotEmpty) 'platform': platform,
    if (label.isNotEmpty) 'label': label,
    'url': url,
  };
}

class ProfileServer {
  const ProfileServer({required this.id, required this.name, this.iconUrl});

  final int id;
  final String name;
  final String? iconUrl;
}

class UserProfileDetails {
  const UserProfileDetails({
    required this.id,
    required this.username,
    this.email,
    this.displayName,
    this.bio,
    this.avatarUrl,
    this.bannerUrl,
    this.status,
    this.customStatus,
    this.profileDesign,
    this.badgeLabel,
    this.badgeColor,
    this.badgeIconUrl,
    this.isVerified = false,
    this.isBot = false,
    this.joinDate,
    this.badges = const [],
    this.links = const [],
    this.messagesSent = 0,
    this.groupsCreated = 0,
    this.voiceMinutes = 0,
    this.appMinutes = 0,
    this.mutualFriendCount = 0,
    this.mutualFriends = const [],
    this.mutualServerCount = 0,
    this.mutualServers = const [],
    this.isSelf = false,
    this.isFriend = false,
    this.isBlocked = false,
  });

  final int id;
  final String username;
  final String? email;
  final String? displayName;
  final String? bio;
  final String? avatarUrl;
  final String? bannerUrl;
  final String? status;
  final String? customStatus;
  final String? profileDesign;
  final String? badgeLabel;
  final String? badgeColor;
  final String? badgeIconUrl;
  final bool isVerified;

  /// Resmî sunucu botu: mesaj, arama ve arkadaşlık kapalıdır.
  final bool isBot;
  final DateTime? joinDate;
  final List<ProfileBadge> badges;
  final List<ProfileLink> links;
  final int messagesSent;
  final int groupsCreated;
  final int voiceMinutes;
  final int appMinutes;
  final int mutualFriendCount;
  final List<UserProfileDetails> mutualFriends;
  final int mutualServerCount;
  final List<ProfileServer> mutualServers;
  final bool isSelf;
  final bool isFriend;
  final bool isBlocked;

  String get visibleName =>
      displayName?.isNotEmpty == true ? displayName! : username;

  /// Hesabın kendi rozet görseli (ör. sahip rozeti) ve ardından diğerleri.
  List<ProfileBadge> get allBadges => [
    if (badgeIconUrl?.isNotEmpty == true)
      ProfileBadge(
        name: badgeLabel?.isNotEmpty == true ? badgeLabel! : 'Rozet',
        iconUrl: badgeIconUrl,
      ),
    ...badges,
  ];

  factory UserProfileDetails.fromJson(Map<String, dynamic> json) {
    final stats = _asMap(json['stats']);
    final friends = _asMap(json['mutualFriends']);
    final servers = _asMap(json['mutualServers']);
    final legacyLinks = _asMap(json['profileLinks'] ?? json['profile_links']);
    final links = _maps(
      json['links'] ?? legacyLinks['entries'],
    ).map(ProfileLink.fromJson).where((link) => link.url.isNotEmpty).toList();
    return UserProfileDetails(
      id: _int(json['id']),
      username: _string(json['username'], 'kullanici'),
      email: json['email'] as String?,
      displayName:
          json['displayName'] as String? ?? json['display_name'] as String?,
      bio: json['bio'] as String?,
      avatarUrl: json['avatarUrl'] as String? ?? json['avatar_url'] as String?,
      bannerUrl:
          json['profileBannerUrl'] as String? ??
          json['profile_banner_url'] as String?,
      status: json['status'] as String?,
      customStatus:
          json['customStatus'] as String? ?? json['custom_status'] as String?,
      profileDesign:
          json['profileDesign'] as String? ?? json['profile_design'] as String?,
      badgeLabel:
          json['badgeLabel'] as String? ?? json['badge_label'] as String?,
      badgeColor:
          json['badgeColor'] as String? ?? json['badge_color'] as String?,
      badgeIconUrl:
          json['badgeIconUrl'] as String? ?? json['badge_icon_url'] as String?,
      isBot: json['isBot'] == true,
      // Bot kendi onay rozetini taşır.
      isVerified:
          json['isBot'] != true &&
          (json['isVerified'] == true || json['is_verified'] == true),
      joinDate: _date(json['joinDate']),
      badges: _maps(json['badges'])
          .map(ProfileBadge.fromJson)
          .where((badge) => badge.name.isNotEmpty)
          .toList(),
      links: links.isNotEmpty
          ? links
          : [
              for (final (key, label) in const [
                ('website', 'Website'),
                ('github', 'GitHub'),
                ('social', 'Bağlantı'),
              ])
                if ((legacyLinks[key]?.toString() ?? '').isNotEmpty)
                  ProfileLink(
                    platform: key,
                    label: label,
                    url: legacyLinks[key].toString(),
                  ),
            ],
      messagesSent: _int(stats['messagesSent']),
      groupsCreated: _int(stats['groupsCreated']),
      voiceMinutes: _int(stats['voiceMinutes']),
      appMinutes: _int(stats['appMinutes']),
      mutualFriendCount: _int(friends['count']),
      mutualFriends: _maps(
        friends['users'],
      ).map(UserProfileDetails.fromJson).toList(),
      mutualServerCount: _int(servers['count']),
      mutualServers: [
        for (final server in _maps(servers['servers']))
          ProfileServer(
            id: _int(server['id']),
            name: _string(server['name'], 'Sunucu'),
            iconUrl: server['iconUrl'] as String?,
          ),
      ],
      isSelf: json['isSelf'] == true,
      isFriend: json['isFriend'] == true,
      isBlocked: json['isBlocked'] == true,
    );
  }
}

Map<String, dynamic> _asMap(dynamic value) =>
    value is Map ? Map<String, dynamic>.from(value) : const {};

List<Map<String, dynamic>> _maps(dynamic value) => value is List
    ? value
          .whereType<Map>()
          .map((item) => Map<String, dynamic>.from(item))
          .toList()
    : const [];

class SessionInfo {
  const SessionInfo({
    required this.id,
    this.deviceName,
    this.appName,
    this.ipAddress,
    this.location,
    this.createdAt,
    this.lastSeenAt,
    this.expiresAt,
    this.isCurrent = false,
    this.isTrusted = false,
    this.isActive = true,
    this.pendingApproval = false,
  });

  final int id;
  final String? deviceName;
  final String? appName;
  final String? ipAddress;
  final String? location;
  final DateTime? createdAt;
  final DateTime? lastSeenAt;
  final DateTime? expiresAt;
  final bool isCurrent;
  final bool isTrusted;
  final bool isActive;
  final bool pendingApproval;

  factory SessionInfo.fromJson(Map<String, dynamic> json) {
    return SessionInfo(
      id: _int(json['id']),
      deviceName:
          json['deviceName'] as String? ?? json['device_name'] as String?,
      appName: json['appName'] as String? ?? json['app_name'] as String?,
      ipAddress: json['ipAddress'] as String? ?? json['ip_address'] as String?,
      location: json['location'] as String?,
      createdAt: _date(json['createdAt'] ?? json['created_at']),
      lastSeenAt: _date(json['lastSeenAt'] ?? json['last_seen_at']),
      expiresAt: _date(json['expiresAt'] ?? json['expires_at']),
      isCurrent: json['isCurrent'] == true || json['is_current'] == true,
      isTrusted: json['isTrusted'] == true || json['is_trusted'] == true,
      isActive: json['isActive'] != false && json['is_active'] != false,
      pendingApproval:
          json['pendingApproval'] == true || json['pending_approval'] == true,
    );
  }
}

class ContactInfo {
  const ContactInfo({
    required this.id,
    required this.userId,
    required this.username,
    this.displayName,
    this.avatarUrl,
    this.note,
    this.nickname,
    this.status,
    this.isFavorite = false,
    this.tags = const [],
  });

  final int id;
  final int userId;
  final String username;
  final String? displayName;
  final String? avatarUrl;
  final String? note;
  final String? nickname;
  final String? status;
  final bool isFavorite;
  final List<ContactTag> tags;

  String get visibleName {
    if (nickname?.isNotEmpty == true) return nickname!;
    if (displayName?.isNotEmpty == true) return displayName!;
    return username;
  }

  factory ContactInfo.fromJson(Map<String, dynamic> json) {
    final user = json['user'] as Map<String, dynamic>? ?? json;
    return ContactInfo(
      id: _int(json['id']),
      userId: _int(json['userId'] ?? json['user_id'] ?? user['id']),
      username: _string(user['username'], 'kullanici'),
      displayName:
          user['displayName'] as String? ?? user['display_name'] as String?,
      avatarUrl: user['avatarUrl'] as String? ?? user['avatar_url'] as String?,
      note: json['note'] as String?,
      nickname: json['nickname'] as String?,
      status: user['status'] as String?,
      isFavorite: json['isFavorite'] == true || json['is_favorite'] == true,
      tags: ((json['tags'] as List<dynamic>?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(ContactTag.fromJson)
          .toList(),
    );
  }
}

class ContactTag {
  const ContactTag({
    required this.id,
    required this.name,
    this.color = '#5B8DEF',
  });

  final int id;
  final String name;
  final String color;

  factory ContactTag.fromJson(Map<String, dynamic> json) {
    return ContactTag(
      id: _int(json['id']),
      name: _string(json['name'], 'Etiket'),
      color: _string(json['color'], '#5B8DEF'),
    );
  }
}

class FriendRequestInfo {
  const FriendRequestInfo({
    required this.id,
    required this.userId,
    required this.username,
    this.displayName,
    this.avatarUrl,
    this.message,
    this.createdAt,
  });

  final int id;
  final int userId;
  final String username;
  final String? displayName;
  final String? avatarUrl;
  final String? message;
  final DateTime? createdAt;

  String get visibleName =>
      displayName?.isNotEmpty == true ? displayName! : username;

  factory FriendRequestInfo.fromJson(Map<String, dynamic> json) {
    final user =
        json['fromUser'] as Map<String, dynamic>? ??
        json['sender'] as Map<String, dynamic>? ??
        json['user'] as Map<String, dynamic>? ??
        json;
    return FriendRequestInfo(
      id: _int(json['id']),
      userId: _int(user['id'] ?? json['userId']),
      username: _string(user['username'], 'kullanici'),
      displayName:
          user['displayName'] as String? ?? user['display_name'] as String?,
      avatarUrl: user['avatarUrl'] as String? ?? user['avatar_url'] as String?,
      message: json['message'] as String?,
      createdAt: _date(json['createdAt'] ?? json['created_at']),
    );
  }
}

class IpRuleInfo {
  const IpRuleInfo({
    required this.id,
    required this.type,
    required this.ip,
    this.createdAt,
  });

  final int id;
  final String type;
  final String ip;
  final DateTime? createdAt;

  factory IpRuleInfo.fromJson(Map<String, dynamic> json) {
    return IpRuleInfo(
      id: _int(json['id']),
      type: _string(json['type'], 'allow'),
      ip: _string(json['ip'], '-'),
      createdAt: _date(json['createdAt'] ?? json['created_at']),
    );
  }
}

class TwoFactorStatus {
  const TwoFactorStatus({this.enabled = false, this.backupCodeCount = 0});

  final bool enabled;
  final int backupCodeCount;

  factory TwoFactorStatus.fromJson(Map<String, dynamic> json) {
    final data = _payload(json);
    return TwoFactorStatus(
      enabled: data['enabled'] == true,
      backupCodeCount: _int(
        data['backupCodeCount'] ?? data['backup_code_count'],
      ),
    );
  }
}

class TwoFactorSetup {
  const TwoFactorSetup({this.secret, this.qrCode});

  final String? secret;
  final String? qrCode;

  factory TwoFactorSetup.fromJson(Map<String, dynamic> json) {
    final data = _payload(json);
    return TwoFactorSetup(
      secret: data['secret'] as String?,
      qrCode: data['qrCode'] as String? ?? data['qr_code'] as String?,
    );
  }
}

class UserRepository {
  UserRepository(this._api);

  final ApiClient _api;

  Future<UserProfileDetails> fetchMe() async {
    final response = await _api.dio.get('/users/me');
    return UserProfileDetails.fromJson(_payload(response.data));
  }

  Future<UserProfileDetails> fetchUser(int id) async {
    final response = await _api.dio.get('/users/$id');
    return UserProfileDetails.fromJson(_payload(response.data));
  }

  Future<UserProfileDetails> updateProfile({
    String? displayName,
    String? email,
    String? bio,
    String? customStatus,
    String? profileDesign,
    List<ProfileLink>? links,
  }) async {
    final response = await _api.dio.put(
      '/users/me',
      data: {
        if (displayName != null) 'displayName': displayName,
        if (email != null) 'email': email,
        if (bio != null) 'bio': bio,
        if (customStatus != null) 'customStatus': customStatus,
        if (profileDesign != null) 'profileDesign': profileDesign,
        if (links != null)
          'profileLinks': {'entries': links.map((e) => e.toJson()).toList()},
      },
    );
    return UserProfileDetails.fromJson(_payload(response.data));
  }

  Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async {
    await _api.dio.put(
      '/users/me/password',
      data: {'currentPassword': currentPassword, 'newPassword': newPassword},
    );
  }

  Future<Map<String, dynamic>> fetchSettings() async {
    final response = await _api.dio.get('/users/me/settings');
    return _payload(response.data);
  }

  Future<void> updateSettings(Map<String, dynamic> settings) async {
    await _api.dio.put('/users/me/settings', data: settings);
  }

  Future<List<SessionInfo>> fetchSessions() async {
    final response = await _api.dio.get(
      '/users/me/sessions',
      queryParameters: {'includeInactive': true, 'limit': 50},
    );
    return _list(response.data).map(SessionInfo.fromJson).toList();
  }

  Future<void> updateSession(
    int id, {
    String? deviceName,
    bool? isTrusted,
  }) async {
    await _api.dio.patch(
      '/users/me/sessions/$id',
      data: {
        if (deviceName != null) 'deviceName': deviceName,
        if (isTrusted != null) 'isTrusted': isTrusted,
      },
    );
  }

  Future<void> revokeSession(int id) async {
    await _api.dio.delete('/users/me/sessions/$id');
  }

  Future<void> revokeOtherSessions() async {
    await _api.dio.post('/users/me/sessions/revoke-others');
  }

  Future<void> approveSession(int id) async {
    await _api.dio.post('/users/me/sessions/$id/approve');
  }

  Future<void> denySession(int id) async {
    await _api.dio.delete('/users/me/sessions/$id/deny');
  }

  Future<List<ContactInfo>> fetchContacts() async {
    final response = await _api.dio.get('/users/me/contacts');
    return _list(response.data).map(ContactInfo.fromJson).toList();
  }

  Future<List<ContactTag>> fetchContactTags() async {
    final response = await _api.dio.get('/users/me/contacts/tags');
    return _list(response.data).map(ContactTag.fromJson).toList();
  }

  Future<ContactTag> createContactTag(String name, String color) async {
    final response = await _api.dio.post(
      '/users/me/contacts/tags',
      data: {'name': name, 'color': color},
    );
    return ContactTag.fromJson(_payload(response.data));
  }

  Future<void> updateContact(
    int id, {
    String? nickname,
    String? note,
    bool? isFavorite,
    List<int>? tagIds,
  }) async {
    await _api.dio.patch(
      '/users/me/contacts/$id',
      data: {
        if (nickname != null) 'nickname': nickname,
        if (note != null) 'note': note,
        if (isFavorite != null) 'isFavorite': isFavorite,
        if (tagIds != null) 'tagIds': tagIds,
      },
    );
  }

  Future<void> removeContact(int id) async {
    await _api.dio.delete('/users/me/contacts/$id');
  }

  Future<List<FriendRequestInfo>> fetchFriendRequests() async {
    final response = await _api.dio.get('/users/me/friend-requests');
    return _list(response.data).map(FriendRequestInfo.fromJson).toList();
  }

  Future<void> sendFriendRequest({required int userId, String? message}) async {
    await _api.dio.post(
      '/users/me/friend-requests',
      data: {
        'userId': userId,
        if (message != null && message.isNotEmpty) 'message': message,
      },
    );
  }

  Future<void> acceptFriendRequest(int id) async {
    await _api.dio.post('/users/me/friend-requests/$id/accept');
  }

  Future<void> rejectFriendRequest(int id) async {
    await _api.dio.post('/users/me/friend-requests/$id/reject');
  }

  Future<List<UserProfileDetails>> fetchBlockedUsers() async {
    final response = await _api.dio.get('/users/me/blocked');
    return _list(response.data).map(UserProfileDetails.fromJson).toList();
  }

  Future<void> blockUser(int id) async {
    await _api.dio.post('/users/$id/block');
  }

  Future<void> unblockUser(int id) async {
    await _api.dio.delete('/users/$id/block');
  }

  Future<void> reportUser({
    required int id,
    required String reason,
    String? details,
  }) async {
    await _api.dio.post(
      '/users/$id/report',
      data: {
        'reason': reason,
        if (details != null && details.isNotEmpty) 'details': details,
      },
    );
  }

  Future<TwoFactorStatus> fetchTwoFactorStatus() async {
    final response = await _api.dio.get('/users/me/2fa/status');
    return TwoFactorStatus.fromJson(response.data as Map<String, dynamic>);
  }

  Future<TwoFactorSetup> setupTwoFactor() async {
    final response = await _api.dio.post('/users/me/2fa/setup');
    return TwoFactorSetup.fromJson(response.data as Map<String, dynamic>);
  }

  Future<List<String>> enableTwoFactor(String code) async {
    final response = await _api.dio.post(
      '/users/me/2fa/enable',
      data: {'code': code},
    );
    final data = _payload(response.data);
    return ((data['backupCodes'] as List<dynamic>?) ??
            (data['backup_codes'] as List<dynamic>?) ??
            const [])
        .map((value) => value.toString())
        .toList();
  }

  Future<void> disableTwoFactor({
    required String password,
    required String code,
  }) async {
    await _api.dio.post(
      '/users/me/2fa/disable',
      data: {'password': password, 'code': code},
    );
  }

  Future<List<String>> regenerateBackupCodes({
    required String password,
    required String code,
  }) async {
    final response = await _api.dio.post(
      '/users/me/2fa/backup-codes',
      data: {'password': password, 'code': code},
    );
    final data = _payload(response.data);
    return ((data['backupCodes'] as List<dynamic>?) ??
            (data['backup_codes'] as List<dynamic>?) ??
            const [])
        .map((value) => value.toString())
        .toList();
  }

  Future<List<IpRuleInfo>> fetchIpRules() async {
    final response = await _api.dio.get('/users/me/ip-rules');
    return _list(response.data).map(IpRuleInfo.fromJson).toList();
  }

  Future<void> addIpRule({required String type, required String ip}) async {
    await _api.dio.post('/users/me/ip-rules', data: {'type': type, 'ip': ip});
  }

  Future<void> deleteIpRule(int id) async {
    await _api.dio.delete('/users/me/ip-rules/$id');
  }

  Future<void> deactivateAccount(String password) async {
    await _api.dio.post('/users/me/deactivate', data: {'password': password});
  }

  Future<void> deleteAccount(String password) async {
    await _api.dio.post('/users/me/delete', data: {'password': password});
  }

  Future<void> removeFriend(int userId) async {
    await _api.dio.delete('/users/$userId/friend');
  }

  Future<String?> uploadAvatar(String path, String name) async {
    final response = await _api.dio.post(
      '/users/me/avatar',
      data: FormData.fromMap({'avatar': await uploadPart(path, name)}),
    );
    return _payload(response.data)['avatarUrl'] as String?;
  }

  Future<void> uploadBanner(String path, String name) async {
    await _api.dio.post(
      '/users/me/banner',
      data: FormData.fromMap({'banner': await uploadPart(path, name)}),
    );
  }
}

List<Map<String, dynamic>> _list(dynamic responseData) {
  return _listRaw(responseData).whereType<Map<String, dynamic>>().toList();
}

List<dynamic> _listRaw(dynamic responseData) {
  if (responseData is Map<String, dynamic>) {
    final data = responseData['data'];
    if (data is List<dynamic>) return data;
    if (data is Map<String, dynamic>) {
      for (final key in ['items', 'rows', 'results', 'sessions']) {
        final nested = data[key];
        if (nested is List<dynamic>) return nested;
      }
    }
  }
  if (responseData is List<dynamic>) return responseData;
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

String apiErrorMessage(
  Object error, [
  String fallback = 'İşlem tamamlanamadı',
]) {
  if (error is DioException) {
    final data = error.response?.data;
    if (data is Map && data['message'] is String) {
      return data['message'] as String;
    }
    if (error.response == null) {
      return 'Sunucuya ulaşılamadı. Bağlantını kontrol et.';
    }
  }
  return fallback;
}
