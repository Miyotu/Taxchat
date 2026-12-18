import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../core/app_nav.dart';
import '../../core/message_text.dart';
import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../servers/server_store.dart';
import '../servers/server_widgets.dart';
import '../settings/settings_screen.dart';
import '../users/user_repository.dart';
import 'badge_icon.dart';
import 'mini_profile.dart';
import 'profile_actions.dart';

Future<void> openFullProfile(int userId) =>
    pushPage(FullProfileScreen(userId: userId));

/// profil tasarımı → vurgu rengi ve banner geçişi (chat.css `.pf-card`)
const _designs = <String, (Color, List<Color>)>{
  'aurora': (
    Color(0xFF8B5CF6),
    [Color(0xFF241A3D), Color(0xFF3B2A66), Color(0xFF5B3D8F)],
  ),
  'ember': (
    Color(0xFFF97316),
    [Color(0xFF2A1410), Color(0xFF5C2414), Color(0xFF9A3412)],
  ),
  'ocean': (
    Color(0xFF0EA5E9),
    [Color(0xFF0B1F33), Color(0xFF0E3A5C), Color(0xFF0369A1)],
  ),
  'graphite': (
    Color(0xFF94A3B8),
    [Color(0xFF18181B), Color(0xFF27272A), Color(0xFF3F3F46)],
  ),
};

String formatMinutes(int minutes) {
  if (minutes < 60) return '$minutes dk';
  final rest = minutes % 60;
  return rest == 0 ? '${minutes ~/ 60} sa' : '${minutes ~/ 60} sa $rest dk';
}

class FullProfileScreen extends ConsumerWidget {
  const FullProfileScreen({super.key, required this.userId});

  final int userId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final profile = ref.watch(profileProvider(userId));
    return profile.when(
      data: (user) => FullProfileView(user: user),
      loading: () => Scaffold(
        appBar: AppBar(),
        body: const Center(child: CircularProgressIndicator()),
      ),
      error: (error, _) => Scaffold(
        appBar: AppBar(),
        body: TaxEmptyState(
          icon: Icons.person_off_outlined,
          title: 'Profil yüklenemedi',
          subtitle: apiErrorMessage(error),
          action: OutlinedButton(
            onPressed: () => ref.invalidate(profileProvider(userId)),
            child: const Text('Tekrar dene'),
          ),
        ),
      ),
    );
  }
}

class FullProfileView extends ConsumerWidget {
  const FullProfileView({super.key, required this.user});

  final UserProfileDetails user;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = context.colors;
    final (accent, gradient) =
        _designs[user.profileDesign] ?? _designs['aurora']!;
    final developer = ref.watch(developerModeProvider);
    final muted = TextStyle(color: colors.textMuted, fontSize: 12);
    final tabs = <(String, Widget)>[
      ('Genel bakış', _Overview(user: user, accent: accent)),
      if (!user.isSelf) ...[
        ('Ortak arkadaşlar ${user.mutualFriendCount}', _Friends(user: user)),
        (
          'Ortak sunucular ${user.mutualServerCount}',
          _Servers(user: user, accent: accent),
        ),
      ],
      ('Rozetler ${user.allBadges.length}', _Badges(user: user)),
    ];

