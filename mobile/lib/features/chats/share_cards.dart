import 'dart:convert';
import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../core/app_nav.dart';
import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../profile/badge_icon.dart';
import '../profile/full_profile_screen.dart';
import '../profile/mini_profile.dart';
import '../profile/profile_actions.dart';
import '../users/user_repository.dart';
import 'chat_models.dart';
import 'chat_providers.dart';
import 'chat_screen.dart';
import 'group_info_screen.dart';

const _sharePrefix = '[[chat-share]]';

/// Masaüstünün mesaj içinde gönderdiği paylaşım; düz metinse null.
Map<String, dynamic>? parseShare(String? content) {
  if (content == null || !content.startsWith(_sharePrefix)) return null;
  try {
    final payload = jsonDecode(content.substring(_sharePrefix.length));
    return payload is Map ? Map<String, dynamic>.from(payload) : null;
  } catch (_) {
    return null;
  }
}

bool isProfileShare(Map<String, dynamic>? share) =>
    share?['kind'] == 'contact' || share?['kind'] == 'group';

/// Sohbet listesi ve yanıtlar için tek satırlık karşılık.
String? messagePreview(String? content) {
  final share = parseShare(content);
  if (share == null) return content;
  return switch (share['kind']) {
    'contact' => '👤 Kişi paylaştı',
    'group' => '👥 Grup paylaştı',
    'event' => '🗓️ Etkinlik paylaştı',
    'date' => '⏰ Tarih paylaştı',
    'location' => '📍 Konum paylaştı',
    'reminder' => '⏰ Hatırlatıcı paylaştı',
    _ => 'Paylaşım',
  };
}

/// Kartı olmayan paylaşımların balonda görünen metni.
String messageText(String content) {
  final share = parseShare(content);
  if (share == null) return content;
  String? text(String key) {
    final value = share[key]?.toString().trim() ?? '';
    return value.isEmpty ? null : value;
  }

  String? date(String key) {
    final value = DateTime.tryParse(text(key) ?? '');
    return value == null
        ? null
        : DateFormat('dd.MM.yyyy HH:mm').format(value.toLocal());
  }

  return [
    messagePreview(content)!,
    text('title') ?? text('address'),
    date('startsAt') ?? date('targetAt') ?? date('remindAt'),
    text('location'),
    text('description') ?? text('note'),
    text('url'),
  ].whereType<String>().join('\n');
}

int _id(Object? value) => int.tryParse('$value') ?? 0;

class GroupSharePreview {
  GroupSharePreview.fromJson(Map<String, dynamic> json)
    : name = json['name']?.toString() ?? 'Grup',
      description = json['description']?.toString() ?? '',
      avatarUrl = json['avatarUrl']?.toString(),
      memberCount = _id(json['memberCount']),
      onlineCount = _id(json['onlineCount']),
      isShareable = json['isShareable'] == true,
      isMember = json['isMember'] == true;

  final String name;
  final String description;
  final String? avatarUrl;
  final int memberCount;
  final int onlineCount;
  final bool isShareable;
  final bool isMember;
}

final groupSharePreviewProvider = FutureProvider.autoDispose
    .family<GroupSharePreview, int>(
      (ref, id) async => GroupSharePreview.fromJson(
        await ref.watch(chatRepositoryProvider).fetchGroupSharePreview(id),
      ),
    );

Future<Conversation?> _conversation(int id) async {
  final all = await appContainer.read(chatListProvider.future);
  return all.where((item) => item.isGroup && item.id == id).firstOrNull;
}

Future<void> _openGroup(int id, {bool info = false}) async {
  try {
    final conversation = await _conversation(id);
    if (conversation == null) {
      toast('Grup bulunamadı');
      return;
    }
    await pushPage(
      info
          ? GroupInfoScreen(conversation: conversation)
          : ChatScreen(conversation: conversation),
    );
  } catch (error) {
    toast(apiErrorMessage(error, 'Grup açılamadı'));
  }
}

Future<void> _joinGroup(int id) async {
  try {
    await appContainer.read(chatRepositoryProvider).joinSharedGroup(id);
    appContainer
      ..invalidate(chatListProvider)
      ..invalidate(groupSharePreviewProvider(id));
    toast('Gruba katıldınız');
    await _openGroup(id);
  } catch (error) {
    toast(apiErrorMessage(error, 'Gruba katılınamadı'));
  }
}

