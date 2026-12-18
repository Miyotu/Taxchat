import 'package:dio/dio.dart';

import '../../core/api_client.dart';
import '../../core/uploads.dart';
import 'chat_models.dart';

class AdminCommandResult {
  AdminCommandResult({required this.success, required this.message});

  final bool success;
  final String message;
}

class ReauthRequiredException implements Exception {
  ReauthRequiredException(this.message);
  final String message;
}

class ChatRepositoryException implements Exception {
  ChatRepositoryException(this.message, {this.statusCode});
  final String message;
  final int? statusCode;

  @override
  String toString() => message;
}

class ChatRepository {
  ChatRepository(this._api);

  final ApiClient _api;

  Future<List<Conversation>> fetchConversations() async {
    try {
      final response = await _api.dio.get('/chats');
      return _dataList(response)
          .whereType<Map>()
          .map((e) => Conversation.fromJson(Map<String, dynamic>.from(e)))
          .toList();
    } on DioException catch (error) {
      throw ChatRepositoryException(
        _formatDioError(error),
        statusCode: error.response?.statusCode,
      );
    } catch (error) {
      throw ChatRepositoryException('Sohbet verisi okunamadı: $error');
    }
  }

  Future<List<ChatMessage>> fetchMessages(
    int conversationId, {
    int limit = 50,
    int? before,
  }) async {
    try {
      final response = await _api.dio.get(
        '/chats/$conversationId/messages',
        queryParameters: {'limit': limit, if (before != null) 'before': before},
      );
      return _dataList(response)
          .whereType<Map>()
          .map((e) => ChatMessage.fromJson(Map<String, dynamic>.from(e)))
          .toList();
    } on DioException catch (error) {
      throw ChatRepositoryException(
        _formatDioError(error),
        statusCode: error.response?.statusCode,
      );
    } catch (error) {
      throw ChatRepositoryException('Mesaj verisi okunamadı: $error');
    }
  }

  Future<void> markAsRead(int conversationId, Iterable<int> messageIds) async {
    final ids = messageIds.where((id) => id > 0).toSet().toList();
    if (ids.isEmpty) return;

    await _api.dio.post(
      '/chats/$conversationId/read',
      data: {'messageIds': ids},
    );
  }

  Future<ChatMessage?> sendMessage(int conversationId, String content) async {
    final response = await _api.dio.post(
      '/chats/$conversationId/messages',
      data: {'content': content, 'messageType': 'text'},
    );
    return _messageFromResponse(response);
  }

  Future<ChatMessage?> sendTypedMessage(
    int conversationId, {
    String? content,
    String messageType = 'text',
    String? fileUrl,
    String? fileName,
  }) async {
    final response = await _api.dio.post(
      '/chats/$conversationId/messages',
      data: {
        if (content != null) 'content': content,
        'messageType': messageType,
        if (fileUrl != null) 'fileUrl': fileUrl,
        if (fileName != null) 'fileName': fileName,
      },
    );
    return _messageFromResponse(response);
  }

  Future<ChatMessage?> uploadMessageFile(
    int conversationId, {
    required String path,
    String? name,
  }) async {
    final form = FormData.fromMap({
      'file': await uploadPart(path, name ?? path.split('/').last),
    });
    final response = await _api.dio.post(
      '/chats/$conversationId/upload',
      data: form,
      options: Options(
        contentType: 'multipart/form-data',
        sendTimeout: const Duration(minutes: 5),
        receiveTimeout: const Duration(minutes: 2),
      ),
    );
    return _messageFromResponse(response);
  }

  Future<Map<String, dynamic>> fetchInteractionAssets() async {
    final response = await _api.dio.get('/chats/assets/catalog');
    final body = response.data as Map<String, dynamic>? ?? const {};
    return body['data'] as Map<String, dynamic>? ?? const {};
  }

  Future<void> editMessage({
    required int conversationId,
    required int messageId,
    required String content,
  }) async {
    await _api.dio.put(
      '/chats/$conversationId/messages/$messageId',
      data: {'content': content},
    );
  }