    return DefaultTabController(
      length: tabs.length,
      child: Scaffold(
        backgroundColor: colors.sidebar,
        body: SafeArea(
          child: Column(
            children: [
              Expanded(
                child: NestedScrollView(
                  headerSliverBuilder: (context, _) => [
                    SliverToBoxAdapter(
                      child: _Header(
                        user: user,
                        accent: accent,
                        gradient: gradient,
                      ),
                    ),
                    SliverPersistentHeader(
                      pinned: true,
                      delegate: _TabBarDelegate(
                        color: colors.sidebar,
                        tabBar: TabBar(
                          isScrollable: true,
                          tabAlignment: TabAlignment.start,
                          indicatorColor: accent,
                          labelColor: colors.text,
                          unselectedLabelColor: colors.textMuted,
                          dividerColor: colors.border,
                          labelStyle: const TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                          ),
                          tabs: [for (final tab in tabs) Tab(text: tab.$1)],
                        ),
                      ),
                    ),
                  ],
                  body: TabBarView(children: [for (final tab in tabs) tab.$2]),
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 10,
                ),
                decoration: BoxDecoration(
                  border: Border(top: BorderSide(color: colors.border)),
                ),
                child: Row(
                  children: [
                    Icon(
                      Icons.shield_outlined,
                      size: 14,
                      color: colors.textMuted,
                    ),
                    const SizedBox(width: 6),
                    Text('AethroWire Identity', style: muted),
                    const Spacer(),
                    if (developer)
                      InkWell(
                        onTap: () => copyText(user.id, 'Kullanıcı ID'),
                        child: Row(
                          children: [
                            Text('ID: ${user.id}', style: muted),
                            const SizedBox(width: 6),
                            Icon(Icons.copy, size: 13, color: colors.textMuted),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _TabBarDelegate extends SliverPersistentHeaderDelegate {
  _TabBarDelegate({required this.tabBar, required this.color});

  final TabBar tabBar;
  final Color color;

  @override
  double get minExtent => tabBar.preferredSize.height;
  @override
  double get maxExtent => tabBar.preferredSize.height;

  @override
  Widget build(BuildContext context, double shrinkOffset, bool overlaps) =>
      ColoredBox(color: color, child: tabBar);

  @override
  bool shouldRebuild(_TabBarDelegate oldDelegate) => true;
}

class _Header extends StatelessWidget {
  const _Header({
    required this.user,
    required this.accent,
    required this.gradient,
  });

  final UserProfileDetails user;
  final Color accent;
  final List<Color> gradient;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Stack(
      children: [
        _Banner(user: user, gradient: gradient),
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 84, 20, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _HeaderAvatar(user: user, accent: accent),
                  const SizedBox(width: 16),
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.only(top: 54),
                      child: _Identity(user: user, accent: accent),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: user.isBot
                        ? const SizedBox()
                        : FilledButton.icon(
                            style: FilledButton.styleFrom(
                              backgroundColor: accent,
                              minimumSize: const Size(0, 42),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(8),
                              ),
                            ),
                            onPressed: () => user.isSelf
                                ? pushPage(const ProfileSettingsPage())
                                : openDirectMessage(user.id),
                            icon: Icon(
                              user.isSelf
                                  ? Icons.edit_outlined
                                  : Icons.chat_bubble_outline,
                              size: 17,
                            ),
                            label: Text(
                              user.isSelf ? 'Profili düzenle' : 'Mesaj gönder',
                            ),
                          ),
                  ),
                  if (!user.isSelf && !user.isBot) ...[
                    if (user.isFriend)
                      const _IconAction(
                        icon: Icons.how_to_reg_outlined,
                        tooltip: 'Arkadaşsınız',
                        color: verifiedGreen,
                      )
                    else
                      _IconAction(
                        icon: Icons.person_add_alt,
                        tooltip: 'Arkadaş ekle',
                        onTap: () => addFriend(user.id),
                      ),
                    _IconAction(
                      icon: Icons.call_outlined,
                      tooltip: 'Sesli ara',
                      onTap: () => callFromProfile(user),
                    ),
                  ],
                  _IconAction(
                    icon: Icons.more_horiz,
                    tooltip: 'Diğer',
                    onTap: () => showProfileMenu(context, user),
                  ),
                ],
              ),
            ],
          ),
        ),
        Positioned(
          right: 8,
          top: 6,
          child: IconButton(
            tooltip: 'Kapat',
            style: IconButton.styleFrom(
              backgroundColor: const Color(0x40000000),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(8),
              ),
            ),
            onPressed: () => Navigator.of(context).pop(),
            icon: Icon(
              Icons.close,
              color: colors.isDark ? colors.text : Colors.white,
              size: 18,
            ),
          ),
        ),
      ],
    );
  }
}

class _HeaderAvatar extends StatelessWidget {
  const _HeaderAvatar({required this.user, required this.accent});

  final UserProfileDetails user;
  final Color accent;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final image = resolveImage(user.avatarUrl);
    return SizedBox.square(
      dimension: 92,
      child: Stack(
        children: [
          Container(
            width: 92,
            height: 92,
            padding: const EdgeInsets.all(5),
            decoration: BoxDecoration(
              color: colors.sidebar,
              shape: BoxShape.circle,
            ),
            child: CircleAvatar(
              backgroundColor: Color.lerp(Colors.black, accent, 0.6),
              backgroundImage: image,
              child: image == null
                  ? Text(
                      initials(user.visibleName),
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 26,
                        fontWeight: FontWeight.w800,
                      ),
                    )
                  : null,
            ),
          ),
          Positioned(
            right: 2,
            bottom: 2,
            child: Tooltip(
              message: formatStatus(user.status),
              triggerMode: TooltipTriggerMode.tap,
              child: Container(
                width: 26,
                height: 26,
                decoration: BoxDecoration(
                  color: statusColor(colors, user.status ?? 'offline'),
                  shape: BoxShape.circle,
                  border: Border.all(color: colors.sidebar, width: 5),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Identity extends StatelessWidget {
  const _Identity({required this.user, required this.accent});

  final UserProfileDetails user;
  final Color accent;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Flexible(
              child: Text(
                user.visibleName,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 21,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ),
            if (user.isBot) const BotBadge(size: 20),
            if (user.isVerified) ...[
              const SizedBox(width: 6),
              Icon(Icons.verified_user_outlined, size: 18, color: accent),
            ],
          ],
        ),
        Text(
          '@${user.username}',
          style: TextStyle(color: colors.textMuted, fontSize: 13.5),
        ),
        if (user.isVerified || user.allBadges.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                if (user.isVerified)
                  const Tooltip(
                    message: 'Doğrulanmış hesap',
                    triggerMode: TooltipTriggerMode.tap,
                    child: Icon(
                      Icons.verified_user_outlined,
                      size: 20,
                      color: verifiedGreen,
                    ),
                  ),
                for (final badge in user.allBadges.take(9))
                  BadgeIcon(badge, size: 20),
              ],
            ),
          ),
        if (user.customStatus?.isNotEmpty == true)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Row(
              children: [
                Icon(Icons.laptop, size: 14, color: colors.textMuted),
                const SizedBox(width: 6),
                Flexible(
                  child: Text(
                    user.customStatus!,
                    style: TextStyle(color: colors.textMuted, fontSize: 13),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

class _Banner extends StatelessWidget {
  const _Banner({required this.user, required this.gradient});

  final UserProfileDetails user;
  final List<Color> gradient;

  @override
  Widget build(BuildContext context) {
    final banner = mediaUrl(user.bannerUrl);
    const brand = TextStyle(
      color: Color(0xC7FFFFFF),
      fontSize: 11,
      fontWeight: FontWeight.w700,
      letterSpacing: 2.6,
    );
    return SizedBox(
      height: 128,
      width: double.infinity,
      child: Stack(
        fit: StackFit.expand,
        children: [
          DecoratedBox(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                stops: const [0, 0.55, 1],
                colors: gradient,
              ),
            ),
            child: CustomPaint(painter: _BeamPainter()),
          ),
          if (banner.isNotEmpty) ...[
            Image.network(
              banner,
              fit: BoxFit.cover,
              errorBuilder: (_, _, _) => const SizedBox.shrink(),
            ),
            const DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  stops: [0, 0.6, 1],
                  colors: [
                    Color(0x59000000),
                    Color(0x1A000000),
                    Color(0x59000000),
                  ],
                ),
              ),
            ),
          ],
          const Positioned(
            left: 20,
            top: 18,
            child: Text('AETHROWIRE', style: brand),
          ),
          Positioned(
            right: 20,
            bottom: 14,
            child: Text(
              'MEMBER PROFILE',
              style: brand.copyWith(
                color: const Color(0x99FFFFFF),
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _BeamPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    canvas.clipRect(Offset.zero & size);
    final paint = Paint()
      ..color = Colors.white.withValues(alpha: 0.04)
      ..strokeWidth = 26;
    for (var x = 0.0; x < size.width + size.height; x += 62) {
      canvas.drawLine(
        Offset(x, -20),
        Offset(x - size.height * 0.47, size.height + 20),
        paint,
      );
    }
  }

  @override
  bool shouldRepaint(_BeamPainter oldDelegate) => false;
}

class _IconAction extends StatelessWidget {
  const _IconAction({
    required this.icon,
    required this.tooltip,
    this.onTap,
    this.color,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onTap;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Padding(
      padding: const EdgeInsets.only(left: 6),
      child: Tooltip(
        message: tooltip,
        child: Material(
          color: colors.surface,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(8),
            side: BorderSide(color: colors.border),
          ),
          child: InkWell(
            borderRadius: BorderRadius.circular(8),
            onTap: onTap,
            child: SizedBox(
              width: 44,
              height: 42,
              child: Icon(icon, size: 18, color: color ?? colors.textMuted),
            ),
          ),
        ),
      ),
    );
  }
}

class _Box extends StatelessWidget {
  const _Box({required this.title, this.icon, required this.child});

  final String title;
  final IconData? icon;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                if (icon != null) ...[
                  Icon(icon, size: 16, color: colors.textMuted),
                  const SizedBox(width: 7),
                ],
                Text(
                  title,
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            child,
          ],
        ),
      ),
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat(this.value, this.label);

  final String value;
  final String label;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Expanded(
      child: Container(
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          color: colors.sidebar,
          borderRadius: BorderRadius.circular(8),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              value,
              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
            ),
            Text(
              label,
              style: TextStyle(color: colors.textMuted, fontSize: 11.5),
            ),
          ],
        ),
      ),
    );
  }
}

class _Overview extends StatelessWidget {
  const _Overview({required this.user, required this.accent});

  final UserProfileDetails user;
  final Color accent;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final number = NumberFormat.decimalPattern('tr');

    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        _Box(
          title: 'Hakkımda',
          icon: Icons.person_outline,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                user.bio?.isNotEmpty == true
                    ? user.bio!
                    : 'Henüz bir şey yazmamış.',
                style: const TextStyle(height: 1.5),
              ),
              Divider(height: 25, color: colors.border),
              const Kicker('ÜYELİK TARİHİ'),
              const SizedBox(height: 6),
              Row(
                children: [
                  Icon(
                    Icons.calendar_today_outlined,
                    size: 14,
                    color: colors.textMuted,
                  ),
                  const SizedBox(width: 7),
                  Text(
                    user.joinDate == null
                        ? 'Bilinmiyor'
                        : formatLongDate(user.joinDate!),
                  ),
                ],
              ),
            ],
          ),
        ),
        _Box(
          title: 'Bağlantılar',
          child: user.links.isEmpty
              ? Text(
                  'Henüz bağlantı eklenmemiş.',
                  style: TextStyle(color: colors.textMuted, fontSize: 13),
                )
              : Column(
                  children: [
                    for (final link in user.links) _LinkRow(link: link),
                  ],
                ),
        ),
        _Box(
          title: 'Aktivite',
          icon: Icons.insights_outlined,
          child: Column(
            children: [
              Row(
                children: [
                  _Stat(number.format(user.messagesSent), 'mesaj'),
                  const SizedBox(width: 8),
                  _Stat(number.format(user.groupsCreated), 'grup kurdu'),
                ],
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  _Stat(formatMinutes(user.voiceMinutes), 'sesli sohbet'),
                  const SizedBox(width: 8),
                  _Stat(formatMinutes(user.appMinutes), 'uygulamada'),
                ],
              ),
            ],
          ),
        ),
        if (!user.isSelf && user.mutualFriendCount > 0)
          _MutualStrip(user: user, accent: accent),
        if (!user.isSelf) _PersonalNote(user: user, accent: accent),
      ],
    );
  }
}

