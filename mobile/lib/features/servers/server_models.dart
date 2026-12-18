int _int(dynamic value) => value is num
    ? value.toInt()
    : value is String
    ? int.tryParse(value) ?? 0
    : 0;

int? _intOrNull(dynamic value) {
  final parsed = _int(value);
  return parsed == 0 ? null : parsed;
}

String _str(dynamic value) => value?.toString() ?? '';

DateTime? _date(dynamic value) =>
    value is String ? DateTime.tryParse(value) : null;

List<Map<String, dynamic>> _maps(dynamic value) => value is List
    ? [
        for (final item in value)
          if (item is Map) Map<String, dynamic>.from(item),
      ]
    : [];

/// Sunucu mesajları sanitize-html'den geçirir; `&`, `<`, `>` ve `"` varlık
/// olarak saklanır. Düz metin gösterildiği için geri çevrilir.
String _text(dynamic value) => _str(value)
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&');

/// İzin anahtarı, adı ve açıklaması (masaüstündeki PERMISSION_LABELS).
const serverPermissions = <(String, String, String)>[
  ('administrator', 'Yönetici', 'Tüm yetkiler. Dikkatli ver.'),
  (
    'manageServer',
    'Sunucuyu yönet',
    'Sunucu adını ve simgesini değiştirebilir.',
  ),
  (
    'manageChannels',
    'Kanalları yönet',
    'Kanal ve kategori oluşturur, düzenler, siler.',
  ),
  ('manageRoles', 'Rolleri yönet', 'Rol oluşturur ve üyelere rol verir.'),
  (
    'manageMessages',
    'Mesajları yönet',
    'Başkalarının mesajlarını siler ve mesaj sabitler.',
  ),
  ('kickMembers', 'Üyeleri at', 'Üyeleri sunucudan çıkarabilir.'),
  (
    'banMembers',
    'Üyeleri yasakla',
    'Üyeleri kalıcı olarak yasaklar ve yasakları kaldırır.',
  ),
  (
    'moderateMembers',
    'Zaman aşımı uygula',
    'Üyeleri belirli bir süre susturur.',
  ),
  (
    'mentionEveryone',
    '@everyone kullan',
    'Kanaldaki herkese bildirim gönderebilir.',
  ),
  ('manageEmojis', 'Emojileri yönet', 'Sunucu emojisi ekler ve siler.'),
  (
    'viewAuditLog',
    'Denetim kaydını gör',
    'Sunucuda yapılan yönetim işlemlerini görür.',
  ),
  ('createInvite', 'Davet oluştur', 'Davet bağlantısı oluşturur ve üye ekler.'),
];

/// "45 sn", "5 dk", "2 sa", "3 gün" (yukarı yuvarlanır)
String formatDuration(int seconds) {
  if (seconds < 60) return '$seconds sn';
  if (seconds < 3600) return '${(seconds / 60).ceil()} dk';
  if (seconds < 86400) return '${(seconds / 3600).ceil()} sa';
  return '${(seconds / 86400).ceil()} gün';
}

String turkishLower(String value) =>
    value.replaceAll('I', 'ı').replaceAll('İ', 'i').toLowerCase();

/// Bildirim seviyeleri: `all`, `mentions`, `none`.
class ServerNotifications {
  const ServerNotifications({
    this.level = 'mentions',
    this.muted = false,
    this.channels = const {},
  });

  final String level;
  final bool muted;

  /// Sunucu ayarından farklı olan kanallar.
  final Map<int, String> channels;

  bool isChannelOff(int channelId) => channels[channelId] == 'none';

  factory ServerNotifications.fromJson(dynamic json) {
    if (json is! Map) return const ServerNotifications();
    final channels = json['channels'];
    return ServerNotifications(
      level: json['level']?.toString() ?? 'mentions',
      muted: json['muted'] == true,
      channels: {
        if (channels is Map)
          for (final entry in channels.entries)
            _int(entry.key): '${entry.value}',
      },
    );
  }
}

/// Bir rolün kanaldaki izin farkı. [roleId] null ise @everyone.
class ChannelOverwrite {
  ChannelOverwrite(this.roleId, {Set<String>? allow, Set<String>? deny})
    : allow = allow ?? {},
      deny = deny ?? {};