/// Paylaşılan kişi ya da grup kartı. Önce mesajdaki bilgiyle çizilir, güncel
/// profil veya grup bilgisi gelince tamamlanır.
class SharedProfileCard extends ConsumerWidget {
  const SharedProfileCard(this.share, {super.key, this.preview = false});

  final Map<String, dynamic> share;

  /// Üye olmayanlara açılan alt sayfada: açıklamanın tamamı görünür.
  final bool preview;

  @override
  Widget build(BuildContext context, WidgetRef ref) =>
      share['kind'] == 'contact' ? _contact(ref) : _group(context, ref);

  Widget _contact(WidgetRef ref) {
    final id = _id(share['userId']);
    final UserProfileDetails? profile = ref
        .watch(profileProvider(id))
        .valueOrNull;
    final name = share['displayName']?.toString() ?? '';
    final isSelf = profile?.isSelf ?? false;
    final isFriend = profile?.isFriend ?? false;
    return _Card(
      kind: 'contact',
      label: 'Kişi paylaşımı',
      labelIcon: Icons.contacts_outlined,
      bannerUrl: profile?.bannerUrl,
      avatarUrl: profile?.avatarUrl ?? share['avatarUrl']?.toString(),
      title: name.isNotEmpty ? name : profile?.visibleName ?? 'Kullanıcı',
      subtitle: '@${profile?.username ?? share['username'] ?? ''}',
      text: profile?.bio ?? '',
      details:
          profile == null || (!profile.isVerified && profile.allBadges.isEmpty)
          ? null
          : Wrap(
              spacing: 8,
              runSpacing: 6,
              children: [
                if (profile.isVerified)
                  const Tooltip(
                    message: 'Doğrulanmış hesap',
                    triggerMode: TooltipTriggerMode.tap,
                    child: Icon(
                      Icons.verified_user_outlined,
                      size: 18,
                      color: verifiedGreen,
                    ),
                  ),
                for (final badge in profile.allBadges.take(8))
                  BadgeIcon(badge, size: 18),
              ],
            ),
      primaryIcon: isFriend
          ? Icons.chat_bubble_outline
          : Icons.person_add_alt_outlined,
      primaryLabel: isSelf
          ? 'Bu sensin'
          : isFriend
          ? 'Mesaj gönder'
          : 'Arkadaş ekle',
      onPrimary: isSelf
          ? null
          : isFriend
          ? () => openDirectMessage(id)
          : () => addFriend(id),
      secondaryLabel: 'Profili görüntüle',
      onSecondary: () => openFullProfile(id),
    );
  }

  Widget _group(BuildContext context, WidgetRef ref) {
    final id = _id(share['groupId']);
    final live = ref.watch(groupSharePreviewProvider(id));
    final group = live.valueOrNull;
    final isMember = group?.isMember ?? false;
    final isOpen = group?.isShareable ?? !live.hasError;
    final avatar = group == null
        ? share['avatarUrl']?.toString()
        : group.avatarUrl;
    return _Card(
      kind: 'group',
      label: preview ? null : 'Grup paylaşımı',
      labelIcon: Icons.group_outlined,
      // Grupların ayrı bir banner'ı yok; resmi bulanık olarak kullanılır.
      bannerUrl: avatar,
      blurBanner: true,
      avatarUrl: avatar,
      title: group?.name ?? share['name']?.toString() ?? 'Grup',
      subtitle: '${group?.memberCount ?? _id(share['memberCount'])} üye',
      text: group?.description ?? share['description']?.toString() ?? '',
      fullText: preview,
      details: Builder(
        builder: (context) {
          final colors = context.colors;
          final style = TextStyle(color: colors.textMuted, fontSize: 12);
          return Wrap(
            alignment: WrapAlignment.spaceBetween,
            spacing: 12,
            children: [
              if (group != null)
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.circle, size: 7, color: verifiedGreen),
                    const SizedBox(width: 5),
                    Text(
                      '${group.onlineCount} çevrimiçi',
                      style: style.copyWith(
                        color: Color.lerp(verifiedGreen, colors.text, 0.28),
                      ),
                    ),
                  ],
                ),
              Text(isOpen ? 'Herkese açık' : 'Katılıma kapalı', style: style),
            ],
          );
        },
      ),
      primaryIcon: isMember ? Icons.chat_bubble_outline : Icons.group_outlined,
      primaryLabel: isMember
          ? 'Grubu aç'
          : isOpen
          ? 'Gruba katıl'
          : 'Katılıma kapalı',
      onPrimary: isMember
          ? () => _openGroup(id)
          : isOpen
          ? () {
              if (preview) Navigator.of(context).pop();
              _joinGroup(id);
            }
          : null,
      secondaryLabel: preview ? 'Kapat' : 'Grubu görüntüle',
      onSecondary: preview
          ? () => Navigator.of(context).pop()
          : isMember
          ? () => _openGroup(id, info: true)
          : () => showFormSheet<void>(
              context,
              (_) => Center(child: SharedProfileCard(share, preview: true)),
            ),
    );
  }
}