class _LinkRow extends StatelessWidget {
  const _LinkRow({required this.link});

  final ProfileLink link;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return ListTile(
      dense: true,
      visualDensity: VisualDensity.compact,
      contentPadding: EdgeInsets.zero,
      leading: Icon(linkIcon(link.platform), size: 20, color: colors.textMuted),
      title: Text(
        link.label.isEmpty ? link.host : link.label,
        style: const TextStyle(fontWeight: FontWeight.w700),
      ),
      subtitle: Text(link.host, style: TextStyle(color: colors.textMuted)),
      trailing: Icon(Icons.open_in_new, size: 16, color: colors.textMuted),
      onTap: () => openLink(link.url),
    );
  }
}

IconData linkIcon(String platform) => switch (platform) {
  'github' => Icons.code,
  'discord' => Icons.forum_outlined,
  'youtube' || 'twitch' => Icons.smart_display_outlined,
  'instagram' => Icons.photo_camera_outlined,
  'tiktok' || 'spotify' => Icons.music_note_outlined,
  'linkedin' => Icons.work_outline,
  'steam' => Icons.sports_esports_outlined,
  'x' || 'facebook' || 'reddit' || 'social' => Icons.alternate_email,
  _ => Icons.language,
};

class _MutualStrip extends StatelessWidget {
  const _MutualStrip({required this.user, required this.accent});