  final int? roleId;
  final Set<String> allow;
  final Set<String> deny;

  bool get isEmpty => allow.isEmpty && deny.isEmpty;

  /// true: izin ver, false: engelle, null: varsayılan
  bool? state(String key) => allow.contains(key)
      ? true
      : deny.contains(key)
      ? false
      : null;

  void setState(String key, bool? value) {
    allow.remove(key);
    deny.remove(key);
    if (value != null) (value ? allow : deny).add(key);
  }

  ChannelOverwrite copy() =>
      ChannelOverwrite(roleId, allow: {...allow}, deny: {...deny});

  factory ChannelOverwrite.fromJson(Map<String, dynamic> json) =>
      ChannelOverwrite(
        json['roleId'] == 'everyone' ? null : _int(json['roleId']),
        allow: {for (final key in json['allow'] as List? ?? const []) '$key'},
        deny: {for (final key in json['deny'] as List? ?? const []) '$key'},
      );

  Map<String, dynamic> toJson() => {
    'roleId': roleId ?? 'everyone',
    'allow': allow.toList()..sort(),
    'deny': deny.toList()..sort(),
  };
}

class ServerUser {
  ServerUser({
    required this.id,
    required this.username,
    required this.displayName,
    this.avatarUrl = '',
    this.status = 'offline',
    this.isBot = false,
  });

  final int id;
  final String username;
  final String displayName;
  final String avatarUrl;
  String status;

  /// AethroWire'ın resmî sunucu botu.
  final bool isBot;

  static ServerUser? fromJson(dynamic json) {
    if (json is! Map) return null;
    final username = _str(json['username']);
    final display = _str(json['displayName']);
    return ServerUser(
      id: _int(json['id']),
      username: username,
      displayName: display.isEmpty
          ? (username.isEmpty ? 'Kullanıcı' : username)
          : display,
      avatarUrl: _str(json['avatarUrl']),
      status: json['status']?.toString() ?? 'offline',
      isBot: json['isBot'] == true,
    );
  }
}

class ServerSummary {
  ServerSummary({
    required this.id,
    required this.name,
    this.ownerId = 0,
    this.iconUrl = '',
    this.verified = false,
    this.memberCount = 0,
    this.isMember = false,
    this.unread = 0,
    this.mentions = 0,
    this.notifications = const ServerNotifications(),
  });

  final int id;
  final String name;
  final int ownerId;
  final String iconUrl;

  /// Yönetimin onayladığı sunucu.
  final bool verified;

  /// Yalnızca davet önizlemesinde dolu gelir.
  final int memberCount;
  final bool isMember;

  int unread;
  int mentions;
  ServerNotifications notifications;

  factory ServerSummary.fromJson(Map<String, dynamic> json) => ServerSummary(
    id: _int(json['id']),
    name: _str(json['name']),
    ownerId: _int(json['ownerId']),
    iconUrl: _str(json['iconUrl']),
    verified: json['verified'] == true,
    memberCount: _int(json['memberCount']),
    isMember: json['isMember'] == true,
    unread: _int(json['unread']),
    mentions: _int(json['mentions']),
    notifications: ServerNotifications.fromJson(json['notifications']),
  );
}

class ServerChannel {
  ServerChannel({
    required this.id,
    required this.name,
    required this.type,
    this.position = 0,
    this.categoryId,
    this.slowmodeSeconds = 0,
    this.userLimit = 0,
    this.isPrivate = false,
    this.canSend = true,
    this.canConnect = true,
    this.unread = 0,
    this.mentions = 0,
    this.overwrites = const [],
  });

  final int id;
  final String name;
  final String type;
  final int position;
  final int? categoryId;
  final int slowmodeSeconds;
  final int userLimit;
  final bool isPrivate;
  final bool canSend;
  final bool canConnect;
  int unread;
  int mentions;

  /// Yalnızca kanalları yönetebilenlere gelir.
  final List<ChannelOverwrite> overwrites;

  bool get isVoice => type == 'voice';