  Future<void> deleteMessage({
    required int conversationId,
    required int messageId,
  }) async {
    await _api.dio.delete('/chats/$conversationId/messages/$messageId');
  }

  Future<void> undoDeleteMessage({
    required int conversationId,
    required int messageId,
  }) async {
    await _api.dio.post('/chats/$conversationId/messages/$messageId/undo');
  }

  Future<void> pinMessage({
    required int conversationId,
    required int messageId,
    required bool pinned,
  }) async {
    final path = '/chats/$conversationId/messages/$messageId/pin';
    if (pinned) {
      await _api.dio.post(path);
    } else {
      await _api.dio.delete(path);
    }
  }

  Future<void> starMessage({
    required int conversationId,
    required int messageId,
    required bool starred,
  }) async {
    final path = '/chats/$conversationId/messages/$messageId/star';
    if (starred) {
      await _api.dio.post(path);
    } else {
      await _api.dio.delete(path);
    }
  }

  Future<void> addReaction({
    required int conversationId,
    required int messageId,
    required String emoji,
  }) async {
    await _api.dio.post(
      '/chats/$conversationId/messages/$messageId/reactions',
      data: {'emoji': emoji},
    );
  }

  Future<void> removeReaction({
    required int conversationId,
    required int messageId,
    required String emoji,
  }) async {
    await _api.dio.delete(
      '/chats/$conversationId/messages/$messageId/reactions/$emoji',
    );
  }