  final UserProfileDetails user;
  final Color accent;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final shown = user.mutualFriends.take(5).toList();
    final extra = user.mutualFriendCount - shown.length;
    return _Box(
      title: 'Ortak bağlantılar',
      icon: Icons.people_outline,
      child: Row(
        children: [
          Expanded(
            child: Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                for (final friend in shown)
                  InkWell(
                    customBorder: const CircleBorder(),
                    onTap: () => openFullProfile(friend.id),
                    child: TaxAvatar(
                      name: friend.visibleName,
                      avatarUrl: friend.avatarUrl,
                      radius: 16,
                    ),
                  ),
                if (extra > 0)
                  CircleAvatar(
                    radius: 16,
                    backgroundColor: colors.sidebar,
                    child: Text(
                      '+$extra',
                      style: TextStyle(
                        color: colors.textMuted,
                        fontSize: 11.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
              ],
            ),
          ),
          TextButton(
            style: TextButton.styleFrom(foregroundColor: accent),
            onPressed: () => DefaultTabController.of(context).animateTo(1),
            child: const Text('Tümünü gör'),
          ),
        ],
      ),
    );
  }
}

class _PersonalNote extends ConsumerStatefulWidget {
  const _PersonalNote({required this.user, required this.accent});

  final UserProfileDetails user;
  final Color accent;