  factory ServerChannel.fromJson(Map<String, dynamic> json) => ServerChannel(
    id: _int(json['id']),
    name: _str(json['name']),
    type: json['type'] == 'voice' ? 'voice' : 'text',
    position: _int(json['position']),
    categoryId: _intOrNull(json['categoryId']),
    slowmodeSeconds: _int(json['slowmodeSeconds']),
    userLimit: _int(json['userLimit']),
    isPrivate: json['isPrivate'] == true,
    // Eski API sürümleri bu alanları göndermez: erişim açık sayılır.
    canSend: json['canSend'] != false,
    canConnect: json['canConnect'] != false,
    unread: _int(json['unread']),
    mentions: _int(json['mentions']),
    overwrites: _maps(
      json['permissionOverwrites'],
    ).map(ChannelOverwrite.fromJson).toList(),
  );
}

class ServerCategory {
  ServerCategory({required this.id, required this.name});

  final int id;
  final String name;

  factory ServerCategory.fromJson(Map<String, dynamic> json) =>
      ServerCategory(id: _int(json['id']), name: _str(json['name']));
}

class ServerRole {
  ServerRole({
    required this.id,
    required this.name,
    this.color = '',
    this.position = 0,
    this.permissions = const {},
  });

  final int id;
  final String name;
  final String color;
  final int position;

  /// Sunucunun gönderdiği tüm izinler; bu sürümün bilmedikleri de korunur.
  final Map<String, bool> permissions;

  factory ServerRole.fromJson(Map<String, dynamic> json) => ServerRole(
    id: _int(json['id']),
    name: _str(json['name']),
    color: _str(json['color']),
    position: _int(json['position']),
    permissions: permissionMap(json['permissions']),
  );
}

Map<String, bool> permissionMap(dynamic value) => value is Map
    ? {for (final entry in value.entries) '${entry.key}': entry.value == true}
    : {};

class ServerEmoji {
  ServerEmoji({required this.id, required this.name, required this.imageUrl});

  final int id;
  final String name;
  final String imageUrl;

  factory ServerEmoji.fromJson(Map<String, dynamic> json) => ServerEmoji(
    id: _int(json['id']),
    name: _str(json['name']),
    imageUrl: _str(json['imageUrl']),
  );
}

class ServerMember {
  ServerMember({
    required this.role,
    required this.roleIds,
    required this.user,
    this.joinedAt,
    this.isOnline = false,
    this.nickname,
    this.serverAvatarUrl,
    this.globalName = '',
    this.timeoutUntil,
  });

  final String role;
  List<int> roleIds;
  final ServerUser user;
  final DateTime? joinedAt;
  bool isOnline;

  /// Sunucuya özel ad ve resim; [user] bunları zaten yansıtır.
  final String? nickname;
  final String? serverAvatarUrl;
  final String globalName;
  final DateTime? timeoutUntil;

  bool get isTimedOut => timeoutUntil?.isAfter(DateTime.now()) ?? false;

  bool get isOwner => role == 'owner';

  static ServerMember? fromJson(dynamic json) {
    if (json is! Map) return null;
    final user = ServerUser.fromJson(json['user']);
    if (user == null) return null;
    return ServerMember(
      role: json['role']?.toString() ?? 'member',
      roleIds: [
        for (final id in (json['roleIds'] as List? ?? const [])) _int(id),
      ],
      user: user,
      joinedAt: _date(json['joinedAt']),
      // Eski API sürümleri isOnline göndermez: kayıtlı duruma dön.
      isOnline: json['isOnline'] is bool
          ? json['isOnline'] as bool
          : user.status != 'offline' && user.status != 'invisible',
      nickname: json['nickname']?.toString(),
      serverAvatarUrl: json['serverAvatarUrl']?.toString(),
      globalName: json['globalName']?.toString() ?? user.displayName,
      timeoutUntil: _date(json['timeoutUntil']),
    );
  }
}

class VoicePerson {
  VoicePerson({
    required this.id,
    required this.displayName,
    this.avatarUrl = '',
    this.isMuted = false,
    this.isDeafened = false,
    this.isVideoOn = false,
    this.isStreaming = false,
  });

  final int id;
  final String displayName;
  final String avatarUrl;
  bool isMuted;
  bool isDeafened;
  bool isVideoOn;
  bool isStreaming;