class _Card extends StatelessWidget {
  const _Card({
    required this.kind,
    required this.label,
    required this.labelIcon,
    required this.bannerUrl,
    this.blurBanner = false,
    required this.avatarUrl,
    required this.title,
    required this.subtitle,
    required this.text,
    this.fullText = false,
    required this.details,
    required this.primaryIcon,
    required this.primaryLabel,
    required this.onPrimary,
    required this.secondaryLabel,
    required this.onSecondary,
  });

  final String kind;
  final String? label;
  final IconData labelIcon;
  final String? bannerUrl;
  final bool blurBanner;
  final String? avatarUrl;
  final String title;
  final String subtitle;
  final String text;
  final bool fullText;
  final Widget? details;
  final IconData primaryIcon;
  final String primaryLabel;
  final VoidCallback? onPrimary;
  final String secondaryLabel;
  final VoidCallback onSecondary;

  Widget _banner() {
    final fallback = Image.asset(
      'assets/images/share-banner-$kind.png',
      fit: BoxFit.cover,
    );
    final image = resolveImage(bannerUrl);
    if (image == null) return fallback;
    final picture = Image(
      image: image,
      fit: BoxFit.cover,
      errorBuilder: (_, _, _) => fallback,
    );
    return blurBanner
        ? ImageFiltered(
            imageFilter: ImageFilter.blur(
              sigmaX: 14,
              sigmaY: 14,
              tileMode: TileMode.clamp,
            ),
            child: picture,
          )
        : picture;
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final avatar = resolveImage(avatarUrl);
    final avatarFallback = Center(
      child: Text(
        initials(title),
        style: TextStyle(color: colors.primary, fontWeight: FontWeight.w800),
      ),
    );
    return ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 366),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (label != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(
                children: [
                  Icon(labelIcon, size: 15, color: colors.textMuted),
                  const SizedBox(width: 5),
                  Text(
                    label!,
                    style: TextStyle(color: colors.textMuted, fontSize: 12),
                  ),
                ],
              ),
            ),
          Container(
            clipBehavior: Clip.antiAlias,
            decoration: BoxDecoration(
              color: colors.card,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: colors.text.withValues(alpha: 0.16)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SizedBox(height: 112, child: ClipRect(child: _banner())),
                Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        children: [
                          ClipRRect(
                            borderRadius: BorderRadius.circular(12),
                            child: Container(
                              width: 46,
                              height: 46,
                              color: colors.primary.withValues(alpha: 0.22),
                              child: avatar == null
                                  ? avatarFallback
                                  : Image(
                                      image: avatar,
                                      fit: BoxFit.cover,
                                      errorBuilder: (_, _, _) => avatarFallback,
                                    ),
                            ),
                          ),
                          const SizedBox(width: 9),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  title,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    color: colors.text,
                                    fontSize: 17,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                                Text(
                                  subtitle,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    color: colors.textMuted,
                                    fontSize: 13,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      if (text.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 8),
                          child: Text(
                            text,
                            maxLines: fullText ? null : 2,
                            overflow: fullText ? null : TextOverflow.ellipsis,
                            style: TextStyle(color: colors.text, fontSize: 13),
                          ),
                        ),
                      if (details != null)
                        Padding(
                          padding: const EdgeInsets.only(top: 8),
                          child: details,
                        ),
                      const SizedBox(height: 12),
                      FilledButton.icon(
                        onPressed: onPrimary,
                        style: FilledButton.styleFrom(
                          minimumSize: const Size.fromHeight(44),
                          backgroundColor: colors.text.withValues(alpha: 0.12),
                          foregroundColor: colors.text,
                          disabledBackgroundColor: colors.text.withValues(
                            alpha: 0.07,
                          ),
                          disabledForegroundColor: colors.textMuted,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(8),
                          ),
                        ),
                        icon: Icon(primaryIcon, size: 18),
                        label: Text(primaryLabel),
                      ),
                      TextButton(
                        onPressed: onSecondary,
                        style: TextButton.styleFrom(
                          foregroundColor: colors.textMuted,
                        ),
                        child: Text(secondaryLabel),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
