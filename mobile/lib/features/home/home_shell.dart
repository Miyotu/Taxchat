import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme.dart';
import '../../core/ui.dart';
import '../chats/chat_list_screen.dart';
import '../friends/friends_screen.dart';
import '../settings/settings_screen.dart';
import '../calls/call_room_screen.dart';
import '../servers/server_store.dart';
import '../servers/servers_screen.dart';
import '../../core/providers.dart';
import '../../core/socket_service.dart';

enum HomeTab { chats, groups, servers, friends, settings }

final homeTabProvider = StateProvider<HomeTab>((ref) {
  // Çıkış yapılınca sonraki oturum sohbetlerden başlar.
  ref.watch(authControllerProvider.select((state) => state.user?.id));
  return HomeTab.chats;
});

class HomeShell extends ConsumerStatefulWidget {
  const HomeShell({super.key});

  @override
  ConsumerState<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends ConsumerState<HomeShell> {
  late final SocketService _socket;

  @override
  void initState() {
    super.initState();
    _socket = ref.read(socketServiceProvider)
      ..on('call:incoming', _onIncomingCall)
      ..connect();
  }

  void _onIncomingCall(dynamic data) {
    if (!mounted || data is! Map) return;
    final map = Map<String, dynamic>.from(data);
    final caller = map['caller'] is Map ? Map<String, dynamic>.from(map['caller']) : <String, dynamic>{};
    final callId = int.tryParse(map['callId']?.toString() ?? '');
    if (callId == null) return;
    final video = map['callType'] == 'video';
    showDialog(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) => AlertDialog(
        title: Text(video ? 'Görüntülü arama' : 'Sesli arama'),
        content: Text('${caller['displayName'] ?? caller['username'] ?? 'Bir kullanıcı'} arıyor'),
        actions: [
          TextButton(
            onPressed: () {
              ref.read(socketServiceProvider).emit('call:decline', {'callId': callId});
              Navigator.of(dialogContext).pop();
            },
            child: const Text('Reddet'),
          ),
          FilledButton.icon(
            onPressed: () {
              Navigator.of(dialogContext).pop();
              Navigator.of(context).push(MaterialPageRoute(
                builder: (_) => CallRoomScreen(
                  video: video,
                  callId: callId,
                  participantName: caller['displayName']?.toString() ?? caller['username']?.toString(),
                  participantAvatar: caller['avatarUrl']?.toString(),
                ),
              ));
            },
            icon: const Icon(Icons.call),
            label: const Text('Yanıtla'),
          ),
        ],
      ),
    );
  }

  @override
  void dispose() {
    _socket.off('call:incoming', _onIncomingCall);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final tab = ref.watch(homeTabProvider);
    final mentions = ref.watch(
      serverStoreProvider.select((store) => store.totalMentions),
    );
    Widget badge(IconData icon) => Badge(
      isLabelVisible: mentions > 0,
      backgroundColor: const Color(0xFFF23F43),
      label: Text(mentions > 99 ? '99+' : '$mentions'),
      child: Icon(icon),
    );
    // HomeTab sırasıyla aynı.
    final screens = <Widget>[
      const ChatListScreen(key: ValueKey('chats'), view: ChatListView.chats),
      const ChatListScreen(key: ValueKey('groups'), view: ChatListView.groups),
      const ServersScreen(),
      const FriendsScreen(),
      const SettingsScreen(),
    ];
    final destinations = <NavigationDestination>[
      const NavigationDestination(
        icon: Icon(Icons.chat_bubble_outline),
        selectedIcon: Icon(Icons.chat_bubble),
        label: 'Sohbet',
      ),
      const NavigationDestination(
        icon: Icon(Icons.groups_outlined),
        selectedIcon: Icon(Icons.groups),
        label: 'Gruplar',
      ),
      NavigationDestination(
        icon: badge(Icons.dns_outlined),
        selectedIcon: badge(Icons.dns),
        label: 'Sunucular',
      ),
      const NavigationDestination(
        icon: Icon(Icons.people_outline),
        selectedIcon: Icon(Icons.people),
        label: 'Arkadaş',
      ),
      const NavigationDestination(
        icon: Icon(Icons.settings_outlined),
        selectedIcon: Icon(Icons.settings),
        label: 'Ayar',
      ),
    ];

    return Scaffold(
      body: screens[tab.index],
      floatingActionButton: tab != HomeTab.friends
          ? null
          : FloatingActionButton(
              onPressed: () => _showQuickActions(context),
              child: const Icon(Icons.add),
            ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: tab.index,
        onDestinationSelected: (value) =>
            ref.read(homeTabProvider.notifier).state = HomeTab.values[value],
        destinations: destinations,
      ),
    );
  }

  void _showQuickActions(BuildContext context) {
    showModalBottomSheet(
      context: context,
      showDragHandle: true,
      builder: (context) {
        final colors = context.colors;
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 18),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const TaxChatMark(size: 38),
                const SizedBox(height: 12),
                TaxActionTile(
                  icon: Icons.person_add_alt_1,
                  title: 'Kişi ekle',
                  onTap: () {
                    Navigator.of(context).pop();
                    ChatListScreen.openAddFriend(context);
                  },
                ),
                TaxActionTile(
                  icon: Icons.group_add_outlined,
                  title: 'Grup oluştur',
                  onTap: () {
                    Navigator.of(context).pop();
                    ChatListScreen.openCreateGroup(context);
                  },
                ),
                TaxActionTile(
                  icon: Icons.chat_bubble_outline,
                  title: 'Yeni sohbet',
                  onTap: () {
                    Navigator.of(context).pop();
                    ChatListScreen.openNewChat(context);
                  },
                ),
                TaxActionTile(
                  icon: Icons.link,
                  title: 'Davet kodu',
                  subtitle: 'Gruba katıl',
                  trailing: Icon(Icons.chevron_right, color: colors.textFaint),
                  onTap: () {
                    Navigator.of(context).pop();
                    ChatListScreen.openJoinInvite(context);
                  },
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}