  factory VoicePerson.fromJson(Map<String, dynamic> json) {
    final display = _str(json['displayName']);
    return VoicePerson(
      id: _int(json['id'] ?? json['userId']),
      displayName: display.isEmpty ? _str(json['username']) : display,
      avatarUrl: _str(json['avatarUrl']),
      isMuted: json['isMuted'] == true,
      isDeafened: json['isDeafened'] == true,
      isVideoOn: json['isVideoOn'] == true,
      isStreaming: json['isStreaming'] == true,
    );
  }

  static List<VoicePerson> list(dynamic value) =>
      _maps(value).map(VoicePerson.fromJson).toList();
}

class CommunityServer {
  CommunityServer({
    required this.id,
    required this.name,
    required this.ownerId,
    required this.iconUrl,
    required this.createdAt,
    required this.role,
    required this.permissions,
    required this.categories,
    required this.roles,
    required this.emojis,
    required this.channels,
    required this.members,
    required this.voicePresence,
    this.verified = false,
    this.frozenText,
    this.maxEmojis = 50,
    this.notifications = const ServerNotifications(),
  });

  final int id;
  String name;
  final int ownerId;
  String iconUrl;
  final DateTime? createdAt;
  final String role;
  final Map<String, bool> permissions;
  List<ServerCategory> categories;
  List<ServerRole> roles;
  List<ServerEmoji> emojis;
  List<ServerChannel> channels;
  List<ServerMember> members;
  final Map<int, List<VoicePerson>> voicePresence;
  final bool verified;

  /// Yönetim sunucuyu dondurduysa gösterilecek açıklama.
  final String? frozenText;

  /// 0: sınırsız
  final int maxEmojis;
  ServerNotifications notifications;

  int get unread => channels
      .where((channel) => !notifications.isChannelOff(channel.id))
      .fold(0, (sum, channel) => sum + channel.unread);

  int get mentions => channels.fold(0, (sum, c) => sum + c.mentions);

  bool isMuted(ServerChannel channel) =>
      notifications.muted || notifications.isChannelOff(channel.id);

  /// Mesajlardaki yazar genel hesaptır; sunucu adı ve resmi üyeden alınır.
  ServerUser? profileOf(ServerUser? user) => member(user?.id)?.user ?? user;

  /// Yönetim yetkisi içermeyen, üyelerin kendine alabileceği roller.
  List<ServerRole> get selfAssignableRoles => [
    for (final role in roles)
      if (role.permissions.entries.every(
        (entry) => !entry.value || entry.key == 'createInvite',
      ))
        role,
  ];

  bool get isOwner => role == 'owner';

  bool can(String permission) =>
      isOwner ||
      permissions['administrator'] == true ||
      permissions[permission] == true;

  bool get canOpenSettings => const [
    'manageServer',
    'manageRoles',
    'manageEmojis',
    'viewAuditLog',
    'kickMembers',
    'banMembers',
    'moderateMembers',
  ].any(can);

  ServerMember? member(int? userId) =>
      members.where((entry) => entry.user.id == userId).firstOrNull;

  ServerChannel? channel(int? id) =>
      channels.where((entry) => entry.id == id).firstOrNull;

  /// En yüksek rol önce.
  List<ServerRole> rolesOf(ServerMember? member) =>
      roles.where((role) => member?.roleIds.contains(role.id) ?? false).toList()
        ..sort((a, b) => b.position.compareTo(a.position));

  String? colorOf(ServerMember? member) =>
      rolesOf(member).where((role) => role.color.isNotEmpty).firstOrNull?.color;

  Map<String, String> get emojiMap => {
    for (final emoji in emojis) emoji.name: emoji.imageUrl,
  };

