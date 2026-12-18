class Conversation {
  Conversation({
    required this.id,
    required this.type,
    required this.name,
    this.avatarUrl,
    this.description,
    this.lastMessage,
    this.unreadCount = 0,
    this.lastMessageAt,
    this.isMuted = false,
    this.isPinned = false,
    this.memberCount,
    this.maxMembers,
    this.isShareable = false,
    this.otherUserId,
    this.otherUserStatus,
  });

  final int id;
  final String type;
  final String name;
  final String? avatarUrl;
  final String? description;
  final ChatMessage? lastMessage;
  final int unreadCount;
  final DateTime? lastMessageAt;
  final bool isMuted;
  final bool isPinned;
  final int? memberCount;
  final int? maxMembers;
  final bool isShareable;
  final int? otherUserId;
  final String? otherUserStatus;

  bool get isGroup => type == 'group';

  factory Conversation.fromJson(Map<String, dynamic> json) {
    final lastMessageJson =
        _map(json['lastMessage']) ?? _map(json['last_message']);
    // Yeni oluşturulan sohbet yanıtında ad ve avatar yalnızca burada bulunur.
    final other = _map(json['otherUser']);
    return Conversation(
      id: _int(json['id']),
      type: _string(json['type'], 'private'),
      name: _string(
        json['name'] ??
            json['title'] ??
            other?['displayName'] ??
            other?['username'],
        'Sohbet',
      ),
      avatarUrl: _nullableString(
        json['avatarUrl'] ?? json['avatar_url'] ?? other?['avatarUrl'],
      ),
      description: _nullableString(json['description']),
      lastMessage: lastMessageJson != null
          ? ChatMessage.fromJson(lastMessageJson)
          : null,
      unreadCount: _int(json['unreadCount'] ?? json['unread_count']),
      lastMessageAt: _date(json['lastMessageAt'] ?? json['last_message_at']),
      isMuted: json['isMuted'] == true || json['is_muted'] == true,
      isPinned: json['isPinned'] == true || json['is_pinned'] == true,
      memberCount: _nullableInt(json['memberCount'] ?? json['member_count']),
      maxMembers: _nullableInt(json['maxMembers'] ?? json['max_members']),
      isShareable: json['isShareable'] == true || json['is_shareable'] == true,
      otherUserId: _nullableInt(other?['id']),
      otherUserStatus: _nullableString(other?['status']),
    );
  }
}

class ChatMessage {
  ChatMessage({
    required this.id,
    required this.senderId,
    this.senderName,
    this.senderAvatarUrl,
    this.content,
    required this.messageType,
    this.createdAt,
    this.updatedAt,
    this.isDeleted = false,
    this.isEdited = false,
    this.isPinned = false,
    this.isStarred = false,
    this.isRead = false,
    this.fileUrl,
    this.fileName,
    this.fileSize,
    this.linkPreview,
    this.reactions = const [],
    this.poll,
  });

  final int id;
  final int senderId;
  final String? senderName;
  final String? senderAvatarUrl;
  final String? content;
  final String messageType;
  final DateTime? createdAt;
  final DateTime? updatedAt;
  final bool isDeleted;
  final bool isEdited;
  final bool isPinned;
  final bool isStarred;
  final bool isRead;
  final String? fileUrl;
  final String? fileName;
  final int? fileSize;
  final LinkPreview? linkPreview;
  final List<MessageReaction> reactions;
  final PollModel? poll;

  bool get hasFile => fileUrl != null || fileName != null;
  bool get isPoll => messageType == 'poll' || poll != null;

