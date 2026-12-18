import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../core/app_nav.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../servers/server_models.dart';
import '../servers/server_store.dart';
import '../servers/server_widgets.dart';
import '../users/user_repository.dart';
import 'badge_icon.dart';
import 'full_profile_screen.dart';
import 'profile_actions.dart';

const verifiedGreen = Color(0xFF23A55A);

const _months = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', //
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
];

/// "6 Aralık 2026"
String formatLongDate(DateTime date) {
  final local = date.toLocal();
  return '${local.day} ${_months[local.month - 1]} ${local.year}';
}

/// Sunucu mesaj zamanı: "14:05", "Dün 14:05", "04.12.2026 14:05"
String formatMessageTime(DateTime? date) {
  if (date == null) return '';
  final local = date.toLocal();
  final now = DateTime.now();
  final time = DateFormat('HH:mm').format(local);
  // UTC gün farkı: yaz saati geçişinde 23/25 saatlik günler yanıltmasın.
  final days = DateTime.utc(
    now.year,
    now.month,
    now.day,
  ).difference(DateTime.utc(local.year, local.month, local.day)).inDays;
  if (days == 0) return time;
  if (days == 1) return 'Dün $time';
  return '${DateFormat('dd.MM.yyyy').format(local)} $time';
}

/// Bir kullanıcıya dokununca açılan küçük profil kartı. [inServer]: açık
/// sunucudaki roller de gösterilir.
Future<void> showMiniProfile(int userId, {bool inServer = false}) {
  if (userId <= 0) return Future.value();
  return showModalBottomSheet<void>(
    context: appContext,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: Colors.transparent,
    elevation: 0,
    builder: (_) => _MiniProfile(userId: userId, inServer: inServer),
  );
}

class _MiniProfile extends ConsumerWidget {
  const _MiniProfile({required this.userId, required this.inServer});

  final int userId;
  final bool inServer;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = context.colors;
    final profile = ref.watch(profileProvider(userId));
    final server = inServer ? ref.watch(serverStoreProvider).active : null;
    final member = server?.member(userId);
    return SafeArea(
      child: Container(
        margin: const EdgeInsets.all(12),
        constraints: const BoxConstraints(maxWidth: 420),
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(
          color: colors.card,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: colors.hairline),
        ),
        child: profile.when(
          data: (user) => SingleChildScrollView(
            child: MiniProfileCard(
              user: user,
              serverUser: member?.user,
              roles: server?.rolesOf(member) ?? const [],
            ),
          ),
          loading: () => const SizedBox(
            height: 220,
            child: Center(child: CircularProgressIndicator()),
          ),
          error: (error, _) => Padding(
            padding: const EdgeInsets.all(28),
            child: Text(
              apiErrorMessage(error, 'Mini profil yüklenemedi'),
              textAlign: TextAlign.center,
            ),
          ),
        ),
      ),
    );
  }
}

class MiniProfileCard extends StatelessWidget {
  const MiniProfileCard({
    super.key,
    required this.user,
    this.serverUser,
    this.roles = const [],
  });

  final UserProfileDetails user;

  /// Aynı kişinin açık sunucudaki hâli; botun sunucuya özel adı ve resmi için.
  final ServerUser? serverUser;

  /// Açık sunucudaki rolleri, en yüksek rol önce.
  final List<ServerRole> roles;