  factory CommunityServer.fromJson(Map<String, dynamic> json) {
    final voice = json['voicePresence'];
    return CommunityServer(
      id: _int(json['id']),
      name: _str(json['name']),
      ownerId: _int(json['ownerId']),
      iconUrl: _str(json['iconUrl']),
      createdAt: _date(json['createdAt']),
      role: json['role']?.toString() ?? 'member',
      permissions: permissionMap(json['permissions']),
      categories: _maps(
        json['categories'],
      ).map(ServerCategory.fromJson).toList(),
      roles: _maps(json['roles']).map(ServerRole.fromJson).toList(),
      emojis: _maps(json['emojis']).map(ServerEmoji.fromJson).toList(),
      channels: _maps(json['channels']).map(ServerChannel.fromJson).toList(),
      members: [
        for (final item in _maps(json['members'])) ?ServerMember.fromJson(item),
      ],
      voicePresence: {
        if (voice is Map)
          for (final entry in voice.entries)
            _int(entry.key): VoicePerson.list(entry.value),
      },
      verified: json['verified'] == true,
      frozenText: json['frozenText']?.toString(),
      maxEmojis: json['maxEmojis'] is num ? _int(json['maxEmojis']) : 50,
      notifications: ServerNotifications.fromJson(json['notifications']),
    );
  }
}

/// Dosya türlerinin yanıt/arama önizlemesinde görünen adları.
String attachmentLabel(String type) => switch (type) {
  'image' => 'Resim',
  'gif' => 'GIF',
  'video' => 'Video',
  'audio' => 'Sesli mesaj',
  'file' => 'Dosya',
  'sticker' => 'Çıkartma',
  'role_picker' => 'Rol seçme mesajı',
  _ => '',
};

class ServerReply {
  ServerReply({
    required this.id,
    this.deleted = false,
    this.content = '',
    this.messageType = 'text',
    this.user,
  });

  final int id;
  final bool deleted;
  final String content;
  final String messageType;
  final ServerUser? user;

  String get preview =>
      content.isNotEmpty ? content : attachmentLabel(messageType);

  static ServerReply? fromJson(dynamic json) => json is! Map
      ? null
      : ServerReply(
          id: _int(json['id']),
          deleted: json['deleted'] == true || json['user'] == null,
          content: _text(json['content']),
          messageType: json['messageType']?.toString() ?? 'text',
          user: ServerUser.fromJson(json['user']),
        );
}

class MessageMentions {
  const MessageMentions({
    this.users = const [],
    this.roles = const [],
    this.everyone = false,
  });

  final List<int> users;
  final List<int> roles;
  final bool everyone;

  factory MessageMentions.fromJson(dynamic json) => json is! Map
      ? const MessageMentions()
      : MessageMentions(
          users: [
            for (final id in json['users'] as List? ?? const []) _int(id),
          ],
          roles: [
            for (final id in json['roles'] as List? ?? const []) _int(id),
          ],
          everyone: json['everyone'] == true,
        );

  bool includes(ServerMember? member) =>
      member != null &&
      (everyone ||
          users.contains(member.user.id) ||
          roles.any(member.roleIds.contains));
}

class ServerReaction {
  const ServerReaction(this.emoji, this.count, this.userIds);

  /// Unicode ya da `:ad:` (sunucu emojisi)
  final String emoji;
  final int count;
  final List<int> userIds;

  static List<ServerReaction> list(dynamic value) => [
    for (final item in _maps(value))
      ServerReaction(_str(item['emoji']), _int(item['count']), [
        for (final id in item['userIds'] as List? ?? const []) _int(id),
      ]),
  ];
}

class RoleOption {
  const RoleOption({required this.roleId, this.emoji = '', this.label = ''});

  final int roleId;
  final String emoji;
  final String label;

  Map<String, dynamic> toJson() => {
    'roleId': roleId,
    'emoji': emoji,
    'label': label,
  };
}

/// "Özelleştir" ekranındaki bir alan.
class BotField {
  const BotField({
    required this.key,
    required this.type,
    required this.label,
    this.hint = '',
    this.max,
    this.options = const [],
    this.showIfKey,
    this.showIfValues = const [],
  });

  final String key;
  final String type;
  final String label;
  final String hint;
  final int? max;
  final List<(Object, String)> options;

  /// Yalnızca başka bir alan bu değerlerden birindeyken gösterilir.
  final String? showIfKey;
  final List<dynamic> showIfValues;

  /// Daha yeni bir sunucunun bilinmeyen alan türleri atlanır ve gönderilmez.
  bool get isKnown => const {
    'toggle',
    'number',
    'select',
    'checks',
    'roles',
    'channels',
    'channel',
    'role',
    'words',
    'text',
    'prefix',
    'commands',
  }.contains(type);

