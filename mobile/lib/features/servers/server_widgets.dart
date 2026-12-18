import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../profile/badge_icon.dart';
import '../profile/mini_profile.dart';
import '../profile/profile_actions.dart';
import '../users/user_repository.dart';
import '../../core/app_nav.dart';
import 'server_feature_sheets.dart';
import 'server_models.dart';
import 'server_store.dart';

String serverInitials(String name) {
  final words = name.trim().split(RegExp(r'\s+'));
  final letters = words.length > 1
      ? '${words[0].characters.first}${words[1].characters.first}'
      : words.first.characters.take(2).toString();
  return letters.isEmpty ? '?' : letters.toUpperCase();
}

class ServerIcon extends StatelessWidget {
  const ServerIcon({
    super.key,
    required this.name,
    this.iconUrl,
    this.size = 48,
    this.active = false,
    this.color,
  });

  final String name;
  final String? iconUrl;
  final double size;
  final bool active;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final url = mediaUrl(iconUrl);
    final filled = active || color != null;
    final label = Text(
      serverInitials(name),
      style: TextStyle(
        color: filled ? Colors.white : colors.text,
        fontSize: size * 0.32,
        fontWeight: FontWeight.w700,
      ),
    );
    return AnimatedContainer(
      duration: const Duration(milliseconds: 150),
      width: size,
      height: size,
      alignment: Alignment.center,
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: color ?? (active ? colors.primary : colors.card),
        borderRadius: BorderRadius.circular(size * (active ? 0.25 : 0.333)),
      ),
      child: url.isEmpty
          ? label
          : Image.network(
              url,
              width: size,
              height: size,
              fit: BoxFit.cover,
              errorBuilder: (_, _, _) => label,
            ),
    );
  }
}

/// Yönetimin onayladığı sunucuların adının yanındaki rozet.
class VerifiedServerBadge extends StatelessWidget {
  const VerifiedServerBadge({super.key, this.size = 16});

  final double size;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(left: 5),
    child: Image.asset(
      'assets/images/badge-verified-bot.png',
      width: size,
      height: size,
      filterQuality: FilterQuality.medium,
      semanticLabel: 'Onaylı sunucu',
    ),
  );
}

class RoleDot extends StatelessWidget {
  const RoleDot(this.color, {super.key});

  final String color;

  @override
  Widget build(BuildContext context) => Container(
    width: 12,
    height: 12,
    decoration: BoxDecoration(
      color: parseHexColor(color) ?? const Color(0xFF99AAB5),
      shape: BoxShape.circle,
    ),
  );
}

