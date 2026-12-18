import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:taxchat_mobile/core/api_client.dart';
import 'package:taxchat_mobile/core/app_nav.dart';
import 'package:taxchat_mobile/core/app_preferences.dart';
import 'package:taxchat_mobile/core/message_text.dart';
import 'package:taxchat_mobile/core/providers.dart';
import 'package:taxchat_mobile/core/storage.dart';
import 'package:taxchat_mobile/core/theme.dart';
import 'package:taxchat_mobile/features/admin/admin_badges_screen.dart';
import 'package:taxchat_mobile/features/admin/admin_manage_screens.dart';
import 'package:taxchat_mobile/features/calls/rtc_support.dart';
import 'package:taxchat_mobile/features/chats/composer_widgets.dart';
import 'package:taxchat_mobile/features/chats/share_cards.dart';
import 'package:taxchat_mobile/features/profile/full_profile_screen.dart';
import 'package:taxchat_mobile/features/profile/mini_profile.dart';
import 'package:taxchat_mobile/features/profile/profile_actions.dart';
import 'package:taxchat_mobile/features/servers/server_activity.dart';
import 'package:taxchat_mobile/features/servers/server_bot_tab.dart';
import 'package:taxchat_mobile/features/servers/server_channel_screen.dart';
import 'package:taxchat_mobile/features/servers/server_message_extras.dart';
import 'package:taxchat_mobile/features/servers/server_models.dart';
import 'package:taxchat_mobile/features/servers/server_repository.dart';
import 'package:taxchat_mobile/features/servers/server_settings_screen.dart';
import 'package:taxchat_mobile/features/servers/server_store.dart';
import 'package:taxchat_mobile/features/settings/settings_screen.dart';
import 'package:taxchat_mobile/features/users/user_repository.dart';

final _profileJson = <String, dynamic>{
  'id': 7,
  'username': 'ayse',
  'displayName': 'Ayşe Yılmaz',
  'status': 'busy',
  'bio': 'Merhaba dünya',
  'joinDate': '2026-03-05T10:00:00.000Z',
  'profileDesign': 'ocean',
  'badges': [
    {
      'id': 1,
      'name': 'Beta Kullanıcısı',
      'description': 'Beta döneminde katıldı.',
      'iconUrl': 'builtin:beta',
      'color': '#8b5cf6',
    },
  ],
  'links': [
    {
      'id': 'a',
      'platform': 'github',
      'label': 'GitHub',
      'url': 'https://github.com/x',
    },
  ],
  'stats': {
    'messagesSent': 1234,
    'groupsCreated': 2,
    'voiceMinutes': 75,
    'appMinutes': 60,
  },
  'mutualFriends': {
    'count': 1,
    'users': [
      {
        'id': 9,
        'username': 'mehmet',
        'displayName': 'Mehmet',
        'status': 'online',
      },
    ],
  },
  'mutualServers': {
    'count': 1,
    'servers': [
      {'id': 3, 'name': 'Oyun Odası', 'iconUrl': null},
    ],
  },
  'isFriend': false,
  'isSelf': false,
  'isBlocked': false,
};

Future<Widget> _app(Widget home, {Map<String, Object> prefs = const {}}) async {
  SharedPreferences.setMockInitialValues(prefs);
  final storage = await AppStorage.init();
  return ProviderScope(
    overrides: [storageProvider.overrideWithValue(storage)],
    child: MaterialApp(
      navigatorKey: appNavigatorKey,
      scaffoldMessengerKey: appMessengerKey,
      theme: AppTheme.themed(AppTheme.darkPalette),
      home: home,
    ),
  );
}

class _UnauthorizedAdapter implements HttpClientAdapter {
  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async => ResponseBody.fromString('{"success":false}', 401);

  @override
  void close({bool force = false}) {}
}

class _FakeUsers extends Fake implements UserRepository {
  int minutes = 0;

  @override
  Future<Map<String, dynamic>> fetchSettings() async => {
    'sessionTimeoutMinutes': minutes,
  };