  void _leave(VoidCallback action) {
    appNavigatorKey.currentState!.pop();
    action();
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final hasIcon = user.badgeIconUrl?.isNotEmpty == true;
    final banner = mediaUrl(user.bannerUrl);
    final look = user.isBot ? serverUser : null;

    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(
          height: 142,
          child: Stack(
            children: [
              Positioned(
                left: 0,
                right: 0,
                top: 0,
                height: 92,
                child: CustomPaint(
                  painter: _StripePainter(colors.accentSolid),
                  child: banner.isEmpty
                      ? null
                      : Image.network(
                          banner,
                          fit: BoxFit.cover,
                          errorBuilder: (_, _, _) => const SizedBox.shrink(),
                        ),
                ),
              ),
              Positioned(
                top: 10,
                right: 10,
                child: Material(
                  color: Colors.black.withValues(alpha: 0.35),
                  borderRadius: BorderRadius.circular(10),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(10),
                    onTap: () => showProfileMenu(context, user, mini: true),
                    child: const Padding(
                      padding: EdgeInsets.all(8),
                      child: Icon(
                        Icons.more_horiz,
                        size: 20,
                        color: Colors.white,
                        semanticLabel: 'Diğer seçenekler',
                      ),
                    ),
                  ),
                ),
              ),
              Positioned(
                left: 18,
                top: 50,
                child: _MiniAvatar(
                  user: user,
                  name: look?.displayName ?? user.visibleName,
                  avatarUrl: look?.avatarUrl ?? user.avatarUrl,
                ),
              ),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(18, 0, 18, 18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Flexible(
                    child: Text(
                      look?.displayName ?? user.visibleName,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 19,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  if (user.isBot) const BotBadge(size: 20),
                  if (user.isVerified) ...[
                    const SizedBox(width: 6),
                    Icon(Icons.verified, size: 18, color: colors.accentSolid),
                  ],
                ],
              ),
              Text(
                '@${user.username}',
                style: TextStyle(color: colors.textMuted, fontSize: 14),
              ),
              if (user.customStatus?.isNotEmpty == true)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(
                    user.customStatus!,
                    style: TextStyle(
                      color: colors.textMuted,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              if (user.isVerified || hasIcon || user.badges.isNotEmpty) ...[
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: [
                          if (user.isVerified)
                            Tooltip(
                              message: 'Doğrulanmış hesap',
                              triggerMode: TooltipTriggerMode.tap,
                              child: const Icon(
                                Icons.check,
                                size: 26,
                                color: verifiedGreen,
                              ),
                            ),
                          if (hasIcon)
                            BadgeIcon(
                              ProfileBadge(
                                name: user.badgeLabel?.isNotEmpty == true
                                    ? user.badgeLabel!
                                    : 'Rozet',
                                iconUrl: user.badgeIconUrl,
                              ),
                              size: 26,
                            ),
                          for (final badge in user.badges.take(8))
                            BadgeIcon(badge, size: 26),
                        ],
                      ),
                    ),
                  ],
                ),
              ],
              Divider(height: 25, color: colors.hairline),
              if (roles.isNotEmpty) ...[
                Kicker(roles.length > 1 ? 'ROLLER' : 'ROL'),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [for (final role in roles) _RoleChip(role)],
                ),
                const SizedBox(height: 12),
              ],
              const Kicker('HAKKIMDA'),
              const SizedBox(height: 4),
              Text(
                user.bio?.isNotEmpty == true
                    ? user.bio!
                    : 'Henüz bir şey yazmamış.',
                style: const TextStyle(height: 1.45),
              ),
              if (user.joinDate != null) ...[
                const SizedBox(height: 12),
                const Kicker('AETHROWIRE ÜYELİĞİ'),
                const SizedBox(height: 4),
                Text(formatLongDate(user.joinDate!)),
              ],
              const SizedBox(height: 16),
              if (user.isSelf)
                FilledButton.icon(
                  onPressed: () => _leave(() => openFullProfile(user.id)),
                  icon: const Icon(Icons.person_outline, size: 18),
                  label: const Text('Profili görüntüle'),
                )
              else if (!user.isBot) ...[
                if (!user.isFriend) ...[
                  FilledButton.icon(
                    onPressed: () => _leave(() => addFriend(user.id)),
                    icon: const Icon(Icons.person_add_alt, size: 18),
                    label: const Text('Arkadaş ekle'),
                  ),
                  const SizedBox(height: 8),
                ],
                OutlinedButton.icon(
                  onPressed: () => _leave(() => openDirectMessage(user.id)),
                  icon: const Icon(Icons.chat_bubble_outline, size: 18),
                  label: const Text('Mesaj gönder'),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

class _RoleChip extends StatelessWidget {
  const _RoleChip(this.role);

  final ServerRole role;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
    decoration: BoxDecoration(
      color: context.colors.surfaceAlt,
      borderRadius: BorderRadius.circular(8),
      border: Border.all(color: context.colors.hairline),
    ),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        RoleDot(role.color),
        const SizedBox(width: 6),
        Flexible(
          child: Text(
            role.name,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600),
          ),
        ),
      ],
    ),
  );
}

class _MiniAvatar extends StatelessWidget {
  const _MiniAvatar({
    required this.user,
    required this.name,
    required this.avatarUrl,
  });

  final UserProfileDetails user;
  final String name;
  final String? avatarUrl;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final image = resolveImage(avatarUrl);
    return SizedBox(
      width: 87,
      height: 87,
      child: Stack(
        children: [
          Container(
            width: 84,
            height: 84,
            padding: const EdgeInsets.all(5),
            decoration: BoxDecoration(
              color: colors.card,
              borderRadius: BorderRadius.circular(22),
            ),
            child: Container(
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: Color.lerp(colors.card, colors.primary, 0.22),
                borderRadius: BorderRadius.circular(18),
                image: image == null
                    ? null
                    : DecorationImage(image: image, fit: BoxFit.cover),
              ),
              child: image == null
                  ? Text(
                      initials(name),
                      style: TextStyle(
                        color: colors.primary,
                        fontSize: 26,
                        fontWeight: FontWeight.w800,
                      ),
                    )
                  : null,
            ),
          ),
          Positioned(
            right: 0,
            bottom: 0,
            child: Tooltip(
              message: formatStatus(user.status),
              child: Container(
                width: 26,
                height: 26,
                decoration: BoxDecoration(
                  color: statusColor(colors, user.status ?? 'offline'),
                  shape: BoxShape.circle,
                  border: Border.all(color: colors.card, width: 5),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// repeating-linear-gradient(135deg, açık 0 14px, koyu 14px 28px)
class _StripePainter extends CustomPainter {
  const _StripePainter(this.color);

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    canvas
      ..clipRect(Offset.zero & size)
      ..drawRect(Offset.zero & size, Paint()..color = color);
    final stripe = Paint()
      ..color = Color.lerp(Colors.white, color, 0.82)!
      ..strokeWidth = 14;
    const step = 28 * 1.41421356;
    for (var x = 0.0; x < size.width + size.height + step; x += step) {
      canvas.drawLine(
        Offset(x + 14, -14),
        Offset(x - size.height - 14, size.height + 14),
        stripe,
      );
    }
  }

  @override
  bool shouldRepaint(_StripePainter oldDelegate) => oldDelegate.color != color;
}