  factory BotField.fromJson(Map<String, dynamic> json) {
    final showIf = json['showIf'];
    return BotField(
      key: _str(json['key']),
      type: _str(json['type']),
      label: _str(json['label']),
      hint: _str(json['hint']),
      max: _intOrNull(json['max']),
      options: [
        for (final option in json['options'] as List? ?? const [])
          (option[0] as Object, _str(option[1])),
      ],
      showIfKey: showIf is Map ? _str(showIf['key']) : null,
      showIfValues: showIf is Map ? showIf['values'] as List : const [],
    );
  }
}

/// Botun açılıp kapanan bir özelliği (server/src/utils/botFeatures.js).
class BotFeature {
  const BotFeature({
    required this.key,
    required this.group,
    required this.title,
    required this.description,
    this.ownerOnly = false,
    this.needs,
    this.needsText = '',
    this.fields = const [],
  });

  final String key;
  final String group;
  final String title;
  final String description;
  final bool ownerOnly;

  /// Seçilmeden özelliğin çalışmadığı alan.
  final String? needs;
  final String needsText;
  final List<BotField> fields;

  factory BotFeature.fromJson(Map<String, dynamic> json) => BotFeature(
    key: _str(json['key']),
    group: _str(json['group']),
    title: _str(json['title']),
    description: _str(json['description']),
    ownerOnly: json['ownerOnly'] == true,
    needs: json['needs']?.toString(),
    needsText: _str(json['needsText']),
    fields: _maps(json['fields']).map(BotField.fromJson).toList(),
  );
}

/// Sunucu ayarları > Bot (server/src/utils/serverBot.js publicBot).
class ServerBot {
  const ServerBot({
    required this.enabled,
    required this.premium,
    required this.name,
    required this.avatarUrl,
    this.isOwner = false,
    this.hasCustomAvatar = false,
    this.commandLimit = 3,
    this.freeCommandLimit = 3,
    this.premiumCommandLimit = 50,
    this.features = const [],
    this.settings = const {},
  });

  final bool enabled;

  /// Sunucu sahibinin aboneliği: ad, resim ve ek komutlar buna bağlı.
  final bool premium;
  final String name;
  final String avatarUrl;
  final bool isOwner;
  final bool hasCustomAvatar;
  final int commandLimit;
  final int freeCommandLimit;
  final int premiumCommandLimit;
  final List<BotFeature> features;

  /// özellik anahtarı → `enabled` ve alan değerleri
  final Map<String, dynamic> settings;

  Map<String, dynamic> valuesOf(BotFeature feature) {
    final values = settings[feature.key];
    return values is Map ? Map<String, dynamic>.from(values) : const {};
  }

  bool isOn(BotFeature feature) => valuesOf(feature)['enabled'] == true;

  bool isMissing(BotFeature feature) =>
      isOn(feature) &&
      feature.needs != null &&
      valuesOf(feature)[feature.needs] == null;

  factory ServerBot.fromJson(Map<String, dynamic> json) => ServerBot(
    enabled: json['enabled'] == true,
    premium: json['premium'] == true,
    name: _str(json['name']),
    avatarUrl: _str(json['avatarUrl']),
    isOwner: json['isOwner'] == true,
    hasCustomAvatar: _str(json['customAvatarUrl']).isNotEmpty,
    commandLimit: _int(json['commandLimit']),
    freeCommandLimit: _int(json['freeCommandLimit']),
    premiumCommandLimit: _int(json['premiumCommandLimit']),
    features: _maps(json['features']).map(BotFeature.fromJson).toList(),
    settings: json['settings'] is Map
        ? Map<String, dynamic>.from(json['settings'] as Map)
        : const {},
  );
}

class ServerBan {
  const ServerBan(this.user, this.reason);

  final ServerUser user;
  final String reason;
}

class ServerMessage {
  ServerMessage({
    required this.id,
    required this.channelId,
    this.channelName = '',
    required this.content,
    this.createdAt,
    this.isPinned = false,
    this.messageType = 'text',
    this.fileUrl,
    this.fileName,
    this.fileSize = 0,
    this.replyTo,
    this.editedAt,
    this.user,
    this.mentions = const MessageMentions(),
    this.reactions = const [],
    this.roleOptions = const [],
  });