  @override
  ConsumerState<_PersonalNote> createState() => _PersonalNoteState();
}

class _PersonalNoteState extends ConsumerState<_PersonalNote> {
  late final ProfileNotes _notes;
  late final TextEditingController _controller;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _notes = ProfileNotes(
      ref.read(storageProvider),
      ref.read(authControllerProvider).user?.id ?? 0,
    );
    _controller = TextEditingController(text: _notes.load(widget.user.id));
  }

  void _save() => _notes.save(widget.user.id, _controller.text);

  @override
  void dispose() {
    // Sayfa, gecikmeli kayıt çalışmadan kapanırsa not kaybolmasın.
    if (_timer?.isActive ?? false) {
      _timer!.cancel();
      _save();
    }
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Icon(Icons.lock_outline, size: 13, color: colors.textMuted),
            const SizedBox(width: 6),
            Expanded(
              child: Text(
                'Kişisel not · Yalnızca sen görebilirsin',
                style: TextStyle(color: colors.textMuted, fontSize: 12),
              ),
            ),
          ],
        ),
        const SizedBox(height: 8),
        TextField(
          controller: _controller,
          maxLength: 500,
          minLines: 2,
          maxLines: 5,
          onChanged: (_) {
            _timer?.cancel();
            _timer = Timer(const Duration(milliseconds: 400), _save);
          },
          decoration: InputDecoration(
            counterText: '',
            hintText: '${widget.user.visibleName} hakkında bir not ekle…',
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: BorderSide(color: widget.accent),
            ),
          ),
        ),
      ],
    );
  }
}

