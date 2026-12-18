import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/app_nav.dart';
import '../../core/message_text.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../chats/composer_widgets.dart';
import '../profile/mini_profile.dart';
import '../users/user_repository.dart';
import 'server_models.dart';
import 'server_repository.dart';
import 'server_store.dart';
import 'server_widgets.dart';

// Mesajların altındaki ekler: tepkiler, rol seçme düğmeleri, bağlantı
// önizlemesi; ayrıca bahsetme etiketleri ve önerileri.

const quickReactions = ['👍', '❤️', '😂', '😮', '😢', '🎉'];

/// Mesajdaki `@ad`ların etiketleri; yalnızca sunucunun tanıdığı bahsetmeler.
Map<String, MentionTarget> mentionTargets(
  CommunityServer server,
  MessageMentions mentions,
) => {
  for (final id in mentions.users)
    if (server.member(id) case final member?)
      member.user.username: MentionTarget(
        member.user.displayName,
        onTap: () => showMiniProfile(id, inServer: true),
      ),
  for (final role in server.roles)
    if (mentions.roles.contains(role.id))
      role.name: MentionTarget(
        role.name,
        color: parseHexColor(role.color) ?? const Color(0xFF99AAB5),
      ),
  if (mentions.everyone) 'everyone': const MentionTarget('everyone'),
};

class ReactionEmoji extends StatelessWidget {
  const ReactionEmoji(
    this.emoji, {
    super.key,
    required this.server,
    this.size = 20,
  });

  final String emoji;
  final CommunityServer server;
  final double size;

  @override
  Widget build(BuildContext context) {
    final url = emoji.startsWith(':') && emoji.length > 2
        ? server.emojiMap[emoji.substring(1, emoji.length - 1)]
        : null;
    final text = Text(emoji, style: TextStyle(fontSize: size * 0.95));
    return url == null
        ? text
        : Image.network(
            mediaUrl(url),
            width: size,
            height: size,
            semanticLabel: emoji,
            errorBuilder: (_, _, _) => text,
          );
  }
}

class ReactionRow extends StatelessWidget {
  const ReactionRow({
    super.key,
    required this.message,
    required this.server,
    required this.ownUserId,
    required this.onToggle,
  });

  final ServerMessage message;
  final CommunityServer server;
  final int ownUserId;

  /// null: emoji seçiciyi aç
  final void Function(String? emoji) onToggle;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;

    Widget pill({
      required Widget child,
      required VoidCallback onTap,
      VoidCallback? onLongPress,
      bool mine = false,
    }) => Material(
      color: mine ? colors.accentSolid.withValues(alpha: 0.16) : colors.card,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(8),
        side: BorderSide(color: mine ? colors.accentSolid : Colors.transparent),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(8),
        onTap: onTap,
        onLongPress: onLongPress,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 6),
          child: child,
        ),
      ),
    );

    return Padding(
      padding: const EdgeInsets.only(top: 6, bottom: 2),
      child: Wrap(
        spacing: 5,
        runSpacing: 5,
        children: [
          for (final reaction in message.reactions)
            pill(
              mine: reaction.userIds.contains(ownUserId),
              onTap: () => onToggle(reaction.emoji),
              onLongPress: () => _showPeople(context, reaction),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  ReactionEmoji(reaction.emoji, server: server),
                  const SizedBox(width: 6),
                  Text(
                    '${reaction.count}',
                    style: const TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ],
              ),
            ),
          pill(
            onTap: () => onToggle(null),
            child: Icon(
              Icons.add_reaction_outlined,
              size: 17,
              color: colors.textMuted,
              semanticLabel: 'Tepki ekle',
            ),
          ),
        ],
      ),
    );
  }

  void _showPeople(BuildContext context, ServerReaction reaction) {
    showMenuSheet(context, [
      Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: ReactionEmoji(reaction.emoji, server: server, size: 32),
      ),
      for (final id in reaction.userIds)
        ListTile(
          dense: true,
          leading: TaxAvatar(
            name: server.member(id)?.user.displayName ?? 'Eski üye',
            avatarUrl: server.member(id)?.user.avatarUrl,
            radius: 15,
          ),
          title: Text(server.member(id)?.user.displayName ?? 'Eski üye'),
        ),
    ]);
  }
}

/// Uzun basınca açılan menünün üstündeki hızlı tepkiler.
class QuickReactionBar extends StatelessWidget {
  const QuickReactionBar({super.key, required this.onPick});

  /// null: emoji seçiciyi aç
  final void Function(String? emoji) onPick;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(12, 0, 12, 10),
    child: Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        for (final emoji in [...quickReactions, null])
          IconButton(
            tooltip: emoji == null ? 'Başka tepki' : '$emoji tepkisi ver',
            style: IconButton.styleFrom(
              backgroundColor: context.colors.card,
              fixedSize: const Size(46, 44),
              padding: EdgeInsets.zero,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(10),
              ),
            ),
            onPressed: () {
              Navigator.of(context).pop();
              onPick(emoji);
            },
            icon: emoji == null
                ? const Icon(Icons.add_reaction_outlined, size: 20)
                : Text(emoji, style: const TextStyle(fontSize: 20)),
          ),
      ],
    ),
  );
}