  ChatMessage copyWith({
    String? content,
    DateTime? updatedAt,
    bool? isDeleted,
    bool? isEdited,
    bool? isPinned,
    bool? isStarred,
    bool? isRead,
    List<MessageReaction>? reactions,
    PollModel? poll,
  }) {
    return ChatMessage(
      id: id,
      senderId: senderId,
      senderName: senderName,
      senderAvatarUrl: senderAvatarUrl,
      content: content ?? this.content,
      messageType: messageType,
      createdAt: createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
      isDeleted: isDeleted ?? this.isDeleted,
      isEdited: isEdited ?? this.isEdited,
      isPinned: isPinned ?? this.isPinned,
      isStarred: isStarred ?? this.isStarred,
      isRead: isRead ?? this.isRead,
      fileUrl: fileUrl,
      fileName: fileName,
      fileSize: fileSize,
      linkPreview: linkPreview,
      reactions: reactions ?? this.reactions,
      poll: poll ?? this.poll,
    );
  }

  factory ChatMessage.fromJson(Map<String, dynamic> json) {
    final sender = _map(json['sender']) ?? _map(json['user']);
    final preview = _map(json['linkPreview']) ?? _map(json['link_preview']);
    final pollJson = _map(json['poll']);
    return ChatMessage(
      id: _int(json['id']),
      senderId: _int(json['senderId'] ?? json['sender_id'] ?? sender?['id']),
      senderName: _nullableString(
        sender?['displayName'] ??
            sender?['display_name'] ??
            sender?['username'],
      ),
      senderAvatarUrl: _nullableString(
        sender?['avatarUrl'] ?? sender?['avatar_url'],
      ),
      content: _nullableString(json['content']),
      messageType: _string(
        json['messageType'] ?? json['message_type'] ?? json['type'],
        'text',
      ),
      createdAt: _date(json['createdAt'] ?? json['created_at']),
      updatedAt: _date(json['updatedAt'] ?? json['updated_at']),
      isDeleted: json['isDeleted'] == true || json['is_deleted'] == true,
      isEdited: json['isEdited'] == true || json['is_edited'] == true,
      isPinned: json['isPinned'] == true || json['is_pinned'] == true,
      isStarred: json['isStarred'] == true || json['is_starred'] == true,
      isRead:
          json['isRead'] == true ||
          json['is_read'] == true ||
          json['status'] == 'read' ||
          json['read_at'] != null ||
          json['readAt'] != null,
      fileUrl: _nullableString(json['fileUrl'] ?? json['file_url']),
      fileName: _nullableString(json['fileName'] ?? json['file_name']),
      fileSize: _nullableInt(json['fileSize'] ?? json['file_size']),
      linkPreview: preview == null ? null : LinkPreview.fromJson(preview),
      reactions: _mapList(
        json['reactions'],
      ).map(MessageReaction.fromJson).toList(),
      poll: pollJson == null ? null : PollModel.fromJson(pollJson),
    );
  }
}

class MessageReaction {
  MessageReaction({required this.emoji, this.count = 0, this.mine = false});

  final String emoji;
  final int count;
  final bool mine;

  factory MessageReaction.fromJson(Map<String, dynamic> json) {
    return MessageReaction(
      emoji: _string(json['emoji'], '👍'),
      count: _int(json['count']),
      mine: json['mine'] == true || json['hasReacted'] == true,
    );
  }
}

class LinkPreview {
  LinkPreview({
    this.url,
    this.domain,
    this.title,
    this.description,
    this.imageUrl,
    this.safe = true,
  });

  final String? url;
  final String? domain;
  final String? title;
  final String? description;
  final String? imageUrl;
  final bool safe;

  factory LinkPreview.fromJson(Map<String, dynamic> json) {
    return LinkPreview(
      url: _nullableString(json['url']),
      domain: _nullableString(json['domain']),
      title: _nullableString(json['title']),
      description: _nullableString(json['description']),
      imageUrl: _nullableString(json['imageUrl'] ?? json['image_url']),
      safe: json['safe'] != false && json['isSafe'] != false,
    );
  }
}

class PollModel {
  PollModel({
    required this.id,
    required this.question,
    this.allowMultiple = false,
    this.expiresAt,
    this.options = const [],
  });

  final int id;
  final String question;
  final bool allowMultiple;
  final DateTime? expiresAt;
  final List<PollOptionModel> options;