  @override
  Future<void> updateSettings(Map<String, dynamic> settings) async =>
      minutes = settings['sessionTimeoutMinutes'] as int;
}

class _FakeServers extends ServerRepository {
  _FakeServers(super.api);

  final _bans = [
    ServerBan(ServerUser(id: 2, username: 'ayse', displayName: 'Ayşe'), ''),
  ];

  @override
  Future<List<ServerBan>> bans(int id) async => [..._bans];

  @override
  Future<void> unban(int id, int userId) async => _bans.clear();
}

ServerMessage _message(int id, int userId, DateTime at, {bool reply = false}) =>
    ServerMessage.fromJson({
      'id': id,
      'channelId': 1,
      'content': 'm$id',
      'createdAt': at.toIso8601String(),
      'user': {'id': userId, 'username': 'u$userId'},
      if (reply) 'replyTo': {'id': 1, 'deleted': true},
    });

void main() {
  group('sunucu araması', () {
    final channels = [
      ServerChannel(id: 5, name: 'genel', type: 'text'),
      ServerChannel(id: 6, name: 'genel', type: 'voice'),
    ];
    Map<String, String> parse(String raw) => ServerSearchQuery.parse(
      raw,
      channels,
      now: DateTime(2026, 3, 1, 9),
    ).params;

    test('filtreleri ve serbest metni ayırır', () {
      expect(parse('kimden:@Ali kanal:#GENEL merhaba dünya'), {
        'from': 'ali',
        'channelId': '5',
        'q': 'merhaba dünya',
      });
    });

    test('tarih ve has filtreleri', () {
      expect(parse('tarih:dün'), {'on': '2026-02-28'});
      expect(parse('tarih:hafta'), {'after': '2026-02-23'});
      expect(parse('tarih:5.12.2025'), {'on': '2025-12-05'});
      expect(parse('has:link sabit:evet'), {'has': 'link', 'pinned': 'true'});
      expect(parse('var:resim'), {'has': 'image'});
    });

    test('bilinmeyen kanal sonuç döndürmez, tek harf aranmaz', () {
      expect(parse('kanal:yok'), {'channelId': '0'});
      expect(ServerSearchQuery.parse('a', channels).isRunnable, isFalse);
    });
  });

  test('mesajlar 5 dakika içinde gruplanır, yanıtlar gruplanmaz', () {
    final start = DateTime.utc(2026, 1, 1, 12);
    final first = _message(1, 1, start);
    expect(isGrouped(first, null), isFalse);
    DateTime after(int minutes) => start.add(Duration(minutes: minutes));
    expect(isGrouped(_message(2, 1, after(4)), first), isTrue);
    expect(isGrouped(_message(2, 1, after(5)), first), isFalse);
    expect(isGrouped(_message(2, 2, after(1)), first), isFalse);
    expect(isGrouped(_message(2, 1, after(1), reply: true), first), isFalse);
  });

  test('mesaj metnindeki HTML varlıkları çözülür', () {
    final message = ServerMessage.fromJson({
      'id': 1,
      'channelId': 1,
      'content': 'a &amp; b &lt;3 &amp;lt;',
    });
    expect(message.content, 'a & b <3 &lt;');
  });

  test('izinler: sahip ve yönetici her şeyi yapar, diğerleri sınırlıdır', () {
    CommunityServer server(String role, Map<String, bool> permissions) =>
        CommunityServer.fromJson({
          'id': 1,
          'name': 's',
          'role': role,
          'permissions': permissions,
        });
    expect(server('owner', {}).can('manageRoles'), isTrue);
    expect(
      server('member', {'administrator': true}).can('kickMembers'),
      isTrue,
    );
    final member = server('member', {'createInvite': true});
    expect(member.can('createInvite'), isTrue);
    expect(member.can('manageMessages'), isFalse);
    expect(member.canOpenSettings, isFalse);
  });

  group('sunucu özellikleri', () {
    final server = CommunityServer.fromJson({
      'id': 1,
      'name': 's',
      'role': 'member',
      'permissions': {'mentionEveryone': true},
      'notifications': {
        'level': 'all',
        'muted': false,
        'channels': {'6': 'none'},
      },
      'roles': [
        {
          'id': 3,
          'name': 'Oyuncu',
          'permissions': {'createInvite': true},
        },
        {
          'id': 4,
          'name': 'Mod',
          'permissions': {'kickMembers': true},
        },
      ],
      'channels': [
        {'id': 5, 'name': 'genel', 'type': 'text', 'unread': 2, 'mentions': 1},
        {
          'id': 6,
          'name': 'sessiz',
          'type': 'text',
          'unread': 9,
          'canSend': false,
        },
      ],
      'members': [
        {
          'role': 'member',
          'roleIds': [3],
          'nickname': 'Lakap',
          'globalName': 'Ali',
          'user': {'id': 7, 'username': 'ali', 'displayName': 'Lakap'},
        },
      ],
    });

    test('okunmamış toplamı kapatılan kanalları saymaz', () {
      expect(server.unread, 2);
      expect(server.mentions, 1);
      expect(server.isMuted(server.channel(6)!), isTrue);
      expect(server.channel(6)!.canSend, isFalse);
      expect(server.channel(5)!.canSend, isTrue);
    });

    test('mesaj yazarı sunucudaki adıyla görünür', () {
      final account = ServerUser(id: 7, username: 'ali', displayName: 'Ali');
      expect(server.profileOf(account)!.displayName, 'Lakap');
    });

    test('yönetim yetkili roller herkese açılamaz', () {
      expect(server.selfAssignableRoles.map((role) => role.name), ['Oyuncu']);
    });

    test('bahsetme: üye, rol ve everyone', () {
      final me = server.member(7);
      MessageMentions parse(Map<String, dynamic> json) =>
          MessageMentions.fromJson(json);
      expect(
        parse({
          'users': [7],
        }).includes(me),
        isTrue,
      );
      expect(
        parse({
          'roles': [3],
        }).includes(me),
        isTrue,
      );
      expect(parse({'everyone': true}).includes(me), isTrue);
      expect(
        parse({
          'users': [8],
          'roles': [4],
        }).includes(me),
        isFalse,
      );
    });

    test('@ önerileri imlecin yanındaki kelimeye göre açılır', () {
      TextEditingValue at(String text) => TextEditingValue(
        text: text,
        selection: TextSelection.collapsed(offset: text.length),
      );
      expect(activeMention(at('selam @Lak')), (start: 7, query: 'Lak'));
      expect(activeMention(at('a@b')), isNull);
      expect(activeMention(at('@ali nasılsın')), isNull);
      expect(suggestMentions(server, 'lak').single.value, 'ali');
      expect(suggestMentions(server, 'every').single.value, 'everyone');
    });

    test('kanal izni üç durum arasında değişir', () {
      final entry = ChannelOverwrite(null)..setState('viewChannel', false);
      expect(entry.toJson(), {
        'roleId': 'everyone',
        'allow': <String>[],
        'deny': ['viewChannel'],
      });
      entry.setState('viewChannel', true);
      expect(entry.state('viewChannel'), isTrue);
      entry.setState('viewChannel', null);
      expect(entry.isEmpty, isTrue);
    });

    test('rahatsız etme saatleri gece yarısını aşabilir', () {
      const quiet = AppPreferences(dndEnabled: true);
      expect(allowsPopup(quiet, 'online', DateTime(2026, 1, 1, 23)), isFalse);
      expect(allowsPopup(quiet, 'online', DateTime(2026, 1, 1, 7)), isFalse);
      expect(allowsPopup(quiet, 'online', DateTime(2026, 1, 1, 12)), isTrue);
      const open = AppPreferences();
      expect(allowsPopup(open, 'busy', DateTime(2026)), isFalse);
    });

    test('davet bağlantısı önizlenmez, ilk normal bağlantı önizlenir', () {
      final message = ServerMessage.fromJson({
        'id': 1,
        'channelId': 5,
        'content':
            'https://aethrowire.com/invite/Ab3dEf7h ve https://example.com/a.',
      });
      expect(previewUrlOf(message), 'https://example.com/a');
    });
  });

  testWidgets('bahsetme etiketi metindeki adın yerine geçer', (tester) async {
    await tester.pumpWidget(
      await _app(
        const Scaffold(
          body: MessageText(
            'selam @Ali.veli ve @alican',
            style: TextStyle(),
            mentions: {
              'ali': MentionTarget('Yanlış'),
              'ali.veli': MentionTarget('Ali Veli'),
            },
          ),
        ),
      ),
    );
    expect(
      find.text('selam @Ali Veli ve @alican', findRichText: true),
      findsOneWidget,
    );
  });

  testWidgets('yasak kaldırılınca liste hatasız yenilenir', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final storage = await AppStorage.init();
    final repository = _FakeServers(ApiClient(storage));
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          storageProvider.overrideWithValue(storage),
          serverRepositoryProvider.overrideWithValue(repository),
        ],
        child: MaterialApp(
          navigatorKey: appNavigatorKey,
          scaffoldMessengerKey: appMessengerKey,
          theme: AppTheme.themed(AppTheme.darkPalette),
          home: const ServerSettingsScreen(),
        ),
      ),
    );
    appContainer
        .read(serverStoreProvider)
        .adopt(
          CommunityServer.fromJson({
            'id': 1,
            'name': 's',
            'role': 'member',
            'permissions': {'banMembers': true},
          }),
        );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Yasaklar'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Yasağı kaldır'));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.text('Yasaklı kullanıcı yok.'), findsOneWidget);
  });

  test('davet kodu ve emoji adı', () {
    expect(
      inviteCodeFrom('https://aethrowire.com/invite/Ab3dEf7h'),
      'Ab3dEf7h',
    );
    expect(inviteCodeFrom(' Ab3dEf7h '), 'Ab3dEf7h');
    expect(inviteCodeFrom('https://example.com/Ab3dEf7h'), isNull);
    expect(emojiNameFrom('Mutlu Kedi!.png', 0), 'mutlu_kedi');
    expect(emojiNameFrom('ş.png', 4), 'emoji_5');
  });

  test('konuşma göstergesi kısa sessizlikte sönmez', () {
    final meter = SpeakingMeter();
    expect(meter.update({1: 0.2, 2: 0}), isTrue);
    expect(meter.speaking, {1});
    expect(meter.update({1: 0, 2: 0}), isFalse);
    meter
      ..update({1: 0, 2: 0})
      ..update({1: 0, 2: 0});
    expect(meter.speaking, isEmpty);
  });

  test('bekleyen ekler 10 ile sınırlıdır ve sırayla teslim edilir', () {
    final tray = PendingAttachments();
    final files = [
      for (var i = 0; i < 12; i++) PendingAttachment('/tmp/$i.png', '$i.png'),
    ];
    expect(tray.add(files), 10);
    tray.remove(files[0]);
    final taken = tray.take();
    expect(taken.map((file) => file.name).take(2), ['1.png', '2.png']);
    expect(taken, hasLength(9));
    expect(tray.isEmpty, isTrue);
  });

  test('seçilen durum saklanır, geçersiz değer yok sayılır', () async {
    SharedPreferences.setMockInitialValues({'preferredStatus': 'bozuk'});
    final storage = await AppStorage.init();
    expect(storage.getPreferredStatus(), isNull);
    await storage.setPreferredStatus('offline');
    expect(storage.getPreferredStatus(), 'offline');
    await storage.setPreferredStatus(null);
    expect(storage.getPreferredStatus(), isNull);
  });

  testWidgets('çıkış yapınca seçilen durum silinir', (tester) async {
    await tester.pumpWidget(
      await _app(
        const SizedBox(),
        prefs: {'preferredStatus': 'busy', 'auth_token': 't'},
      ),
    );
    final storage = appContainer.read(storageProvider);
    await tester.runAsync(
      () => appContainer.read(authControllerProvider.notifier).logout(),
    );
    expect(storage.getPreferredStatus(), isNull);
    expect(storage.getToken(), isNull);
  });

  test('kişisel notlar hesap başına saklanır', () async {
    SharedPreferences.setMockInitialValues({});
    final storage = await AppStorage.init();
    await ProfileNotes(storage, 1).save(7, 'iyi biri');
    expect(ProfileNotes(storage, 1).load(7), 'iyi biri');
    expect(ProfileNotes(storage, 2).load(7), '');
    await ProfileNotes(storage, 1).save(7, '  ');
    expect(ProfileNotes(storage, 1).load(7), '');
  });

  testWidgets('mini profil: durum yazısı yok, rozet ve eylemler var', (
    tester,
  ) async {
    await tester.pumpWidget(
      await _app(
        Scaffold(
          body: SingleChildScrollView(
            child: MiniProfileCard(
              user: UserProfileDetails.fromJson(_profileJson),
            ),
          ),
        ),
      ),
    );
    expect(find.text('Ayşe Yılmaz'), findsOneWidget);
    expect(find.text('Rahatsız etmeyin'), findsNothing);
    expect(find.text('5 Mart 2026'), findsOneWidget);
    expect(find.text('Arkadaş ekle'), findsOneWidget);
    expect(find.text('Mesaj gönder'), findsOneWidget);
    expect(find.bySemanticsLabel('Beta Kullanıcısı'), findsOneWidget);

    await tester.tap(find.byIcon(Icons.more_horiz));
    await tester.pumpAndSettle();
    expect(find.text('Profili görüntüle'), findsOneWidget);
    expect(find.text('Engelle'), findsOneWidget);
    expect(find.text('Bildir'), findsOneWidget);
    expect(find.text("Kullanıcı ID'sini kopyala"), findsNothing);
  });

  testWidgets('geliştirici modu ID kopyalamayı açar', (tester) async {
    await tester.pumpWidget(
      await _app(
        Scaffold(
          body: SingleChildScrollView(
            child: MiniProfileCard(
              user: UserProfileDetails.fromJson(_profileJson),
            ),
          ),
        ),
        prefs: {'developerMode': true},
      ),
    );
    await tester.tap(find.byIcon(Icons.more_horiz));
    await tester.pumpAndSettle();
    expect(find.text("Kullanıcı ID'sini kopyala"), findsOneWidget);
  });

  testWidgets('tam profil sekmeleri', (tester) async {
    await tester.binding.setSurfaceSize(const Size(400, 1200));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      await _app(
        FullProfileView(user: UserProfileDetails.fromJson(_profileJson)),
        prefs: {'developerMode': true},
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('1.234'), findsOneWidget);
    expect(find.text('1 sa 15 dk'), findsOneWidget);
    expect(find.text('ID: 7'), findsOneWidget);
    expect(find.textContaining('Kişisel not'), findsOneWidget);

    await tester.ensureVisible(find.text('Ortak sunucular 1'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Ortak sunucular 1'));
    await tester.pumpAndSettle();
    expect(find.text('Oyun Odası'), findsOneWidget);

    await tester.ensureVisible(find.text('Rozetler 1'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Rozetler 1'));
    await tester.pumpAndSettle();
    expect(find.text('Beta döneminde katıldı.'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  test('geçici yenileme hatası oturumu kapatmaz', () async {
    TestWidgetsFlutterBinding.ensureInitialized();
    SharedPreferences.setMockInitialValues({});
    final storage = await AppStorage.init();
    await storage.setToken('eski');
    await storage.setRefreshToken('yenileme');
    final api = ApiClient(storage);
    api.dio.httpClientAdapter = _UnauthorizedAdapter();
    // Yenileme isteği testte 400 alır: sunucu oturumu açıkça reddetmedi.
    await expectLater(
      api.dio.get('/chats'),
      throwsA(
        isA<DioException>().having((e) => e.response, 'response', isNull),
      ),
    );
    expect(storage.getToken(), 'eski');
    expect(storage.getRefreshToken(), 'yenileme');
  });

  testWidgets('oturum süresi yüklenir ve kaydedilir', (tester) async {
    final users = _FakeUsers();
    await tester.pumpWidget(
      ProviderScope(
        overrides: [userRepositoryProvider.overrideWithValue(users)],
        child: MaterialApp(
          scaffoldMessengerKey: appMessengerKey,
          theme: AppTheme.themed(AppTheme.darkPalette),
          home: const Scaffold(body: SessionTimeoutSection()),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Hiçbir zaman'), findsOneWidget);
    await tester.tap(find.text('Hiçbir zaman'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('30 gün sonra').last);
    await tester.pumpAndSettle();
    expect(users.minutes, 43200);
    expect(find.text('30 gün sonra'), findsOneWidget);
  });

  test('paylaşımlar ham veri olarak görünmez', () {
    expect(messagePreview('merhaba'), 'merhaba');
    expect(messagePreview(null), isNull);
    expect(
      messagePreview('[[chat-share]]{"kind":"group","groupId":9}'),
      '👥 Grup paylaştı',
    );
    expect(
      messageText('[[chat-share]]{"kind":"event","title":"Buluşma"}'),
      '🗓️ Etkinlik paylaştı\nBuluşma',
    );
    expect(parseShare('[[chat-share]]bozuk'), isNull);
  });

  testWidgets('paylaşılan kişi ve grup kartları', (tester) async {
    await tester.binding.setSurfaceSize(const Size(320, 1200));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          profileProvider(7).overrideWith(
            (ref) async => UserProfileDetails.fromJson(_profileJson),
          ),
          groupSharePreviewProvider(9).overrideWith(
            (ref) async => GroupSharePreview.fromJson({
              'name': 'Taxperia',
              'description': 'Oyun ve sohbet',
              'memberCount': 128,
              'onlineCount': 24,
              'isShareable': true,
              'isMember': false,
            }),
          ),
        ],
        child: MaterialApp(
          theme: AppTheme.themed(AppTheme.darkPalette),
          home: const Scaffold(
            body: SingleChildScrollView(
              child: Column(
                children: [
                  SharedProfileCard({
                    'kind': 'contact',
                    'userId': 7,
                    'username': 'ayse',
                  }),
                  SharedProfileCard({
                    'kind': 'group',
                    'groupId': 9,
                    'name': 'Eski ad',
                    'memberCount': 3,
                  }),
                ],
              ),
            ),
          ),
        ),
      ),
    );
    expect(find.text('3 üye'), findsOneWidget);
    await tester.pumpAndSettle();
    expect(find.text('Merhaba dünya'), findsOneWidget);
    expect(find.text('Arkadaş ekle'), findsOneWidget);
    expect(find.text('Taxperia'), findsOneWidget);
    expect(find.text('128 üye'), findsOneWidget);
    expect(find.text('24 çevrimiçi'), findsOneWidget);
    expect(find.text('Gruba katıl'), findsOneWidget);

    await tester.ensureVisible(find.text('Grubu görüntüle'));
    await tester.tap(find.text('Grubu görüntüle'));
    await tester.pumpAndSettle();
    expect(find.text('Kapat'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('mini profil: roller ve bot', (tester) async {
    await tester.binding.setSurfaceSize(const Size(320, 1400));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final bot = UserProfileDetails.fromJson({
      'id': 9,
      'username': 'taxperiabot',
      'displayName': 'Taxperia',
      'isBot': true,
      'isVerified': true,
    });
    expect(bot.isVerified, isFalse);
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: AppTheme.themed(AppTheme.darkPalette),
          home: Scaffold(
            body: SingleChildScrollView(
              child: Column(
                children: [
                  MiniProfileCard(
                    user: UserProfileDetails.fromJson(_profileJson),
                    roles: [
                      ServerRole(id: 1, name: 'Moderatör', color: '#e74c3c'),
                      ServerRole(id: 2, name: 'Çok uzun bir rol adı ' * 4),
                    ],
                  ),
                  MiniProfileCard(
                    user: bot,
                    serverUser: ServerUser(
                      id: 9,
                      username: 'taxperiabot',
                      displayName: 'Kanka Bot',
                      isBot: true,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
    expect(find.text('ROLLER'), findsOneWidget);
    expect(find.text('Moderatör'), findsOneWidget);
    expect(find.text('Kanka Bot'), findsOneWidget);
    expect(find.byTooltip('Onaylanmış bot'), findsOneWidget);
    // Bota mesaj atılamaz; tek düğme gerçek kullanıcınınki.
    expect(find.text('Mesaj gönder'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('yalnızca emoji olan mesaj büyük gösterilir', (tester) async {
    Future<double> width(String text) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.themed(AppTheme.darkPalette),
          home: Scaffold(
            body: MessageText(
              text,
              style: const TextStyle(fontSize: 15),
              emojis: const {'hayalet': '/media/h.png'},
            ),
          ),
        ),
      );
      return tester.widget<Image>(find.byType(Image).first).width!;
    }

    expect(await width(':hayalet:'), 52);
    expect(await width(':hayalet: 🎉 :hayalet:'), 52);
    expect(await width('selam :hayalet:'), 30);
    expect(await width(':hayalet: 5'), 30);
    expect(await width(':hayalet: :yok:'), 30);
  });

  testWidgets('bot özelliği özelleştirme ekranı', (tester) async {
    await tester.binding.setSurfaceSize(const Size(320, 1600));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final bot = ServerBot.fromJson({
      'enabled': true,
      'premium': false,
      'name': 'Taxperia',
      'commandLimit': 3,
      'features': [
        {
          'key': 'spamGuard',
          'group': 'Koruma',
          'title': 'Spam Koruması',
          'description': 'Açıklama',
          'fields': [
            {
              'key': 'messages',
              'type': 'number',
              'label': 'En fazla mesaj',
              'max': 30,
            },
            {
              'key': 'punishment',
              'type': 'select',
              'label': 'Ceza',
              'options': [
                ['block', 'Yalnızca mesajı engelle'],
                ['timeout', 'Zaman aşımı uygula'],
              ],
            },
            {
              'key': 'timeoutMinutes',
              'type': 'select',
              'label': 'Zaman aşımı süresi',
              'options': [
                [5, '5 dakika'],
              ],
              'showIf': {
                'key': 'punishment',
                'values': ['timeout'],
              },
            },
            {'key': 'exemptRoles', 'type': 'roles', 'label': 'Muaf roller'},
            {'key': 'list', 'type': 'commands', 'label': 'Özel komutlar'},
            {'key': 'yeni', 'type': 'bilinmeyen', 'label': 'Gelecek'},
          ],
        },
        {
          'key': 'log',
          'group': 'Koruma',
          'title': 'Kayıt',
          'needs': 'channelId',
        },
      ],
      'settings': {
        'spamGuard': {
          'enabled': true,
          'messages': 5,
          'punishment': 'block',
          'timeoutMinutes': 5,
          'exemptRoles': <int>[],
          'list': [
            {'name': 'a', 'reply': 'b'},
          ],
        },
        'log': {'enabled': true, 'channelId': null},
      },
    });
    expect(bot.isOn(bot.features.first), isTrue);
    expect(bot.isMissing(bot.features.first), isFalse);
    expect(bot.isMissing(bot.features.last), isTrue);
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.themed(AppTheme.darkPalette),
        home: BotFeatureScreen(
          server: CommunityServer.fromJson({
            'id': 1,
            'name': 'Deneme',
            'roles': [
              {'id': 3, 'name': 'Muaf', 'color': '#e74c3c'},
            ],
          }),
          bot: bot,
          feature: bot.features.first,
        ),
      ),
    );
    expect(find.text('Gelecek'), findsNothing);
    expect(find.text('Zaman aşımı süresi'), findsNothing);
    await tester.tap(find.text('Yalnızca mesajı engelle'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Zaman aşımı uygula').last);
    await tester.pumpAndSettle();
    expect(find.text('Zaman aşımı süresi'), findsOneWidget);
    await tester.tap(find.text('Muaf'));
    await tester.tap(find.text('Komut ekle'));
    await tester.pumpAndSettle();
    expect(find.text('Komut adı'), findsNWidgets(2));
    await tester.tap(find.byTooltip('Komutu sil').first);
    await tester.pumpAndSettle();
    expect(find.text('Komut adı'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('yönetici kural formu', (tester) async {
    await tester.binding.setSurfaceSize(const Size(320, 1400));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    Map<String, dynamic>? saved;
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.themed(AppTheme.darkPalette),
        home: Scaffold(
          body: RuleForm(
            data: const {
              'sections': [
                {
                  'title': 'Durum',
                  'fields': [
                    {'key': 'frozen', 'type': 'toggle', 'label': 'Dondur'},
                    {
                      'key': 'reason',
                      'type': 'text',
                      'label': 'Sebep',
                      'max': 200,
                      'showIf': {
                        'key': 'frozen',
                        'values': [true],
                      },
                    },
                  ],
                },
                {
                  'title': 'Sınırlar',
                  'fields': [
                    {
                      'key': 'maxMembers',
                      'type': 'number',
                      'label': 'En fazla üye',
                      'nullable': true,
                    },
                  ],
                },
              ],
              'values': {'frozen': false, 'reason': '', 'maxMembers': null},
              'inherited': {'maxMembers': 0},
            },
            onSave: (values) async => saved = values,
          ),
        ),
      ),
    );
    expect(find.text('Sebep'), findsNothing);
    await tester.tap(find.text('Dondur'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).first, 'inceleme');
    await tester.tap(find.text('Kaydet'));
    await tester.pumpAndSettle();
    expect(saved, {'frozen': true, 'reason': 'inceleme', 'maxMembers': null});
    await tester.enterText(find.byType(TextField).last, '250');
    await tester.tap(find.text('Kaydet'));
    await tester.pumpAndSettle();
    expect(saved!['maxMembers'], 250);
    expect(tester.takeException(), isNull);
  });

  testWidgets('rozet düzenleyici nadirlik seçtirir', (tester) async {
    await tester.binding.setSurfaceSize(const Size(320, 1400));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.themed(AppTheme.darkPalette),
        home: const BadgeEditorScreen(
          rarities: [
            BadgeRarity('common', 'Yaygın', '#9aa4b2'),
            BadgeRarity('legendary', 'Efsanevi', '#f0a83a'),
          ],
        ),
      ),
    );
    await tester.tap(find.text('Efsanevi'));
    await tester.pumpAndSettle();
    expect(
      tester
          .widget<ChoiceChip>(find.widgetWithText(ChoiceChip, 'Efsanevi'))
          .selected,
      isTrue,
    );
    await tester.tap(find.widgetWithText(FilledButton, 'Rozeti oluştur'));
    await tester.pumpAndSettle();
    expect(find.text('Önce rozet resmini yükle'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  test('rozet nadirliği ve onaylı sunucu okunur', () {
    final badge = ProfileBadge.fromJson({
      'name': 'İlk',
      'description': 'a',
      'rarityLabel': 'Nadir',
      'rarityColor': '#4c9bf5',
    });
    expect(badge.tooltip, 'İlk — Nadir — a');
    final server = CommunityServer.fromJson({
      'id': 1,
      'name': 'S',
      'verified': true,
      'frozenText': 'Donduruldu',
      'maxEmojis': 0,
    });
    expect(server.verified, isTrue);
    expect(server.frozenText, 'Donduruldu');
    expect(server.maxEmojis, 0);
  });
}
