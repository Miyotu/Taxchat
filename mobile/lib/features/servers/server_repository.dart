import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';

import '../../core/api_client.dart';
import '../../core/uploads.dart';
import 'server_models.dart';

class ServerInvite {
  const ServerInvite(this.code, this.expiresAt);

  final String code;
  final DateTime? expiresAt;
}

class LinkPreviewData {
  const LinkPreviewData({
    required this.title,
    this.siteName = '',
    this.description = '',
    this.image,
  });

  final String title;
  final String siteName;
  final String description;
  final Uint8List? image;

  static final _dataImage = RegExp(
    r'^data:image/(?:png|jpeg|gif|webp);base64,',
  );

  /// Görsel yalnızca sunucunun gömdüğü veri olarak kabul edilir; böylece
  /// üyelerin IP adresi bağlantıdaki siteye gitmez.
  static LinkPreviewData? fromJson(dynamic json) {
    if (json is! Map) return null;
    final image = json['image']?.toString() ?? '';
    final prefix = _dataImage.firstMatch(image);
    Uint8List? bytes;
    if (prefix != null) {
      try {
        bytes = base64Decode(image.substring(prefix.end));
      } on FormatException {
        bytes = null;
      }
    }
    return LinkPreviewData(
      title: json['title']?.toString() ?? '',
      siteName: json['siteName']?.toString() ?? '',
      description: json['description']?.toString() ?? '',
      image: bytes,
    );
  }
}

/// Yavaş modda sunucunun istediği bekleme (saniye); başka hatada null.
int? retryAfterOf(Object error) {
  if (error is! DioException || error.response?.statusCode != 429) return null;
  final data = error.response?.data;
  return data is Map ? (data['retryAfter'] as num?)?.toInt() : null;
}

/// Topluluk sunucuları REST API'si (server/src/routes/servers.js).
class ServerRepository {
  ServerRepository(this._api);

  final ApiClient _api;

  static Map<String, dynamic> _data(Response<dynamic> response) =>
      Map<String, dynamic>.from((response.data as Map)['data'] as Map);

  static List<Map<String, dynamic>> _list(Response<dynamic> response) => [
    for (final item in ((response.data as Map)['data'] as List? ?? const []))
      Map<String, dynamic>.from(item as Map),
  ];

  Future<List<ServerSummary>> list() async => _list(
    await _api.dio.get('/servers'),
  ).map(ServerSummary.fromJson).toList();

  Future<CommunityServer> fetch(int id) async =>
      CommunityServer.fromJson(_data(await _api.dio.get('/servers/$id')));

  Future<CommunityServer> create(
    String name, {
    String? iconPath,
    String? iconName,
  }) async {
    final response = await _api.dio.post(
      '/servers',
      data: iconPath == null
          ? {'name': name}
          : FormData.fromMap({
              'name': name,
              'icon': await uploadPart(iconPath, iconName ?? 'icon.png'),
            }),
    );
    return CommunityServer.fromJson(_data(response));
  }

  Future<void> rename(int id, String name) =>
      _api.dio.patch('/servers/$id', data: {'name': name});

  Future<String> updateIcon(int id, String path, String name) async {
    final response = await _api.dio.post(
      '/servers/$id/icon',
      data: FormData.fromMap({'icon': await uploadPart(path, name)}),
    );
    return _data(response)['iconUrl']?.toString() ?? '';
  }

  Future<void> delete(int id) => _api.dio.delete('/servers/$id');

  Future<void> leave(int id) => _api.dio.post('/servers/$id/leave');

  // ---- Davetler ----

  Future<ServerInvite> invite(int id, {bool fresh = false}) async {
    final data = _data(
      await _api.dio.post('/servers/$id/invites', data: {'fresh': fresh}),
    );
    return ServerInvite(
      data['code'].toString(),
      DateTime.tryParse(data['expiresAt']?.toString() ?? ''),
    );
  }

  Future<ServerSummary> previewInvite(String code) async =>
      ServerSummary.fromJson(
        _data(await _api.dio.get('/servers/invites/$code')),
      );

  Future<CommunityServer> joinInvite(String code) async =>
      CommunityServer.fromJson(
        _data(await _api.dio.post('/servers/invites/$code/join')),
      );

  Future<void> addMember(int id, String username) =>
      _api.dio.post('/servers/$id/members', data: {'username': username});

  // ---- Kanallar ve kategoriler ----

  Future<ServerChannel> createChannel(
    int id, {
    required String name,
    required String type,
    int? categoryId,
  }) async => ServerChannel.fromJson(
    _data(
      await _api.dio.post(
        '/servers/$id/channels',
        data: {'name': name, 'type': type, 'categoryId': categoryId},
      ),
    ),
  );

  /// [changes]: name, categoryId, slowmodeSeconds, userLimit,
  /// permissionOverwrites; gönderilmeyen alan değişmez.
  Future<void> updateChannel(
    int id,
    int channelId,
    Map<String, dynamic> changes,
  ) => _api.dio.patch('/servers/$id/channels/$channelId', data: changes);