class _EmptyTab extends StatelessWidget {
  const _EmptyTab(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => ListView(
    padding: const EdgeInsets.symmetric(vertical: 40, horizontal: 20),
    children: [
      Text(
        text,
        textAlign: TextAlign.center,
        style: TextStyle(color: context.colors.textMuted),
      ),
    ],
  );
}

class _Friends extends StatelessWidget {
  const _Friends({required this.user});

  final UserProfileDetails user;

  @override
  Widget build(BuildContext context) {
    if (user.mutualFriends.isEmpty) {
      return const _EmptyTab('Ortak arkadaşınız yok.');
    }
    return ListView(
      padding: const EdgeInsets.symmetric(vertical: 8),
      children: [
        for (final friend in user.mutualFriends)
          ListTile(
            leading: TaxAvatar(
              name: friend.visibleName,
              avatarUrl: friend.avatarUrl,
              status: friend.status ?? 'offline',
              radius: 19,
            ),
            title: Text(
              friend.visibleName,
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
            subtitle: Text('@${friend.username}'),
            onTap: () => openFullProfile(friend.id),
          ),
      ],
    );
  }
}

class _Servers extends StatelessWidget {
  const _Servers({required this.user, required this.accent});

  final UserProfileDetails user;
  final Color accent;

  @override
  Widget build(BuildContext context) {
    if (user.mutualServers.isEmpty) {
      return const _EmptyTab('Ortak sunucunuz yok.');
    }
    return ListView(
      padding: const EdgeInsets.symmetric(vertical: 8),
      children: [
        for (final server in user.mutualServers)
          ListTile(
            leading: ServerIcon(
              name: server.name,
              iconUrl: server.iconUrl,
              size: 38,
              color: accent,
            ),
            title: Text(
              server.name,
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
            subtitle: const Text('Sunucuya git'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => goToServer(server.id),
          ),
      ],
    );
  }
}

class _Badges extends StatelessWidget {
  const _Badges({required this.user});

  final UserProfileDetails user;

  @override
  Widget build(BuildContext context) {
    if (user.allBadges.isEmpty) return const _EmptyTab('Henüz rozet yok.');
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [ProfileBadgeGrid(badges: user.allBadges)],
    );
  }
}

class ProfileBadgeGrid extends StatelessWidget {
  const ProfileBadgeGrid({super.key, required this.badges});

  final List<ProfileBadge> badges;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, constraints) => Wrap(
      spacing: 10,
      runSpacing: 10,
      children: [
        for (final badge in badges)
          SizedBox(
            width: (constraints.maxWidth - 10) / 2,
            child: _BadgeCard(badge: badge),
          ),
      ],
    ),
  );
}

class _BadgeCard extends StatelessWidget {
  const _BadgeCard({required this.badge});

  final ProfileBadge badge;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final rarity = parseHexColor(badge.rarityColor);
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(
          color: rarity?.withValues(alpha: 0.55) ?? colors.border,
        ),
      ),
      child: Column(
        children: [
          BadgeIcon(badge, size: 44),
          const SizedBox(height: 8),
          Text(
            badge.name,
            textAlign: TextAlign.center,
            style: const TextStyle(fontWeight: FontWeight.w700),
          ),
          if (badge.rarityLabel.isNotEmpty)
            Text(
              badge.rarityLabel,
              style: TextStyle(
                color: rarity,
                fontSize: 12,
                fontWeight: FontWeight.w700,
              ),
            ),
          if (badge.description.isNotEmpty)
            Text(
              badge.description,
              textAlign: TextAlign.center,
              style: TextStyle(color: colors.textMuted, fontSize: 12),
            ),
          if (badge.grantedAt != null)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                formatLongDate(badge.grantedAt!),
                style: TextStyle(color: colors.textFaint, fontSize: 11),
              ),
            ),
        ],
      ),
    );
  }
}