  final int id;
  final int channelId;
  final String channelName;
  final String content;
  final DateTime? createdAt;
  bool isPinned;
  final String messageType;
  final String? fileUrl;
  final String? fileName;
  final int fileSize;
  ServerReply? replyTo;
  final DateTime? editedAt;
  final ServerUser? user;
  final MessageMentions mentions;
  List<ServerReaction> reactions;
  final List<RoleOption> roleOptions;

  /// Arama sonucu, sabitlenenler ve yanıt çubuğunda görünen kısa metin.
  String get preview => content.isNotEmpty
      ? content
      : fileName?.isNotEmpty == true
      ? fileName!
      : attachmentLabel(messageType);

  factory ServerMessage.fromJson(Map<String, dynamic> json) => ServerMessage(
    id: _int(json['id']),
    channelId: _int(json['channelId']),
    channelName: _str(json['channelName']),
    content: _text(json['content']),
    createdAt: _date(json['createdAt']),
    isPinned: json['isPinned'] == true,
    messageType: json['messageType']?.toString() ?? 'text',
    fileUrl: json['fileUrl']?.toString(),
    fileName: json['fileName']?.toString(),
    fileSize: _int(json['fileSize']),
    replyTo: ServerReply.fromJson(json['replyTo']),
    editedAt: _date(json['editedAt']),
    user: ServerUser.fromJson(json['user']),
    mentions: MessageMentions.fromJson(json['mentions']),
    reactions: ServerReaction.list(json['reactions']),
    roleOptions: [
      for (final item in _maps(json['roleOptions']))
        RoleOption(
          roleId: _int(item['roleId']),
          emoji: _str(item['emoji']),
          label: _text(item['label']),
        ),
    ],
  );
}

class AuditEntry {
  AuditEntry({
    required this.action,
    this.targetId,
    this.metadata = const {},
    this.createdAt,
    this.user,
  });

  final String action;
  final int? targetId;
  final Map<String, dynamic> metadata;
  final DateTime? createdAt;
  final ServerUser? user;

  factory AuditEntry.fromJson(Map<String, dynamic> json) => AuditEntry(
    action: _str(json['action']),
    targetId: _intOrNull(json['targetId']),
    metadata: json['metadata'] is Map
        ? Map<String, dynamic>.from(json['metadata'] as Map)
        : const {},
    createdAt: _date(json['createdAt']),
    user: ServerUser.fromJson(json['user']),
  );

  /// [targetName]: kayıttaki üyenin görünen adı.
  String describe(String targetName) {
    final m = metadata;
    final roles = (m['roles'] as List? ?? const []).join(', ');
    return switch (action) {
      'server_update' => 'sunucu adını ${m['name']} olarak değiştirdi',
      'channel_create' =>
        '${m['type'] == 'voice' ? '' : '#'}${m['name']} kanalını oluşturdu',
      'channel_update' => '${m['name']} kanalını düzenledi',
      'channel_delete' => '${m['name']} kanalını sildi',
      'category_create' => '${m['name']} kategorisini oluşturdu',
      'category_update' => '${m['name']} kategorisini düzenledi',
      'category_delete' => '${m['name']} kategorisini sildi',
      'role_create' => '${m['name']} rolünü oluşturdu',
      'role_update' => '${m['name']} rolünü güncelledi',
      'role_delete' => '${m['name']} rolünü sildi',
      'member_roles' =>
        '$targetName üyesinin rollerini güncelledi'
            '${roles.isEmpty ? '' : ': $roles'}',
      'member_kick' => '@${m['username'] ?? 'üye'} üyesini sunucudan attı',
      'member_ban' =>
        '@${m['username'] ?? 'üye'} üyesini yasakladı'
            '${_str(m['reason']).isEmpty ? '' : ': ${_text(m['reason'])}'}',
      'member_unban' =>
        '@${m['username'] ?? 'üye'} kullanıcısının yasağını kaldırdı',
      'member_timeout' =>
        '@${m['username'] ?? 'üye'} üyesine '
            '${formatDuration(_int(m['minutes']) * 60)} zaman aşımı uyguladı',
      'member_timeout_remove' =>
        '@${m['username'] ?? 'üye'} üyesinin zaman aşımını kaldırdı',
      'channel_permissions' => '${m['name']} kanalının izinlerini değiştirdi',
      'role_picker_create' =>
        '#${m['channel'] ?? ''} kanalına rol seçme mesajı ekledi',
      'member_add' => '@${m['username'] ?? 'üye'} üyesini sunucuya ekledi',
      'member_join' => 'davet bağlantısıyla sunucuya katıldı',
      'message_delete' => '#${m['channel'] ?? ''} kanalındaki bir mesajı sildi',
      'bot_add' => 'botu sunucuya ekledi',
      'bot_remove' => 'botu sunucudan kaldırdı',
      'bot_update' => 'bot ayarlarını değiştirdi',
      'bot_profile' => 'botun profilini değiştirdi: ${_text(m['name'])}',
      'emoji_create' => ':${m['name']}: emojisini ekledi',
      'emoji_delete' => ':${m['name']}: emojisini sildi',
      'invite_create' => '${m['code']} davet bağlantısını oluşturdu',
      _ => action,
    };
  }
}