  Future<List<ChatMessage>> searchMessages({
    required int conversationId,
    required String query,
  }) async {
    final response = await _api.dio.get(
      '/chats/$conversationId/messages/search',
      queryParameters: {'q': query},
    );
    final data = response.data as Map<String, dynamic>;
    final list = data['data'] as List<dynamic>? ?? [];
    return list
        .map((e) => ChatMessage.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<List<ChatMessage>> fetchPinned(int conversationId) async {
    final response = await _api.dio.get('/chats/$conversationId/pinned');
    final data = response.data as Map<String, dynamic>;
    final list = data['data'] as List<dynamic>? ?? [];
    return list
        .map((e) => ChatMessage.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<List<ChatMessage>> fetchStarred(int conversationId) async {
    final response = await _api.dio.get('/chats/$conversationId/starred');
    final data = response.data as Map<String, dynamic>;
    final list = data['data'] as List<dynamic>? ?? [];
    return list
        .map((e) => ChatMessage.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<void> muteConversation(int conversationId, {DateTime? until}) async {
    await _api.dio.post(
      '/chats/$conversationId/mute',
      data: {if (until != null) 'until': until.toIso8601String()},
    );
  }

  Future<void> unmuteConversation(int conversationId) async {
    await _api.dio.delete('/chats/$conversationId/mute');
  }

  Future<List<Map<String, dynamic>>> fetchConversationMedia(
    int conversationId,
  ) async {
    final response = await _api.dio.get('/chats/$conversationId/media');
    final data = response.data as Map<String, dynamic>;
    final list = data['data'] as List<dynamic>? ?? [];
    return list.whereType<Map<String, dynamic>>().toList();
  }

  Future<void> createPoll({
    required int conversationId,
    required String question,
    required List<String> options,
    bool allowMultiple = false,
    DateTime? expiresAt,
  }) async {
    await _api.dio.post(
      '/chats/$conversationId/polls',
      data: {
        'question': question,
        'options': options,
        'allowMultiple': allowMultiple,
        if (expiresAt != null) 'expiresAt': expiresAt.toIso8601String(),
      },
    );
  }

  Future<void> votePoll({
    required int conversationId,
    required int pollId,
    required List<int> optionIds,
  }) async {
    await _api.dio.post(
      '/chats/$conversationId/polls/$pollId/vote',
      data: {'optionIds': optionIds},
    );
  }

  Future<List<UserSearchResult>> searchUsers(String query) async {
    final response = await _api.dio.get(
      '/users/search',
      queryParameters: {'q': query},
    );
    final data = response.data as Map<String, dynamic>;
    final list = data['data'] as List<dynamic>? ?? [];
    return list
        .map((e) => UserSearchResult.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<Conversation?> createConversation(int userId) async {
    final response = await _api.dio.post('/chats', data: {'userId': userId});
    final data = response.data as Map<String, dynamic>;
    final conv = data['data'] as Map<String, dynamic>?;
    return conv == null ? null : Conversation.fromJson(conv);
  }

  Future<void> createGroup({
    required String name,
    String? description,
    List<int>? memberIds,
  }) async {
    await _api.dio.post(
      '/groups',
      data: {
        'name': name,
        if (description != null && description.isNotEmpty)
          'description': description,
        if (memberIds != null && memberIds.isNotEmpty) 'memberIds': memberIds,
      },
    );
  }

  Future<Conversation?> fetchGroup(int groupId) async {
    final response = await _api.dio.get('/groups/$groupId');
    final data = response.data as Map<String, dynamic>;
    final group = data['data'] as Map<String, dynamic>? ?? data;
    return Conversation.fromJson(group);
  }

  Future<void> updateGroup({
    required int groupId,
    String? name,
    String? description,
    bool? isShareable,
  }) async {
    await _api.dio.put(
      '/groups/$groupId',
      data: {
        if (name != null) 'name': name,
        if (description != null) 'description': description,
        if (isShareable != null) 'isShareable': isShareable,
      },
    );
  }

  Future<List<GroupMember>> fetchGroupMembers(int groupId) async {
    final response = await _api.dio.get('/groups/$groupId/members');
    final data = response.data as Map<String, dynamic>;
    final list = data['data'] as List<dynamic>? ?? [];
    return list
        .map((e) => GroupMember.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<void> addGroupMember({
    required int groupId,
    required int userId,
  }) async {
    await _api.dio.post('/groups/$groupId/members', data: {'userId': userId});
  }

  Future<void> removeGroupMember({
    required int groupId,
    required int userId,
  }) async {
    await _api.dio.delete('/groups/$groupId/members/$userId');
  }

  Future<void> updateGroupMemberRole({
    required int groupId,
    required int userId,
    required String role,
  }) async {
    await _api.dio.put(
      '/groups/$groupId/members/$userId/role',
      data: {'role': role},
    );
  }

  Future<Map<String, dynamic>> createInvite({
    required int groupId,
    int? expiresInMinutes,
    int? maxUses,
    bool singleUse = false,
  }) async {
    final response = await _api.dio.post(
      '/groups/$groupId/invites',
      data: {
        if (expiresInMinutes != null) 'expiresInMinutes': expiresInMinutes,
        if (maxUses != null) 'maxUses': maxUses,
        'singleUse': singleUse,
      },
    );
    final data = response.data as Map<String, dynamic>;
    return data['data'] as Map<String, dynamic>? ?? data;
  }

  Future<void> joinInvite(String token) async {
    await _api.dio.post('/groups/invites/$token/join');
  }

  /// Paylaşılan grup kartının güncel bilgileri.
  Future<Map<String, dynamic>> fetchGroupSharePreview(int groupId) async {
    final response = await _api.dio.get('/groups/$groupId/share-preview');
    return Map<String, dynamic>.from(response.data['data'] as Map);
  }

  Future<void> joinSharedGroup(int groupId) async {
    await _api.dio.post('/groups/$groupId/share-join');
  }

  Future<void> leaveGroup(int groupId) async {
    await _api.dio.post('/groups/$groupId/leave');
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

  Future<AdminCommandResult> executeAdminCommand({
    required String commandText,
    int? conversationId,
  }) async {
    final parts = _parseCommandArgs(commandText).map(_stripQuotes).toList();
    if (parts.isEmpty) {
      return AdminCommandResult(success: false, message: 'Komut bulunamadı');
    }

    final command = parts[0].toLowerCase();
    try {
      switch (command) {
        case '/clear':
          if (conversationId == null) {
            return AdminCommandResult(
              success: false,
              message: 'Önce bir sohbet seçin',
            );
          }
          final count = parts.length > 1 ? parts[1] : '10';
          final response = await _api.dio.post(
            '/admin/clear/$conversationId',
            data: {'count': count},
          );
          return _parseAdminResponse(response);
        case '/premium':
          return _handlePremium(parts);
        case '/badge':
          return _handleBadge(parts);
        case '/verify':
        case '/unverify':
          return _handleVerify(parts, command == '/verify');
        case '/role':
          return _handleRole(parts);
        case '/ban':
          return _handleBan(parts);
        case '/unban':
          return _handleUnban(parts);
        case '/restrict':
        case '/unrestrict':
          return _handleRestrict(parts, command == '/unrestrict');
        case '/force-reset':
          return _handleForceReset(parts);
        case '/sessions':
          return _handleSessions(parts);
        default:
          return AdminCommandResult(
            success: false,
            message: 'Bilinmeyen komut: $command',
          );
      }
    } on DioException catch (error) {
      final data = error.response?.data;
      if (data is Map<String, dynamic> && data['code'] == 'REAUTH_REQUIRED') {
        throw ReauthRequiredException(
          data['message'] as String? ?? 'Yeniden doğrulama gerekli',
        );
      }
      return AdminCommandResult(
        success: false,
        message: data is Map<String, dynamic>
            ? (data['message'] as String? ?? 'Komut başarısız')
            : 'Komut başarısız',
      );
    }
  }

  AdminCommandResult _parseAdminResponse(Response response) {
    final data = response.data as Map<String, dynamic>;
    return AdminCommandResult(
      success: data['success'] == true,
      message: data['message'] as String? ?? 'İşlem tamamlandı',
    );
  }

  ChatMessage? _messageFromResponse(Response response) {
    final data = _responseMap(response);
    final payload = data['data'];
    if (payload is! Map) return null;

    return ChatMessage.fromJson(Map<String, dynamic>.from(payload));
  }

  Map<String, dynamic> _responseMap(Response response) {
    final data = response.data;
    if (data is Map<String, dynamic>) return data;
    if (data is Map) return Map<String, dynamic>.from(data);
    return const {};
  }

  List<dynamic> _dataList(Response response) {
    final raw = response.data;
    if (raw is List) return raw;

    final data = _responseMap(response);
    final list = data['data'] ?? data['conversations'] ?? data['messages'];
    return list is List ? list : const [];
  }

  String _formatDioError(DioException error) {
    final statusCode = error.response?.statusCode;
    final data = error.response?.data;
    String? serverMessage;

    if (data is Map) {
      serverMessage =
          data['message']?.toString() ??
          data['error']?.toString() ??
          data['detail']?.toString();
    } else if (data is String && data.trim().isNotEmpty) {
      serverMessage = data.trim();
    }

    if (serverMessage != null && serverMessage.length > 160) {
      serverMessage = '${serverMessage.substring(0, 160)}...';
    }

    if (statusCode != null) {
      return serverMessage == null
          ? 'API hatası ($statusCode)'
          : 'API hatası ($statusCode): $serverMessage';
    }

    return error.message ?? 'Sunucuya ulaşılamadı';
  }

  Future<AdminCommandResult> _handlePremium(List<String> parts) async {
    final action = parts.length > 1 ? parts[1].toLowerCase() : '';
    if (action == 'ver') {
      final planOrUser = parts.length > 2 ? parts[2] : null;
      final plan = (planOrUser != null && planOrUser.startsWith('@'))
          ? 'basic'
          : (planOrUser ?? 'basic');
      final mention = parts.length > 3
          ? parts[3]
          : (planOrUser != null && planOrUser.startsWith('@')
                ? planOrUser
                : '');
      final username = mention.replaceAll('@', '');
      if (username.isEmpty) {
        return AdminCommandResult(
          success: false,
          message: 'Kullanım: /premium ver [basic|pro|ultimate] @kullanıcı',
        );
      }
      final response = await _api.dio.post(
        '/admin/premium/give',
        data: {'username': username, 'plan': plan},
      );
      return _parseAdminResponse(response);
    }
    if (action == 'al') {
      final username = parts.length > 2 ? parts[2].replaceAll('@', '') : '';
      if (username.isEmpty) {
        return AdminCommandResult(
          success: false,
          message: 'Kullanım: /premium al @kullanıcı',
        );
      }
      final response = await _api.dio.post(
        '/admin/premium/remove',
        data: {'username': username},
      );
      return _parseAdminResponse(response);
    }
    return AdminCommandResult(
      success: false,
      message: 'Kullanım: /premium ver|al [plan] @kullanıcı',
    );
  }

  Future<AdminCommandResult> _handleBadge(List<String> parts) async {
    final action = parts.length > 1 ? parts[1].toLowerCase() : '';
    final mention = _findMention(parts);
    final username = mention?.replaceAll('@', '') ?? '';
    if (username.isEmpty) {
      return AdminCommandResult(
        success: false,
        message:
            'Kullanım: /badge ver "Rozet" @kullanıcı [#RRGGBB] | /badge sil @kullanıcı',
      );
    }
    if (action != 'ver' && action != 'sil') {
      return AdminCommandResult(
        success: false,
        message:
            'Kullanım: /badge ver "Rozet" @kullanıcı [#RRGGBB] | /badge sil @kullanıcı',
      );
    }
    final colorToken = parts.firstWhere(
      (p) => RegExp(r'^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$').hasMatch(p),
      orElse: () => '',
    );
    final labelTokens = parts
        .skip(2)
        .where((p) => p != mention && p != colorToken)
        .toList();
    final badgeLabel = action == 'ver' ? labelTokens.join(' ').trim() : null;
    if (action == 'ver' && (badgeLabel == null || badgeLabel.isEmpty)) {
      return AdminCommandResult(success: false, message: 'Rozet adı gerekli');
    }
    final response = await _api.dio.post(
      '/admin/badge',
      data: {
        'username': username,
        'badgeLabel': badgeLabel,
        if (colorToken.isNotEmpty) 'badgeColor': colorToken,
      },
    );
    return _parseAdminResponse(response);
  }

  Future<AdminCommandResult> _handleVerify(
    List<String> parts,
    bool isVerified,
  ) async {
    final mention = _findMention(parts);
    final username = mention?.replaceAll('@', '') ?? '';
    if (username.isEmpty) {
      return AdminCommandResult(
        success: false,
        message: 'Kullanım: /verify @kullanıcı | /unverify @kullanıcı',
      );
    }
    final response = await _api.dio.post(
      '/admin/badge',
      data: {'username': username, 'isVerified': isVerified},
    );
    return _parseAdminResponse(response);
  }

  Future<AdminCommandResult> _handleRole(List<String> parts) async {
    final role = parts.length > 1 ? parts[1] : '';
    final mention = _findMention(parts);
    final userId = await _resolveUserId(mention);
    if (role.isEmpty || userId == null) {
      return AdminCommandResult(
        success: false,
        message:
            'Kullanım: /role [user|moderator|support|read-only|admin|superadmin] @kullanıcı',
      );
    }
    final response = await _api.dio.post(
      '/admin/users/role',
      data: {'userId': userId, 'role': role},
    );
    return _parseAdminResponse(response);
  }

  Future<AdminCommandResult> _handleBan(List<String> parts) async {
    final mention = _findMention(parts);
    final userId = await _resolveUserId(mention);
    if (userId == null) {
      return AdminCommandResult(
        success: false,
        message: 'Kullanım: /ban [gün] @kullanıcı [sebep]',
      );
    }
    final daysToken = parts.firstWhere(
      (p) => RegExp(r'^\d+$').hasMatch(p),
      orElse: () => '',
    );
    final until = daysToken.isNotEmpty
        ? DateTime.now()
              .add(Duration(days: int.tryParse(daysToken) ?? 0))
              .toIso8601String()
        : null;
    final reason = parts
        .skip(1)
        .where((p) => p != mention && p != daysToken)
        .join(' ')
        .trim();
    final response = await _api.dio.post(
      '/admin/users/ban',
      data: {
        'userId': userId,
        if (until != null) 'until': until,
        if (reason.isNotEmpty) 'reason': reason,
      },
    );
    return _parseAdminResponse(response);
  }

  Future<AdminCommandResult> _handleUnban(List<String> parts) async {
    final mention = _findMention(parts);
    final userId = await _resolveUserId(mention);
    if (userId == null) {
      return AdminCommandResult(
        success: false,
        message: 'Kullanım: /unban @kullanıcı',
      );
    }
    final response = await _api.dio.post(
      '/admin/users/unban',
      data: {'userId': userId},
    );
    return _parseAdminResponse(response);
  }

  Future<AdminCommandResult> _handleRestrict(
    List<String> parts,
    bool clear,
  ) async {
    final mention = _findMention(parts);
    final userId = await _resolveUserId(mention);
    if (userId == null) {
      return AdminCommandResult(
        success: false,
        message:
            'Kullanım: /restrict [gün] @kullanıcı | /unrestrict @kullanıcı',
      );
    }
    final daysToken = parts.firstWhere(
      (p) => RegExp(r'^\d+$').hasMatch(p),
      orElse: () => '',
    );
    final until = clear || daysToken.isEmpty
        ? null
        : DateTime.now()
              .add(Duration(days: int.tryParse(daysToken) ?? 0))
              .toIso8601String();
    final response = await _api.dio.post(
      '/admin/users/restrict',
      data: {'userId': userId, 'until': until},
    );
    return _parseAdminResponse(response);
  }

  Future<AdminCommandResult> _handleForceReset(List<String> parts) async {
    final mention = _findMention(parts);
    final userId = await _resolveUserId(mention);
    if (userId == null) {
      return AdminCommandResult(
        success: false,
        message: 'Kullanım: /force-reset on|off @kullanıcı',
      );
    }
    final enabledToken = parts.firstWhere(
      (p) => ['on', 'off', 'true', 'false', '1', '0'].contains(p.toLowerCase()),
      orElse: () => '',
    );
    final enabled = enabledToken.isEmpty
        ? true
        : ['on', 'true', '1'].contains(enabledToken.toLowerCase());
    final response = await _api.dio.post(
      '/admin/users/force-reset',
      data: {'userId': userId, 'enabled': enabled},
    );
    return _parseAdminResponse(response);
  }

  Future<AdminCommandResult> _handleSessions(List<String> parts) async {
    final action = parts.length > 1 ? parts[1].toLowerCase() : '';
    final mention = _findMention(parts);
    final userId = await _resolveUserId(mention);
    if (action != 'close' || userId == null) {
      return AdminCommandResult(
        success: false,
        message: 'Kullanım: /sessions close @kullanıcı',
      );
    }
    final response = await _api.dio.post(
      '/admin/users/close-sessions',
      data: {'userId': userId},
    );
    return _parseAdminResponse(response);
  }

  Future<int?> _resolveUserId(String? mention) async {
    if (mention == null || mention.isEmpty) return null;
    final username = mention.replaceAll('@', '');
    if (username.isEmpty) return null;
    final results = await searchUsers(username);
    if (results.isEmpty) return null;
    final exact = results.firstWhere(
      (user) => user.username.toLowerCase() == username.toLowerCase(),
      orElse: () => results.first,
    );
    return exact.id;
  }

  String? _findMention(List<String> parts) {
    for (final part in parts) {
      if (part.startsWith('@')) return part;
    }
    return null;
  }

  List<String> _parseCommandArgs(String input) {
    final regex = RegExp(r'("([^"]*)")|(\S+)');
    final matches = regex.allMatches(input);
    return matches.map((m) => m.group(0) ?? '').toList();
  }

  String _stripQuotes(String value) {
    if (value.startsWith('"') && value.endsWith('"')) {
      return value.substring(1, value.length - 1);
    }
    return value;
  }
}