/// Çevrimiçi / Çevrimdışı gruplu üye listesi.
class ServerMemberList extends ConsumerWidget {
  const ServerMemberList({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final store = ref.watch(serverStoreProvider);
    final server = store.active;
    final ownStatus = ref.watch(
      authControllerProvider.select((state) => state.user?.status),
    );
    if (server == null) return const SizedBox.shrink();
    final colors = context.colors;
    final members = [...server.members]
      ..sort(
        (a, b) => a.user.displayName.toLowerCase().compareTo(
          b.user.displayName.toLowerCase(),
        ),
      );
    final online = members.where((m) => store.isOnline(m, ownStatus)).toList();
    final offline = members
        .where((m) => !store.isOnline(m, ownStatus))
        .toList();

    Widget header(String text) => Padding(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 6),
      child: Kicker(text),
    );

    Widget row(ServerMember member, bool isOnline) {
      final color = parseHexColor(server.colorOf(member));
      final topRole = server.rolesOf(member).firstOrNull;
      final status = member.user.id == store.ownUserId
          ? ownStatus ?? 'online'
          : member.user.status;
      return Opacity(
        opacity: isOnline ? 1 : 0.5,
        child: ListTile(
          dense: true,
          leading: TaxAvatar(
            name: member.user.displayName,
            avatarUrl: member.user.avatarUrl,
            status: isOnline ? status : null,
            radius: 18,
          ),
          title: Row(
            children: [
              Flexible(
                child: Text(
                  member.user.displayName,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: isOnline ? color ?? colors.text : colors.text,
                    fontSize: 15,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              if (member.user.isBot) const BotBadge(),
              if (member.isOwner)
                const Padding(
                  padding: EdgeInsets.only(left: 5),
                  child: Icon(
                    Icons.workspace_premium,
                    size: 16,
                    color: Color(0xFFF0B232),
                    semanticLabel: 'Sunucu sahibi',
                  ),
                ),
              if (member.isTimedOut)
                Padding(
                  padding: const EdgeInsets.only(left: 5),
                  child: Icon(
                    Icons.timer_outlined,
                    size: 15,
                    color: colors.textMuted,
                    semanticLabel: 'Zaman aşımında',
                  ),
                ),
            ],
          ),
          subtitle: Text(
            member.isOwner
                ? 'Sunucu sahibi'
                : topRole?.name ?? '@${member.user.username}',
            style: TextStyle(color: colors.textFaint, fontSize: 12),
          ),
          onTap: () => showMiniProfile(member.user.id, inServer: true),
          onLongPress: () => showMemberMenu(context, member),
        ),
      );
    }

    return ListView.builder(
      padding: const EdgeInsets.only(bottom: 16),
      itemCount: online.length + offline.length + 2,
      itemBuilder: (context, index) {
        if (index == 0) return header('ÇEVRİMİÇİ — ${online.length}');
        if (index <= online.length) return row(online[index - 1], true);
        if (index == online.length + 1) {
          return offline.isEmpty
              ? const SizedBox.shrink()
              : header('ÇEVRİMDIŞI — ${offline.length}');
        }
        return row(offline[index - online.length - 2], false);
      },
    );
  }
}

/// Uzun basınca açılan üye menüsü: profil, mesaj, roller, sunucudan atma.
Future<void> showMemberMenu(BuildContext context, ServerMember member) {
  final store = appContainer.read(serverStoreProvider);
  final server = store.active;
  if (server == null) return Future.value();
  final self = member.user.id == store.ownUserId;
  return showMenuSheet(context, [
    MenuRow(
      icon: Icons.person_outline,
      label: 'Profil',
      onTap: () => showMiniProfile(member.user.id, inServer: true),
    ),
    if (!self && !member.user.isBot)
      MenuRow(
        icon: Icons.chat_bubble_outline,
        label: 'Mesaj gönder',
        onTap: () => openDirectMessage(member.user.id),
      ),
    if (server.can('manageRoles') && server.roles.isNotEmpty && !member.isOwner)
      MenuRow(
        icon: Icons.shield_outlined,
        label: 'Roller',
        onTap: () => showMemberRolesSheet(member.user.id),
      ),
    MenuRow(
      icon: Icons.badge_outlined,
      label: 'Kullanıcı kimliğini kopyala',
      onTap: () => copyText(member.user.id, 'Kullanıcı kimliği'),
    ),
    if (!self && !member.isOwner && !member.user.isBot) ...[
      if (const [
        'moderateMembers',
        'kickMembers',
        'banMembers',
      ].any(server.can))
        const Divider(height: 12),
      if (server.can('moderateMembers'))
        member.isTimedOut
            ? MenuRow(
                icon: Icons.timer_off_outlined,
                label: 'Zaman aşımını kaldır',
                onTap: () => removeTimeout(member),
              )
            : MenuRow(
                icon: Icons.timer_outlined,
                label: 'Zaman aşımı uygula',
                danger: true,
                onTap: () => showTimeoutSheet(member),
              ),
      if (server.can('kickMembers'))
        MenuRow(
          icon: Icons.person_remove_outlined,
          label: '${member.user.displayName} adlı üyeyi at',
          danger: true,
          onTap: () => kickMember(member),
        ),
      if (server.can('banMembers'))
        MenuRow(
          icon: Icons.gavel,
          label: 'Yasakla',
          danger: true,
          onTap: () => showBanSheet(member),
        ),
    ],
  ]);
}

Future<void> kickMember(ServerMember member) async {
  final store = appContainer.read(serverStoreProvider);
  final server = store.active;
  if (server == null) return;
  final ok = await confirmAction(
    appContext,
    title: '${member.user.displayName} adlı üyeyi at',
    message:
        'Bu üye sunucudan çıkarılacak. Yeni bir davetle tekrar katılabilir.',
    confirmLabel: 'Sunucudan at',
  );
  if (!ok) return;
  try {
    await store.repository.kick(server.id, member.user.id);
    await store.refresh();
  } catch (error) {
    toast(apiErrorMessage(error, 'Üye atılamadı'));
  }
}

Future<void> showMemberRolesSheet(int userId) => showModalBottomSheet<void>(
  context: appContext,
  showDragHandle: true,
  isScrollControlled: true,
  useSafeArea: true,
  builder: (_) => _MemberRoles(userId: userId),
);

class _MemberRoles extends ConsumerStatefulWidget {
  const _MemberRoles({required this.userId});

  final int userId;

  @override
  ConsumerState<_MemberRoles> createState() => _MemberRolesState();
}

class _MemberRolesState extends ConsumerState<_MemberRoles> {
  bool _busy = false;

  Future<void> _toggle(ServerMember member, ServerRole role, bool on) async {
    final store = ref.read(serverStoreProvider);
    setState(() => _busy = true);
    try {
      await store.repository.setMemberRoles(store.active!.id, widget.userId, [
        ...member.roleIds.where((id) => id != role.id),
        if (on) role.id,
      ]);
      await store.refresh();
    } catch (error) {
      toast(apiErrorMessage(error, 'Roller güncellenemedi'));
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final server = ref.watch(serverStoreProvider).active;
    final member = server?.member(widget.userId);
    if (server == null || member == null) {
      return const SizedBox(
        height: 120,
        child: Center(child: Text('Üye bulunamadı.')),
      );
    }
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            SheetTitle('Roller', subtitle: member.user.displayName),
            for (final role in server.roles)
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                secondary: RoleDot(role.color),
                title: Text(role.name),
                value: member.roleIds.contains(role.id),
                onChanged: _busy
                    ? null
                    : (value) => _toggle(member, role, value ?? false),
              ),
          ],
        ),
      ),
    );
  }
}