  Future<void> deleteChannel(int id, int channelId) =>
      _api.dio.delete('/servers/$id/channels/$channelId');

  Future<void> saveCategory(int id, String name, {int? categoryId}) =>
      categoryId == null
      ? _api.dio.post('/servers/$id/categories', data: {'name': name})
      : _api.dio.patch(
          '/servers/$id/categories/$categoryId',
          data: {'name': name},
        );

  Future<void> deleteCategory(int id, int categoryId) =>
      _api.dio.delete('/servers/$id/categories/$categoryId');

  // ---- Mesajlar ----

  Future<({List<ServerMessage> messages, int? lastReadId})> messages(
    int id,
    int channelId,
  ) async {
    final response = await _api.dio.get(
      '/servers/$id/channels/$channelId/messages',
    );
    return (
      messages: _list(response).map(ServerMessage.fromJson).toList(),
      lastReadId: ((response.data as Map)['lastReadId'] as num?)?.toInt(),
    );
  }

  Future<void> markRead(int id, int channelId) =>
      _api.dio.post('/servers/$id/channels/$channelId/read');

  Future<ServerMessage> send(
    int id,
    int channelId,
    Map<String, dynamic> payload,
  ) async => ServerMessage.fromJson(
    _data(
      await _api.dio.post(
        '/servers/$id/channels/$channelId/messages',
        data: payload,
      ),
    ),
  );

  /// `{fileUrl, fileName, fileSize, messageType}` döner; mesajla gönderilir.
  Future<Map<String, dynamic>> upload(int id, String path, String name) async =>
      _data(
        await _api.dio.post(
          '/servers/$id/upload',
          data: FormData.fromMap({'file': await uploadPart(path, name)}),
          options: Options(
            sendTimeout: const Duration(minutes: 5),
            receiveTimeout: const Duration(minutes: 2),
          ),
        ),
      );

  Future<ServerMessage> editMessage(
    int id,
    ServerMessage message,
    String content,
  ) async => ServerMessage.fromJson(
    _data(
      await _api.dio.patch(
        _messagePath(id, message),
        data: {'content': content},
      ),
    ),
  );

  Future<void> deleteMessage(int id, ServerMessage message) =>
      _api.dio.delete(_messagePath(id, message));

  Future<void> setPinned(int id, ServerMessage message, bool pinned) => _api.dio
      .post('${_messagePath(id, message)}/pin', data: {'pinned': pinned});

  Future<void> reportMessage(
    int id,
    ServerMessage message,
    String reason,
    String details,
  ) => _api.dio.post(
    '${_messagePath(id, message)}/report',
    data: {'reason': reason, 'details': details},
  );

  Future<List<ServerReaction>> toggleReaction(
    int id,
    ServerMessage message,
    String emoji,
  ) async => ServerReaction.list(
    _data(
      await _api.dio.post(
        '${_messagePath(id, message)}/reactions',
        data: {'emoji': emoji},
      ),
    )['reactions'],
  );

  // ---- Rol seçme mesajları ----

  Future<ServerMessage> createRolePicker(
    int id,
    int channelId,
    String title,
    List<RoleOption> options,
  ) async => ServerMessage.fromJson(
    _data(
      await _api.dio.post(
        '/servers/$id/channels/$channelId/role-picker',
        data: {
          'title': title,
          'options': options.map((option) => option.toJson()).toList(),
        },
      ),
    ),
  );

  Future<({bool added, String roleName})> pickRole(
    int id,
    ServerMessage message,
    int roleId,
  ) async {
    final data = _data(
      await _api.dio.post(
        '${_messagePath(id, message)}/role',
        data: {'roleId': roleId},
      ),
    );
    return (added: data['added'] == true, roleName: '${data['roleName']}');
  }

  // ---- Bağlantı önizlemesi ----

  final Map<String, Future<LinkPreviewData?>> _previews = {};

  /// Aynı bağlantı bir kez sorulur; hata kalıcı olarak saklanmaz.
  Future<LinkPreviewData?> linkPreview(String url) =>
      _previews[url] ??= _loadPreview(url);

  Future<LinkPreviewData?> _loadPreview(String url) async {
    if (_previews.length > 200) _previews.remove(_previews.keys.first);
    try {
      final response = await _api.dio.get(
        '/servers/link-preview',
        queryParameters: {'url': url},
      );
      return LinkPreviewData.fromJson((response.data as Map)['data']);
    } catch (_) {
      unawaited(Future(() => _previews.remove(url)));
      return null;
    }
  }

  static String _messagePath(int id, ServerMessage message) =>
      '/servers/$id/channels/${message.channelId}/messages/${message.id}';

  Future<List<ServerMessage>> pins(int id, int channelId) async => _list(
    await _api.dio.get('/servers/$id/channels/$channelId/pins'),
  ).map(ServerMessage.fromJson).toList();

