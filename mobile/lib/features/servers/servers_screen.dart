import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/app_nav.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../calls/call_room_screen.dart';
import '../profile/mini_profile.dart';
import '../users/user_repository.dart';
import 'server_channel_screen.dart';
import 'server_feature_sheets.dart';
import 'server_message_extras.dart';
import 'server_models.dart';
import 'server_settings_screen.dart';
import 'server_sheets.dart';
import 'server_store.dart';
import 'server_voice.dart';
import 'server_widgets.dart';

/// Sol rayda sunucular, sağda açık sunucunun kanalları.
class ServersScreen extends ConsumerStatefulWidget {
  const ServersScreen({super.key});

  @override
  ConsumerState<ServersScreen> createState() => _ServersScreenState();
}

class _ServersScreenState extends ConsumerState<ServersScreen> {
  @override
  void initState() {
    super.initState();
    Future.microtask(() async {
      final store = ref.read(serverStoreProvider);
      await store.loadServers();
      // İlk açılışta boş sayfa yerine ilk sunucu görünsün.
      if (store.active == null && !store.opening && store.servers.isNotEmpty) {
        await store.open(store.servers.first.id);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final store = ref.watch(serverStoreProvider);
    return Scaffold(
      backgroundColor: colors.background,
      body: SafeArea(
        bottom: false,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _ServerRail(store: store),
            Expanded(
              child: ClipRRect(
                borderRadius: const BorderRadius.only(
                  topLeft: Radius.circular(14),
                ),
                child: Material(
                  color: colors.sidebar,
                  child: Column(
                    children: [
                      Expanded(child: _content(store)),
                      const VoiceBar(),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _content(ServerStore store) {
    final server = store.active;
    if (server != null) return _ChannelPane(server: server);
    if (store.openError != null || store.listError != null) {
      return TaxEmptyState(
        icon: Icons.cloud_off_outlined,
        title: 'Yüklenemedi',
        subtitle: store.openError ?? store.listError!,
        action: OutlinedButton.icon(
          onPressed: store.loadServers,
          icon: const Icon(Icons.refresh),
          label: const Text('Tekrar dene'),
        ),
      );
    }
    if (store.opening || (store.loading && store.servers.isEmpty)) {
      return const Center(child: CircularProgressIndicator());
    }
    return SingleChildScrollView(
      child: TaxEmptyState(
        icon: Icons.dns_outlined,
        title: store.servers.isEmpty ? 'Henüz sunucun yok' : 'Bir sunucu seç',
        subtitle: 'Kendi topluluğunu kur ya da bir davet bağlantısıyla katıl.',
        action: Column(
          children: [
            FilledButton.icon(
              onPressed: showCreateServerSheet,
              icon: const Icon(Icons.add),
              label: const Text('Sunucu oluştur'),
            ),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: showJoinServerSheet,
              icon: const Icon(Icons.link),
              label: const Text('Davetle katıl'),
            ),
          ],
        ),
      ),
    );
  }
}

class _ServerRail extends StatelessWidget {
  const _ServerRail({required this.store});

  final ServerStore store;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;

    Widget action(IconData icon, String tooltip, VoidCallback onTap) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Center(
        child: IconButton(
          tooltip: tooltip,
          onPressed: onTap,
          icon: Icon(icon, color: colors.primary),
          style: IconButton.styleFrom(
            backgroundColor: colors.card,
            fixedSize: const Size(48, 48),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
            ),
          ),
        ),
      ),
    );

    return SizedBox(
      width: 72,
      child: ListView(
        padding: const EdgeInsets.symmetric(vertical: 10),
        children: [
          for (final server in store.servers)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Stack(
                alignment: Alignment.center,
                children: [
                  if (store.active?.id == server.id ||
                      (server.unread > 0 && !server.notifications.muted))
                    Align(
                      alignment: Alignment.centerLeft,
                      child: Container(
                        width: 4,
                        height: store.active?.id == server.id ? 40 : 8,
                        decoration: BoxDecoration(
                          color: colors.text,
                          borderRadius: const BorderRadius.horizontal(
                            right: Radius.circular(4),
                          ),
                        ),
                      ),
                    ),
                  Tooltip(
                    message: server.name,
                    child: Semantics(
                      button: true,
                      label: server.name,
                      child: GestureDetector(
                        onTap: () => store.open(server.id),
                        child: ServerIcon(
                          name: server.name,
                          iconUrl: server.iconUrl,
                          active: store.active?.id == server.id,
                        ),
                      ),
                    ),
                  ),
                  if (server.mentions > 0)
                    Positioned(
                      right: 8,
                      bottom: -2,
                      child: IgnorePointer(
                        child: MentionBadge(server.mentions),
                      ),
                    ),
                ],
              ),
            ),
          action(Icons.add, 'Sunucu oluştur', showCreateServerSheet),
          action(Icons.link, 'Davetle katıl', showJoinServerSheet),
        ],
      ),
    );
  }
}

class _ChannelPane extends ConsumerWidget {
  const _ChannelPane({required this.server});

  final CommunityServer server;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final store = ref.watch(serverStoreProvider);
    final categoryIds = server.categories.map((c) => c.id).toSet();
    final loose = server.channels
        .where((c) => !categoryIds.contains(c.categoryId))
        .toList();
    List<ServerChannel> ofCategory(int id) {
      final list = server.channels.where((c) => c.categoryId == id).toList();
      return [
        ...list.where((c) => !c.isVoice),
        ...list.where((c) => c.isVoice),
      ];
    }

    return Column(
      children: [
        _ServerHeader(server: server),
        Expanded(
          child: RefreshIndicator(
            onRefresh: store.refresh,
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(8, 0, 8, 16),
              children: [
                _CategoryBlock(
                  server: server,
                  collapseKey: 'text',
                  title: 'METİN KANALLARI',
                  channels: loose.where((c) => !c.isVoice).toList(),
                  empty: 'Metin kanalı yok',
                ),
                _CategoryBlock(
                  server: server,
                  collapseKey: 'voice',
                  title: 'SES KANALLARI',
                  type: 'voice',
                  channels: loose.where((c) => c.isVoice).toList(),
                  empty: 'Ses kanalı yok',
                ),
                for (final category in server.categories)
                  _CategoryBlock(
                    server: server,
                    collapseKey: 'cat-${category.id}',
                    title: category.name,
                    category: category,
                    channels: ofCategory(category.id),
                    empty: 'Bu kategoride kanal yok',
                  ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _ServerHeader extends StatelessWidget {
  const _ServerHeader({required this.server});

  final CommunityServer server;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Container(
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: colors.hairline)),
      ),
      child: Row(
        children: [
          Expanded(
            child: InkWell(
              onTap: () => _showServerMenu(context, server),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 16, 8, 16),
                child: Row(
                  children: [
                    Flexible(
                      child: Text(
                        server.name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                    if (server.verified) const VerifiedServerBadge(),
                    Icon(Icons.expand_more, color: colors.textMuted),
                  ],
                ),
              ),
            ),
          ),
          IconButton(
            tooltip: 'Üyeler',
            onPressed: () => pushPage(const ServerMembersScreen()),
            icon: Icon(Icons.people_outline, color: colors.textMuted),
          ),
        ],
      ),
    );
  }
}

Future<void> _runServerAction(
  CommunityServer server, {
  required bool delete,
}) async {
  final ok = await confirmAction(
    appContext,
    title: delete
        ? '${server.name} sunucusunu sil'
        : '${server.name} sunucusundan ayrıl',
    message: delete
        ? 'Sunucu tüm kanalları ve mesajlarıyla birlikte kalıcı olarak '
              'silinecek. Bu işlem geri alınamaz.'
        : 'Bu sunucudan ayrılmak istediğine emin misin? Tekrar katılmak için '
              'davet gerekir.',
    confirmLabel: delete ? 'Sunucuyu sil' : 'Sunucudan ayrıl',
  );
  if (!ok) return;
  final store = appContainer.read(serverStoreProvider);
  try {
    if (delete) {
      await store.repository.delete(server.id);
    } else {
      await store.repository.leave(server.id);
    }
    final voice = appContainer.read(serverVoiceProvider);
    if (voice.serverId == server.id) await voice.leave();
    store.removeLocally(server.id);
  } catch (error) {
    toast(apiErrorMessage(error));
  }
}

void _showServerMenu(BuildContext context, CommunityServer server) {
  showMenuSheet(context, [
    if (server.can('createInvite'))
      MenuRow(
        icon: Icons.person_add_alt,
        label: 'İnsanları davet et',
        onTap: () => showInviteSheet(server),
      ),
    MenuRow(
      icon: Icons.notifications_none,
      label: 'Bildirim ayarları',
      onTap: () => showNotificationSheet(server),
    ),
    MenuRow(
      icon: Icons.face_outlined,
      label: 'Sunucu profilini düzenle',
      onTap: () => showServerProfileSheet(server),
    ),
    if (server.canOpenSettings)
      MenuRow(
        icon: Icons.settings_outlined,
        label: 'Sunucu ayarları',
        onTap: () => pushPage(const ServerSettingsScreen()),
      ),
    if (server.can('manageChannels')) ...[
      MenuRow(
        icon: Icons.add_circle_outline,
        label: 'Kanal oluştur',
        onTap: () => showChannelSheet(server),
      ),
      MenuRow(
        icon: Icons.create_new_folder_outlined,
        label: 'Kategori oluştur',
        onTap: () => showCategorySheet(server),
      ),
    ],
    MenuRow(
      icon: Icons.info_outline,
      label: 'Sunucu bilgisi',
      onTap: () => _showServerInfo(server),
    ),
    const Divider(height: 12),
    MenuRow(
      icon: Icons.copy,
      label: 'Sunucu kimliğini kopyala',
      onTap: () => copyText(server.id, 'Sunucu kimliği'),
    ),
    const Divider(height: 12),
    if (server.isOwner)
      MenuRow(
        icon: Icons.delete_outline,
        label: 'Sunucuyu sil',
        danger: true,
        onTap: () => _runServerAction(server, delete: true),
      )
    else
      MenuRow(
        icon: Icons.logout,
        label: 'Sunucudan ayrıl',
        danger: true,
        onTap: () => _runServerAction(server, delete: false),
      ),
  ]);
}

void _showServerInfo(CommunityServer server) {
  final owner = server.members.where((m) => m.isOwner).firstOrNull;
  showFormSheet<void>(appContext, (context) {
    final colors = context.colors;
    Widget stat(int value, String label) => Expanded(
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: colors.card,
          borderRadius: BorderRadius.circular(10),
        ),
        child: Column(
          children: [
            Text(
              '$value',
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
            ),
            Text(label, style: TextStyle(color: colors.textMuted)),
          ],
        ),
      ),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Center(
          child: ServerIcon(
            name: server.name,
            iconUrl: server.iconUrl,
            size: 72,
          ),
        ),
        const SizedBox(height: 10),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Flexible(
              child: Text(
                server.name,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: 19,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ),
            if (server.verified) const VerifiedServerBadge(size: 19),
          ],
        ),
        if (owner != null)
          Text(
            'Sahibi: ${owner.user.displayName}',
            textAlign: TextAlign.center,
            style: TextStyle(color: colors.textMuted),
          ),
        const SizedBox(height: 16),
        Row(
          children: [
            stat(server.members.length, 'Üye'),
            const SizedBox(width: 10),
            stat(server.channels.length, 'Kanal'),
          ],
        ),
        const SizedBox(height: 16),
        const Kicker('OLUŞTURULMA'),
        Text(
          server.createdAt == null ? '—' : formatLongDate(server.createdAt!),
        ),
        const SizedBox(height: 12),
        const Kicker('ROLÜN'),
        Text(
          server.isOwner
              ? 'Sunucu sahibi'
              : server
                        .rolesOf(
                          server.member(
                            appContainer.read(serverStoreProvider).ownUserId,
                          ),
                        )
                        .firstOrNull
                        ?.name ??
                    'Üye',
        ),
      ],
    );
  });
}

class _CategoryBlock extends ConsumerWidget {
  const _CategoryBlock({
    required this.server,
    required this.collapseKey,
    required this.title,
    required this.channels,
    required this.empty,
    this.type = 'text',
    this.category,
  });

  final CommunityServer server;
  final String collapseKey;
  final String title;
  final List<ServerChannel> channels;
  final String empty;
  final String type;
  final ServerCategory? category;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = context.colors;
    final store = ref.watch(serverStoreProvider);
    final collapsed = store.isCollapsed(collapseKey);
    // Kapalı kategoride dolu ses odaları ve okunmamış kanallar yine görünür.
    final visible = collapsed
        ? channels
              .where(
                (c) =>
                    (server.voicePresence[c.id]?.isNotEmpty ?? false) ||
                    (c.unread > 0 && !server.isMuted(c)) ||
                    c.mentions > 0,
              )
              .toList()
        : channels;
    final manage = server.can('manageChannels');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 10),
          child: Row(
            children: [
              Expanded(
                child: InkWell(
                  borderRadius: BorderRadius.circular(6),
                  onTap: () => store.toggleCollapsed(collapseKey),
                  onLongPress: category != null && manage
                      ? () => _showCategoryMenu(context, server, category!)
                      : null,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 10),
                    child: Row(
                      children: [
                        AnimatedRotation(
                          turns: collapsed ? -0.25 : 0,
                          duration: const Duration(milliseconds: 150),
                          child: Icon(
                            Icons.expand_more,
                            size: 16,
                            color: colors.textFaint,
                          ),
                        ),
                        const SizedBox(width: 4),
                        Expanded(
                          child: Text(
                            title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: colors.textFaint,
                              fontSize: 11.5,
                              fontWeight: FontWeight.w700,
                              letterSpacing: 0.5,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              if (manage)
                IconButton(
                  tooltip: 'Kanal oluştur',
                  visualDensity: VisualDensity.compact,
                  onPressed: () => showChannelSheet(
                    server,
                    type: type,
                    categoryId: category?.id,
                  ),
                  icon: Icon(Icons.add, size: 18, color: colors.textFaint),
                ),
            ],
          ),
        ),
        if (visible.isEmpty && !collapsed)
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 4, 12, 8),
            child: Text(
              empty,
              style: TextStyle(color: colors.textFaint, fontSize: 13),
            ),
          ),
        for (final channel in visible)
          _ChannelRow(server: server, channel: channel),
      ],
    );
  }
}

void _showCategoryMenu(
  BuildContext context,
  CommunityServer server,
  ServerCategory category,
) {
  showMenuSheet(context, [
    MenuRow(
      icon: Icons.edit_outlined,
      label: 'Kategoriyi düzenle',
      onTap: () => showCategorySheet(server, category: category),
    ),
    MenuRow(
      icon: Icons.add_circle_outline,
      label: 'Kanal oluştur',
      onTap: () => showChannelSheet(server, categoryId: category.id),
    ),
    const Divider(height: 12),
    MenuRow(
      icon: Icons.delete_outline,
      label: 'Kategoriyi sil',
      danger: true,
      onTap: () async {
        final ok = await confirmAction(
          appContext,
          title: 'Kategoriyi sil',
          message:
              '${category.name} kategorisi silinecek. İçindeki kanallar '
              'silinmez, kategorisiz kalır.',
          confirmLabel: 'Kategoriyi sil',
        );
        if (!ok) return;
        final store = appContainer.read(serverStoreProvider);
        try {
          await store.repository.deleteCategory(server.id, category.id);
          await store.refresh();
        } catch (error) {
          toast(apiErrorMessage(error, 'Kategori silinemedi'));
        }
      },
    ),
  ]);
}

class _ChannelRow extends ConsumerWidget {
  const _ChannelRow({required this.server, required this.channel});

  final CommunityServer server;
  final ServerChannel channel;

  void _open() => pushPage(
    channel.isVoice
        ? ServerVoiceScreen(channelId: channel.id)
        : ServerChannelScreen(channelId: channel.id),
  );

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = context.colors;
    final voice = ref.watch(serverVoiceProvider);
    final joined = voice.channelId == channel.id;
    final people = server.voicePresence[channel.id] ?? const <VoicePerson>[];
    final muted = !channel.isVoice && server.isMuted(channel);
    final unread = channel.unread > 0 && !muted;
    final full = channel.userLimit > 0 && people.length >= channel.userLimit;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Material(
          color: joined ? colors.card : Colors.transparent,
          borderRadius: BorderRadius.circular(6),
          child: InkWell(
            borderRadius: BorderRadius.circular(6),
            onTap: _open,
            onLongPress: () => _showChannelMenu(context, joined),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 11),
              child: Row(
                children: [
                  Icon(
                    channel.isVoice ? Icons.volume_up_outlined : Icons.tag,
                    size: 20,
                    color: colors.textFaint,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      channel.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: joined || unread
                            ? colors.text
                            : colors.textMuted.withValues(
                                alpha: muted ? 0.5 : 1,
                              ),
                        fontSize: 15.5,
                        fontWeight: unread ? FontWeight.w800 : FontWeight.w600,
                      ),
                    ),
                  ),
                  if (channel.isPrivate)
                    Padding(
                      padding: const EdgeInsets.only(left: 6),
                      child: Icon(
                        Icons.lock_outline,
                        size: 14,
                        color: colors.textFaint,
                        semanticLabel: 'Özel kanal',
                      ),
                    ),
                  if (channel.isVoice && channel.userLimit > 0)
                    Container(
                      margin: const EdgeInsets.only(left: 6),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 2,
                      ),
                      decoration: BoxDecoration(
                        color: colors.surface,
                        borderRadius: BorderRadius.circular(4),
                      ),
                      child: Text(
                        '${people.length}/${channel.userLimit}',
                        style: TextStyle(
                          color: full
                              ? const Color(0xFFF23F43)
                              : colors.textMuted,
                          fontSize: 11,
                        ),
                      ),
                    ),
                  if (channel.mentions > 0)
                    Padding(
                      padding: const EdgeInsets.only(left: 6),
                      child: MentionBadge(channel.mentions),
                    ),
                ],
              ),
            ),
          ),
        ),
        for (final person in people)
          _VoicePersonRow(
            person: person,
            speaking: joined && voice.speaking.contains(person.id),
          ),
      ],
    );
  }

  void _showChannelMenu(BuildContext context, bool joined) {
    final manage = server.can('manageChannels');
    final voice = appContainer.read(serverVoiceProvider);
    showMenuSheet(context, [
      if (channel.isVoice)
        MenuRow(
          icon: joined ? Icons.call_end : Icons.call,
          label: joined ? 'Kanaldan ayrıl' : 'Kanala katıl',
          onTap: () {
            if (joined) {
              voice.leave();
            } else {
              _open();
              voice.join(server, channel);
            }
          },
        )
      else
        MenuRow(icon: Icons.tag, label: 'Kanalı aç', onTap: _open),
      if (!channel.isVoice)
        MenuRow(
          icon: Icons.done_all,
          label: 'Okundu olarak işaretle',
          onTap: () =>
              appContainer.read(serverStoreProvider).markRead(channel.id),
        ),
      if (manage) ...[
        MenuRow(
          icon: Icons.edit_outlined,
          label: 'Kanalı düzenle',
          onTap: () => showChannelSheet(server, channel: channel),
        ),
        MenuRow(
          icon: Icons.add_circle_outline,
          label: 'Kanal oluştur',
          onTap: () => showChannelSheet(
            server,
            type: channel.type,
            categoryId: channel.categoryId,
          ),
        ),
        MenuRow(
          icon: Icons.create_new_folder_outlined,
          label: 'Kategori oluştur',
          onTap: () => showCategorySheet(server),
        ),
      ],
      MenuRow(
        icon: Icons.copy,
        label: 'Kanal kimliğini kopyala',
        onTap: () => copyText(channel.id, 'Kanal kimliği'),
      ),
      if (manage) ...[
        const Divider(height: 12),
        MenuRow(
          icon: Icons.delete_outline,
          label: 'Kanalı sil',
          danger: true,
          onTap: () => _delete(joined),
        ),
      ],
    ]);
  }

  Future<void> _delete(bool joined) async {
    final ok = await confirmAction(
      appContext,
      title: 'Kanalı sil',
      message:
          '${channel.isVoice ? '' : '#'}${channel.name} kanalı ve içindeki tüm '
          'mesajlar silinecek. Bu işlem geri alınamaz.',
      confirmLabel: 'Kanalı sil',
    );
    if (!ok) return;
    final store = appContainer.read(serverStoreProvider);
    try {
      await store.repository.deleteChannel(server.id, channel.id);
      if (joined) await appContainer.read(serverVoiceProvider).leave();
      await store.refresh();
    } catch (error) {
      toast(apiErrorMessage(error, 'Kanal silinemedi'));
    }
  }
}