/// Üyelerin dokunarak alıp bıraktığı roller.
class RolePickerButtons extends StatefulWidget {
  const RolePickerButtons({
    super.key,
    required this.message,
    required this.server,
    required this.ownUserId,
  });

  final ServerMessage message;
  final CommunityServer server;
  final int ownUserId;

  @override
  State<RolePickerButtons> createState() => _RolePickerButtonsState();
}

class _RolePickerButtonsState extends State<RolePickerButtons> {
  bool _busy = false;

  Future<void> _pick(ServerRole role) async {
    final store = appContainer.read(serverStoreProvider);
    setState(() => _busy = true);
    try {
      final result = await store.repository.pickRole(
        widget.server.id,
        widget.message,
        role.id,
      );
      await store.refresh();
      toast(
        result.added
            ? '${result.roleName} rolünü aldın'
            : '${result.roleName} rolünü bıraktın',
      );
    } catch (error) {
      toast(apiErrorMessage(error, 'Rol değiştirilemedi'));
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final mine = widget.server.member(widget.ownUserId)?.roleIds ?? const [];
    final options = [
      for (final option in widget.message.roleOptions)
        for (final role in widget.server.roles)
          if (role.id == option.roleId) (option, role),
    ];
    if (options.isEmpty) {
      return Text(
        'Bu mesajdaki roller silinmiş.',
        style: TextStyle(color: colors.textMuted, fontStyle: FontStyle.italic),
      );
    }
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          for (final (option, role) in options)
            _button(option, role, mine.contains(role.id)),
        ],
      ),
    );
  }

  Widget _button(RoleOption option, ServerRole role, bool selected) {
    final color = parseHexColor(role.color) ?? const Color(0xFF99AAB5);
    return Semantics(
      container: true,
      button: true,
      selected: selected,
      child: Material(
        color: color.withValues(alpha: selected ? 0.28 : 0.1),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(8),
          side: BorderSide(
            color: selected ? color : color.withValues(alpha: 0.45),
          ),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(8),
          onTap: _busy ? null : () => _pick(role),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (option.emoji.isEmpty)
                  RoleDot(role.color)
                else
                  Text(option.emoji),
                const SizedBox(width: 8),
                Flexible(
                  child: Text(
                    option.label.isEmpty ? role.name : option.label,
                    style: const TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                if (selected) ...[
                  const SizedBox(width: 6),
                  Icon(Icons.check, size: 16, color: color),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

final _previewUrl = RegExp(r'''\bhttps?://[^\s<]+[^\s<.,:;"')\]!?]''');

/// Önizlenecek ilk bağlantı; davetler kendi penceresinde açıldığı için atlanır.
String? previewUrlOf(ServerMessage message) => message.messageType != 'text'
    ? null
    : _previewUrl
          .allMatches(message.content)
          .map((match) => match.group(0)!)
          .where((url) => !url.contains('aethrowire.com/invite/'))
          .firstOrNull;

class ServerLinkPreview extends ConsumerStatefulWidget {
  const ServerLinkPreview({super.key, required this.url});

  final String url;

  @override
  ConsumerState<ServerLinkPreview> createState() => _ServerLinkPreviewState();
}

class _ServerLinkPreviewState extends ConsumerState<ServerLinkPreview> {
  // Liste tembel kurulduğu için yalnızca ekrana gelen bağlantılar sorulur.
  late final Future<LinkPreviewData?> _preview = ref
      .read(serverRepositoryProvider)
      .linkPreview(widget.url);

  @override
  Widget build(BuildContext context) => FutureBuilder<LinkPreviewData?>(
    future: _preview,
    builder: (context, snapshot) {
      final preview = snapshot.data;
      if (preview == null || preview.title.isEmpty) {
        return const SizedBox.shrink();
      }
      final colors = context.colors;
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(6),
          child: Material(
            color: colors.card,
            child: InkWell(
              onTap: () => openLink(widget.url),
              child: Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  border: Border(
                    left: BorderSide(color: colors.accentSolid, width: 4),
                  ),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          if (preview.siteName.isNotEmpty)
                            Text(
                              preview.siteName,
                              style: TextStyle(
                                color: colors.textFaint,
                                fontSize: 12,
                              ),
                            ),
                          Text(
                            preview.title,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: colors.primary,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          if (preview.description.isNotEmpty)
                            Text(
                              preview.description,
                              maxLines: 3,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: colors.textMuted,
                                fontSize: 13,
                              ),
                            ),
                        ],
                      ),
                    ),
                    if (preview.image != null) ...[
                      const SizedBox(width: 12),
                      ClipRRect(
                        borderRadius: BorderRadius.circular(6),
                        child: Image.memory(
                          preview.image!,
                          width: 76,
                          height: 76,
                          fit: BoxFit.cover,
                          cacheWidth: 300,
                          errorBuilder: (_, _, _) => const SizedBox.shrink(),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
      );
    },
  );
}

// ---- Bahsetme önerileri ----

class MentionSuggestion {
  const MentionSuggestion({
    required this.value,
    required this.label,
    required this.hint,
    this.avatarUrl,
    this.color,
  });

  /// Metne yazılan ad (`@` hariç)
  final String value;
  final String label;
  final String hint;
  final String? avatarUrl;

  /// Doluysa rol ya da @everyone
  final String? color;
}

final _mentionQuery = RegExp(r'(?:^|\s)@([\p{L}\p{N}_.-]*)$', unicode: true);

/// İmleçten önce yazılmakta olan `@…`; yoksa null.
({int start, String query})? activeMention(TextEditingValue value) {
  final selection = value.selection;
  if (!selection.isValid || !selection.isCollapsed) return null;
  final before = value.text.substring(0, selection.start);
  final match = _mentionQuery.firstMatch(before);
  if (match == null) return null;
  final query = match.group(1)!;
  return (start: before.length - query.length, query: query);
}

List<MentionSuggestion> suggestMentions(CommunityServer server, String query) {
  final needle = turkishLower(query);
  bool hit(String value) => turkishLower(value).contains(needle);
  return [
    for (final member
        in server.members
            .where((m) => hit(m.user.username) || hit(m.user.displayName))
            .take(8))
      MentionSuggestion(
        value: member.user.username,
        label: member.user.displayName,
        hint: '@${member.user.username}',
        avatarUrl: member.user.avatarUrl,
      ),
    for (final role in server.roles.where((r) => hit(r.name)).take(5))
      MentionSuggestion(
        value: role.name,
        label: '@${role.name}',
        hint: 'Rol',
        color: role.color.isEmpty ? '#99aab5' : role.color,
      ),
    if (server.can('mentionEveryone') && hit('everyone'))
      const MentionSuggestion(
        value: 'everyone',
        label: '@everyone',
        hint: 'Kanalı gören herkes',
        color: '#99aab5',
      ),
  ];
}

/// Yazma alanının üstünde, `@` yazılınca açılan liste.
class MentionSuggestions extends StatelessWidget {
  const MentionSuggestions({
    super.key,
    required this.controller,
    required this.server,
  });

  final TextEditingController controller;
  final CommunityServer server;

  @override
  Widget build(BuildContext context) =>
      ValueListenableBuilder<TextEditingValue>(
        valueListenable: controller,
        builder: (context, value, _) {
          final active = activeMention(value);
          final items = active == null
              ? const <MentionSuggestion>[]
              : suggestMentions(server, active.query);
          if (items.isEmpty) return const SizedBox.shrink();
          final colors = context.colors;
          return Container(
            constraints: const BoxConstraints(maxHeight: 220),
            margin: const EdgeInsets.only(bottom: 8),
            clipBehavior: Clip.antiAlias,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: colors.hairline),
            ),
            child: Material(
              color: colors.panel,
              child: ListView(
                shrinkWrap: true,
                padding: EdgeInsets.zero,
                children: [
                  for (final item in items)
                    ListTile(
                      dense: true,
                      visualDensity: VisualDensity.compact,
                      leading: SizedBox(
                        width: 26,
                        child: Center(
                          child: item.color == null
                              ? TaxAvatar(
                                  name: item.label,
                                  avatarUrl: item.avatarUrl,
                                  radius: 12,
                                )
                              : RoleDot(item.color!),
                        ),
                      ),
                      title: Text(
                        item.label,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                      trailing: Text(
                        item.hint,
                        style: TextStyle(color: colors.textFaint, fontSize: 12),
                      ),
                      onTap: () {
                        controller.selection = TextSelection(
                          baseOffset: active!.start,
                          extentOffset: active.start + active.query.length,
                        );
                        insertText(controller, '${item.value} ');
                      },
                    ),
                ],
              ),
            ),
          );
        },
      );
}

class NewMessagesDivider extends StatelessWidget {
  const NewMessagesDivider({super.key});

  static const _red = Color(0xFFF23F43);

  @override
  Widget build(BuildContext context) {
    final line = Expanded(
      child: Container(height: 1, color: _red.withValues(alpha: 0.6)),
    );
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
      child: Row(
        children: [
          line,
          const Padding(
            padding: EdgeInsets.symmetric(horizontal: 8),
            child: Text(
              'Yeni mesajlar',
              style: TextStyle(
                color: _red,
                fontSize: 11.5,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          line,
        ],
      ),
    );
  }
}

class MentionBadge extends StatelessWidget {
  const MentionBadge(this.count, {super.key});

  final int count;

  @override
  Widget build(BuildContext context) => Badge(
    backgroundColor: const Color(0xFFF23F43),
    textColor: Colors.white,
    label: Text(
      count > 99 ? '99+' : '$count',
      semanticsLabel: '$count bahsetme',
    ),
  );
}