  Future<List<ServerMessage>> search(
    int id,
    Map<String, String> params,
  ) async => _list(
    await _api.dio.get('/servers/$id/search', queryParameters: params),
  ).map(ServerMessage.fromJson).toList();

  // ---- Roller ve üyeler ----

  Future<ServerRole> createRole(int id) async => ServerRole.fromJson(
    _data(
      await _api.dio.post(
        '/servers/$id/roles',
        data: {
          'name': 'yeni rol',
          'color': '#99aab5',
          'permissions': {'createInvite': true},
        },
      ),
    ),
  );

  Future<void> updateRole(
    int id,
    int roleId, {
    required String name,
    required String color,
    required Map<String, bool> permissions,
  }) => _api.dio.patch(
    '/servers/$id/roles/$roleId',
    data: {'name': name, 'color': color, 'permissions': permissions},
  );

  Future<void> deleteRole(int id, int roleId) =>
      _api.dio.delete('/servers/$id/roles/$roleId');

  Future<void> setMemberRoles(int id, int userId, List<int> roleIds) => _api.dio
      .put('/servers/$id/members/$userId/roles', data: {'roleIds': roleIds});

  Future<void> kick(int id, int userId) =>
      _api.dio.delete('/servers/$id/members/$userId');

  Future<void> setTimeout(int id, int userId, int minutes) => _api.dio.put(
    '/servers/$id/members/$userId/timeout',
    data: {'minutes': minutes},
  );

  Future<List<ServerBan>> bans(int id) async => [
    for (final item in _list(await _api.dio.get('/servers/$id/bans')))
      if (ServerUser.fromJson(item['user']) case final user?)
        ServerBan(user, item['reason']?.toString() ?? ''),
  ];

  Future<void> ban(int id, int userId, String reason) => _api.dio.post(
    '/servers/$id/bans',
    data: {'userId': userId, 'reason': reason},
  );

  Future<void> unban(int id, int userId) =>
      _api.dio.delete('/servers/$id/bans/$userId');

  // ---- Kendi ayarlarım ----

  Future<ServerNotifications> updateNotifications(
    int id, {
    required String level,
    required bool muted,
    required Map<int, String?> channels,
  }) async => ServerNotifications.fromJson(
    _data(
      await _api.dio.put(
        '/servers/$id/notifications',
        data: {
          'level': level,
          'muted': muted,
          'channels': {
            for (final entry in channels.entries) '${entry.key}': entry.value,
          },
        },
      ),
    ),
  );

  Future<void> updateProfile(
    int id, {
    required String nickname,
    String? avatarPath,
    String? avatarName,
    bool removeAvatar = false,
  }) async {
    await _api.dio.patch(
      '/servers/$id/profile',
      data: FormData.fromMap({
        'nickname': nickname,
        if (avatarPath != null)
          'serverAvatar': await uploadPart(
            avatarPath,
            avatarName ?? 'avatar.png',
          )
        else if (removeAvatar)
          'removeAvatar': 'true',
      }),
    );
  }

  // ---- Bot ----

  Future<ServerBot> bot(int id) async =>
      ServerBot.fromJson(_data(await _api.dio.get('/servers/$id/bot')));

  Future<ServerBot> updateBot(
    int id, {
    bool? enabled,
    Map<String, dynamic>? settings,
  }) async => ServerBot.fromJson(
    _data(
      await _api.dio.put(
        '/servers/$id/bot',
        data: {'enabled': ?enabled, 'settings': ?settings},
      ),
    ),
  );

  /// Yalnızca sunucu sahibinin premium aboneliği varken kabul edilir.
  Future<ServerBot> updateBotProfile(
    int id, {
    String? name,
    String? avatarPath,
    String? avatarName,
    bool removeAvatar = false,
  }) async => ServerBot.fromJson(
    _data(
      await _api.dio.patch(
        '/servers/$id/bot/profile',
        data: FormData.fromMap({
          'name': ?name,
          if (avatarPath != null)
            'serverAvatar': await uploadPart(
              avatarPath,
              avatarName ?? 'bot.png',
            )
          else if (removeAvatar)
            'removeAvatar': 'true',
        }),
      ),
    ),
  );

  // ---- Emojiler ve denetim kaydı ----

  Future<void> createEmoji(
    int id,
    String name,
    String path,
    String file,
  ) async {
    await _api.dio.post(
      '/servers/$id/emojis',
      data: FormData.fromMap({
        'name': name,
        'emoji': await uploadPart(path, file),
      }),
    );
  }

  Future<void> deleteEmoji(int id, int emojiId) =>
      _api.dio.delete('/servers/$id/emojis/$emojiId');

  Future<List<AuditEntry>> auditLog(int id) async => _list(
    await _api.dio.get('/servers/$id/audit-log'),
  ).map(AuditEntry.fromJson).toList();
}