class _VoicePersonRow extends StatelessWidget {
  const _VoicePersonRow({required this.person, required this.speaking});

  final VoicePerson person;
  final bool speaking;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return InkWell(
      onTap: () => showMiniProfile(person.id, inServer: true),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(36, 4, 10, 4),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(2),
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                border: Border.all(
                  width: 2,
                  color: speaking
                      ? const Color(0xFF23A55A)
                      : Colors.transparent,
                ),
              ),
              child: TaxAvatar(
                name: person.displayName,
                avatarUrl: person.avatarUrl,
                radius: 11,
              ),
            ),
            const SizedBox(width: 6),
            Expanded(
              child: Text(
                person.displayName,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(color: colors.textMuted, fontSize: 13.5),
              ),
            ),
            if (person.isStreaming) const LiveTag(label: 'CANLI'),
            if (person.isVideoOn)
              Padding(
                padding: const EdgeInsets.only(left: 5),
                child: Icon(
                  Icons.videocam,
                  size: 15,
                  color: colors.textFaint,
                  semanticLabel: 'Kamera açık',
                ),
              ),
            if (person.isMuted)
              Padding(
                padding: const EdgeInsets.only(left: 5),
                child: Icon(
                  Icons.mic_off,
                  size: 15,
                  color: colors.textFaint,
                  semanticLabel: 'Mikrofon kapalı',
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class ServerMembersScreen extends ConsumerWidget {
  const ServerMembersScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final server = ref.watch(serverStoreProvider).active;
    return Scaffold(
      backgroundColor: context.colors.sidebar,
      appBar: AppBar(
        title: Text('Üyeler — ${server?.members.length ?? 0}'),
        actions: [
          if (server?.can('createInvite') ?? false)
            IconButton(
              tooltip: 'İnsanları davet et',
              onPressed: () => showInviteSheet(server!),
              icon: const Icon(Icons.person_add_alt),
            ),
        ],
      ),
      body: const SafeArea(child: ServerMemberList()),
    );
  }
}