/// `kimden:ali kanal:genel tarih:bugün var:dosya sabit:evet serbest metin`
///
/// Masaüstündeki parseServerSearch ile aynı sözdizimi; `has:` da kabul edilir.
class ServerSearchQuery {
  ServerSearchQuery(this.text, this.params);

  final String text;
  final Map<String, String> params;

  bool get hasFilters => params.keys.any((key) => key != 'q');
  bool get isRunnable => text.length >= 2 || hasFilters;

  static String _ymd(DateTime date) =>
      '${date.year}-${'${date.month}'.padLeft(2, '0')}-'
      '${'${date.day}'.padLeft(2, '0')}';

  factory ServerSearchQuery.parse(
    String raw,
    List<ServerChannel> channels, {
    DateTime? now,
  }) {
    final today = now ?? DateTime.now();
    DateTime daysAgo(int days) =>
        DateTime(today.year, today.month, today.day - days);
    final words = <String>[];
    final params = <String, String>{};
    final filter = RegExp(
      r'^(kimden|kanal|tarih|var|has|sabit):(.*)$',
      caseSensitive: false,
    );

    for (final part in raw.trim().split(RegExp(r'\s+'))) {
      final match = filter.firstMatch(part);
      if (match == null) {
        if (part.isNotEmpty) words.add(part);
        continue;
      }
      final value = turkishLower(
        match.group(2)!,
      ).replaceFirst(RegExp(r'^[@#]'), '');
      if (value.isEmpty) continue;
      switch (match.group(1)!.toLowerCase()) {
        case 'kimden':
          params['from'] = value;
        case 'kanal':
          final channel = channels
              .where((c) => !c.isVoice && turkishLower(c.name) == value)
              .firstOrNull;
          // Bilinmeyen kanal hiçbir sonuç döndürmemeli.
          params['channelId'] = '${channel?.id ?? 0}';
        case 'sabit':
          if (value != 'hayır') params['pinned'] = 'true';
        case 'var' || 'has':
          params['has'] =
              value.startsWith('bağ') ||
                  value.startsWith('bag') ||
                  value == 'link'
              ? 'link'
              : value.startsWith('res') ||
                    value == 'görsel' ||
                    value == 'ımage' ||
                    value == 'image'
              ? 'image'
              : 'file';
        case 'tarih':
          switch (value) {
            case 'bugün' || 'bugun':
              params['on'] = _ymd(daysAgo(0));
            case 'dün' || 'dun':
              params['on'] = _ymd(daysAgo(1));
            case 'hafta':
              params['after'] = _ymd(daysAgo(6));
            case 'ay':
              params['after'] = _ymd(daysAgo(30));
            default:
              final date = RegExp(
                r'^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$',
              ).firstMatch(value);
              if (date != null) {
                params['on'] =
                    '${date.group(3)}-${date.group(2)!.padLeft(2, '0')}-'
                    '${date.group(1)!.padLeft(2, '0')}';
              }
          }
      }
    }
    final text = words.join(' ');
    if (text.isNotEmpty) params['q'] = text;
    return ServerSearchQuery(text, params);
  }
}