  factory PollModel.fromJson(Map<String, dynamic> json) {
    return PollModel(
      id: _int(json['id']),
      question: _string(json['question'], 'Anket'),
      allowMultiple:
          json['allowMultiple'] == true || json['allow_multiple'] == true,
      expiresAt: _date(json['expiresAt'] ?? json['expires_at']),
      options: _mapList(json['options']).map(PollOptionModel.fromJson).toList(),
    );
  }
}

class PollOptionModel {
  PollOptionModel({
    required this.id,
    required this.text,
    this.voteCount = 0,
    this.voted = false,
  });

  final int id;
  final String text;
  final int voteCount;
  final bool voted;

  factory PollOptionModel.fromJson(Map<String, dynamic> json) {
    return PollOptionModel(
      id: _int(json['id']),
      text: _string(
        json['text'] ?? json['optionText'] ?? json['option_text'],
        'Seçenek',
      ),
      voteCount: _int(json['voteCount'] ?? json['vote_count']),
      voted: json['voted'] == true || json['mine'] == true,
    );
  }
}

class UserSearchResult {
  UserSearchResult({
    required this.id,
    required this.username,
    this.displayName,
    this.avatarUrl,
    this.status,
    this.isVerified = false,
  });

  final int id;
  final String username;
  final String? displayName;
  final String? avatarUrl;
  final String? status;
  final bool isVerified;

  String get visibleName =>
      displayName?.isNotEmpty == true ? displayName! : username;

  factory UserSearchResult.fromJson(Map<String, dynamic> json) {
    return UserSearchResult(
      id: _int(json['id']),
      username: _string(json['username'], ''),
      displayName: _nullableString(json['displayName'] ?? json['display_name']),
      avatarUrl: _nullableString(json['avatarUrl'] ?? json['avatar_url']),
      status: _nullableString(json['status']),
      isVerified: json['isVerified'] == true || json['is_verified'] == true,
    );
  }
}

class GroupMember {
  GroupMember({
    required this.id,
    required this.userId,
    required this.username,
    this.displayName,
    this.avatarUrl,
    this.role = 'member',
    this.status,
  });

  final int id;
  final int userId;
  final String username;
  final String? displayName;
  final String? avatarUrl;
  final String role;
  final String? status;

  String get visibleName =>
      displayName?.isNotEmpty == true ? displayName! : username;

  factory GroupMember.fromJson(Map<String, dynamic> json) {
    final user = _map(json['user']) ?? json;
    return GroupMember(
      id: _int(json['id']),
      userId: _int(json['userId'] ?? json['user_id'] ?? user['id']),
      username: _string(user['username'], 'kullanici'),
      displayName: _nullableString(user['displayName'] ?? user['display_name']),
      avatarUrl: _nullableString(user['avatarUrl'] ?? user['avatar_url']),
      role: _string(json['role'], 'member'),
      status: _nullableString(user['status']),
    );
  }
}

Map<String, dynamic>? _map(dynamic value) {
  if (value is Map<String, dynamic>) return value;
  if (value is Map) return Map<String, dynamic>.from(value);
  return null;
}

List<Map<String, dynamic>> _mapList(dynamic value) {
  if (value is! List) return const [];
  return value
      .whereType<Map>()
      .map((item) => Map<String, dynamic>.from(item))
      .toList();
}

int _int(dynamic value) {
  if (value is int) return value;
  if (value is num) return value.toInt();
  if (value is String) return int.tryParse(value) ?? 0;
  return 0;
}

int? _nullableInt(dynamic value) {
  if (value == null) return null;
  return _int(value);
}

String _string(dynamic value, String fallback) {
  if (value is String && value.isNotEmpty) return value;
  return fallback;
}

String? _nullableString(dynamic value) {
  if (value == null) return null;
  if (value is String) return value;
  return value.toString();
}

DateTime? _date(dynamic value) {
  if (value is String) return DateTime.tryParse(value);
  return null;
}
