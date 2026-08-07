import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import 'chat_models.dart';
import 'chat_providers.dart';
import 'chat_repository.dart';
import 'chat_screen.dart';

enum ChatListView { chats, groups }

class ChatListScreen extends ConsumerStatefulWidget {
  const ChatListScreen({super.key, this.view = ChatListView.chats});

  final ChatListView view;

  static void openNewChat(BuildContext context) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => const _UserSearchSheet(mode: _UserSearchMode.newChat),
    );
  }

  static void openAddFriend(BuildContext context) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => const _UserSearchSheet(mode: _UserSearchMode.addFriend),
    );
  }

  static void openCreateGroup(BuildContext context) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => const _CreateGroupSheet(),
    );
  }

  static void openJoinInvite(BuildContext context) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => const _JoinInviteSheet(),
    );
  }

  @override
  ConsumerState<ChatListScreen> createState() => _ChatListScreenState();
}

class _ChatListScreenState extends ConsumerState<ChatListScreen> {
  final _searchController = TextEditingController();
  String _query = '';

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  bool _isUnauthorizedError(Object error) {
    return error is ChatRepositoryException && error.statusCode == 401;
  }

  Widget _buildErrorState(Object error) {
    if (_isUnauthorizedError(error)) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        ref.read(authControllerProvider.notifier).logout();
      });
    }

    return TaxEmptyState(
      icon: Icons.cloud_off_outlined,
      title: 'Sohbetler yüklenemedi',
      subtitle: _isUnauthorizedError(error)
          ? 'Oturum süresi doldu. Giriş ekranına yönlendiriliyorsunuz.'
          : error.toString(),
      action: _isUnauthorizedError(error)
          ? null
          : OutlinedButton.icon(
              onPressed: () => ref.invalidate(chatListProvider),
              icon: const Icon(Icons.refresh),
              label: const Text('Tekrar Dene'),
            ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final conversations = ref.watch(chatListProvider);
    final auth = ref.watch(authControllerProvider);
    final colors = context.colors;
    final showGroups = widget.view == ChatListView.groups;

    return Scaffold(
      backgroundColor: colors.sidebar,
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () async => ref.invalidate(chatListProvider),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 104),
            children: [
              _ProfileStrip(
                name:
                    auth.user?.displayName ??
                    auth.user?.username ??
                    'Kullanıcı',
                avatarUrl: auth.user?.avatarUrl,
                status: auth.user?.status ?? 'online',
                onStatus: _openStatusSheet,
                onInvite: () => ChatListScreen.openJoinInvite(context),
                onRefresh: () => ref.invalidate(chatListProvider),
              ),
              const SizedBox(height: 14),
              TaxSearchField(
                controller: _searchController,
                hint: 'Sohbet ara...',
                onChanged: (value) =>
                    setState(() => _query = value.trim().toLowerCase()),
              ),
              const SizedBox(height: 14),
              conversations.when(
                data: (items) {
                  final filtered =
                      items.where((conversation) {
                        final typeOk = showGroups
                            ? conversation.isGroup
                            : !conversation.isGroup;
                        final queryOk =
                            _query.isEmpty ||
                            conversation.name.toLowerCase().contains(_query) ||
                            (conversation.lastMessage?.content ?? '')
                                .toLowerCase()
                                .contains(_query);
                        return typeOk && queryOk;
                      }).toList()..sort((a, b) {
                        if (a.isPinned != b.isPinned) {
                          return a.isPinned ? -1 : 1;
                        }
                        final aTime =
                            a.lastMessageAt ??
                            DateTime.fromMillisecondsSinceEpoch(0);
                        final bTime =
                            b.lastMessageAt ??
                            DateTime.fromMillisecondsSinceEpoch(0);
                        return bTime.compareTo(aTime);
                      });

                  if (filtered.isEmpty) {
                    return TaxEmptyState(
                      icon: showGroups
                          ? Icons.groups_outlined
                          : Icons.forum_outlined,
                      title: showGroups ? 'Henüz grup yok' : 'Henüz sohbet yok',
                      subtitle: showGroups
                          ? 'Grup oluşturabilir veya davet kodu ile katılabilirsiniz.'
                          : 'Yeni sohbet başlatmak için ekle butonunu kullanın.',
                      action: FilledButton.icon(
                        onPressed: showGroups
                            ? () => ChatListScreen.openCreateGroup(context)
                            : () => ChatListScreen.openNewChat(context),
                        icon: const Icon(Icons.add),
                        label: Text(
                          showGroups ? 'Grup Oluştur' : 'Yeni Sohbet',
                        ),
                      ),
                    );
                  }

                  return _ConversationList(
                    title: showGroups ? 'Gruplar' : 'Kişisel Sohbetler',
                    count: filtered.length,
                    onAdd: showGroups
                        ? () => ChatListScreen.openCreateGroup(context)
                        : () => ChatListScreen.openNewChat(context),
                    children: [
                      for (final conversation in filtered)
                        _ConversationTile(
                          conversation: conversation,
                          onTap: () {
                            Navigator.of(context).push(
                              MaterialPageRoute(
                                builder: (_) =>
                                    ChatScreen(conversation: conversation),
                              ),
                            );
                          },
                        ),
                    ],
                  );
                },
                error: (error, stackTrace) => _buildErrorState(error),
                loading: () => Center(
                  child: Padding(
                    padding: const EdgeInsets.all(32),
                    child: CircularProgressIndicator(color: colors.primary),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _openStatusSheet() {
    showModalBottomSheet(
      context: context,
      showDragHandle: true,
      builder: (_) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 18),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              for (final entry in const [
                ('online', 'Çevrimiçi', Icons.circle),
                ('away', 'Uzakta', Icons.schedule),
                ('busy', 'Rahatsız Etmeyin', Icons.do_not_disturb_on),
                ('offline', 'Görünmez', Icons.visibility_off),
              ])
                TaxActionTile(
                  icon: entry.$3,
                  title: entry.$2,
                  onTap: () async {
                    Navigator.of(context).pop();
                    await ref
                        .read(userRepositoryProvider)
                        .updateStatus(entry.$1);
                    ref.invalidate(chatListProvider);
                  },
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ProfileStrip extends StatelessWidget {
  const _ProfileStrip({
    required this.name,
    required this.avatarUrl,
    required this.status,
    required this.onStatus,
    required this.onInvite,
    required this.onRefresh,
  });

  final String name;
  final String? avatarUrl;
  final String status;
  final VoidCallback onStatus;
  final VoidCallback onInvite;
  final VoidCallback onRefresh;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Card(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
        child: Row(
          children: [
            Expanded(
              child: InkWell(
                onTap: onStatus,
                borderRadius: BorderRadius.circular(12),
                child: Row(
                  children: [
                    TaxAvatar(
                      name: name,
                      avatarUrl: avatarUrl,
                      status: status,
                      radius: 23,
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontWeight: FontWeight.w900),
                          ),
                          Text(
                            formatStatus(status),
                            style: TextStyle(
                              color: colors.textMuted,
                              fontSize: 12,
                            ),
                          ),
                        ],
                      ),
                    ),
                    Icon(Icons.expand_more, color: colors.textMuted),
                  ],
                ),
              ),
            ),
            IconButton(
              tooltip: 'Davetle katıl',
              icon: const Icon(Icons.link),
              color: colors.textMuted,
              onPressed: onInvite,
            ),
            IconButton(
              tooltip: 'Yenile',
              icon: const Icon(Icons.refresh),
              color: colors.textMuted,
              onPressed: onRefresh,
            ),
          ],
        ),
      ),
    );
  }
}

class _ConversationList extends StatelessWidget {
  const _ConversationList({
    required this.title,
    required this.count,
    required this.onAdd,
    required this.children,
  });

  final String title;
  final int count;
  final VoidCallback onAdd;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 4, 4, 8),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title.toUpperCase(),
                      style: TextStyle(
                        color: colors.textMuted,
                        fontSize: 12,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      '$count kayıt',
                      style: TextStyle(color: colors.textFaint, fontSize: 12),
                    ),
                  ],
                ),
              ),
              IconButton.filled(
                tooltip: title == 'Gruplar' ? 'Grup oluştur' : 'Yeni sohbet',
                icon: const Icon(Icons.add),
                onPressed: onAdd,
              ),
            ],
          ),
        ),
        ...children,
      ],
    );
  }
}

class _ConversationTile extends StatelessWidget {
  const _ConversationTile({required this.conversation, required this.onTap});

  final Conversation conversation;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final lastMessage = conversation.lastMessage;
    final preview =
        lastMessage?.content ??
        lastMessage?.fileName ??
        (lastMessage == null ? 'Henüz mesaj yok' : lastMessage.messageType);
    final time = conversation.lastMessageAt != null
        ? DateFormat('HH:mm').format(conversation.lastMessageAt!.toLocal())
        : '';

    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          child: Row(
            children: [
              TaxAvatar(
                name: conversation.name,
                avatarUrl: conversation.avatarUrl,
                status: conversation.isGroup ? null : 'online',
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            conversation.name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontWeight: FontWeight.w800),
                          ),
                        ),
                        if (conversation.isPinned) ...[
                          const SizedBox(width: 6),
                          Icon(
                            Icons.push_pin,
                            size: 14,
                            color: colors.textFaint,
                          ),
                        ],
                        if (time.isNotEmpty) ...[
                          const SizedBox(width: 8),
                          Text(
                            time,
                            style: TextStyle(
                              color: colors.textFaint,
                              fontSize: 12,
                            ),
                          ),
                        ],
                      ],
                    ),
                    const SizedBox(height: 4),
                    Row(
                      children: [
                        if (conversation.isMuted) ...[
                          Icon(
                            Icons.notifications_off_outlined,
                            size: 14,
                            color: colors.textFaint,
                          ),
                          const SizedBox(width: 4),
                        ],
                        Expanded(
                          child: Text(
                            preview,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: colors.textMuted,
                              fontSize: 13,
                            ),
                          ),
                        ),
                        if (conversation.unreadCount > 0) ...[
                          const SizedBox(width: 8),
                          Container(
                            constraints: const BoxConstraints(minWidth: 20),
                            height: 20,
                            padding: const EdgeInsets.symmetric(horizontal: 6),
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: colors.primary,
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Text(
                              '${conversation.unreadCount}',
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 11,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ),
                        ],
                      ],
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

enum _UserSearchMode { newChat, addFriend }

class _UserSearchSheet extends ConsumerStatefulWidget {
  const _UserSearchSheet({required this.mode});

  final _UserSearchMode mode;

  @override
  ConsumerState<_UserSearchSheet> createState() => _UserSearchSheetState();
}

class _UserSearchSheetState extends ConsumerState<_UserSearchSheet> {
  final _controller = TextEditingController();
  final _noteController = TextEditingController();
  List<UserSearchResult> _results = [];
  bool _loading = false;

  @override
  void dispose() {
    _controller.dispose();
    _noteController.dispose();
    super.dispose();
  }

  Future<void> _search() async {
    final query = _controller.text.trim();
    if (query.isEmpty) return;
    setState(() => _loading = true);
    try {
      final repo = ref.read(chatRepositoryProvider);
      final results = await repo.searchUsers(query);
      setState(() => _results = results);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final currentUser = ref.watch(authControllerProvider).user;
    return Padding(
      padding: EdgeInsets.only(
        bottom: MediaQuery.of(context).viewInsets.bottom + 18,
        left: 16,
        right: 16,
        top: 4,
      ),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TaxSection(
              title: widget.mode == _UserSearchMode.addFriend
                  ? 'Arkadaş Ekle'
                  : 'Yeni Sohbet',
              child: Column(
                children: [
                  TaxSearchField(
                    controller: _controller,
                    hint: 'Kullanıcı ara...',
                    onSubmitted: (_) => _search(),
                  ),
                  if (widget.mode == _UserSearchMode.addFriend) ...[
                    const SizedBox(height: 10),
                    TextField(
                      controller: _noteController,
                      maxLines: 2,
                      decoration: const InputDecoration(
                        labelText: 'İstek notu',
                      ),
                    ),
                  ],
                  const SizedBox(height: 12),
                  FilledButton.icon(
                    onPressed: _loading ? null : _search,
                    icon: const Icon(Icons.search),
                    label: const Text('Ara'),
                  ),
                ],
              ),
            ),
            if (_loading) const LinearProgressIndicator(minHeight: 2),
            for (final user in _results)
              if (currentUser == null || user.id != currentUser.id)
                ListTile(
                  leading: TaxAvatar(
                    name: user.visibleName,
                    avatarUrl: user.avatarUrl,
                    status: user.status,
                  ),
                  title: Text(user.visibleName),
                  subtitle: Text('@${user.username}'),
                  trailing: Icon(
                    widget.mode == _UserSearchMode.addFriend
                        ? Icons.person_add_alt_1
                        : Icons.chat_bubble_outline,
                  ),
                  onTap: () async {
                    if (widget.mode == _UserSearchMode.addFriend) {
                      await ref
                          .read(userRepositoryProvider)
                          .sendFriendRequest(
                            userId: user.id,
                            message: _noteController.text.trim(),
                          );
                      if (context.mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text('İstek gönderildi')),
                        );
                      }
                    } else {
                      final convo = await ref
                          .read(chatRepositoryProvider)
                          .createConversation(user.id);
                      if (convo != null && context.mounted) {
                        Navigator.of(context).pop();
                        Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) => ChatScreen(conversation: convo),
                          ),
                        );
                      }
                    }
                  },
                ),
          ],
        ),
      ),
    );
  }
}

class _CreateGroupSheet extends ConsumerStatefulWidget {
  const _CreateGroupSheet();

  @override
  ConsumerState<_CreateGroupSheet> createState() => _CreateGroupSheetState();
}

class _CreateGroupSheetState extends ConsumerState<_CreateGroupSheet> {
  final _nameController = TextEditingController();
  final _descController = TextEditingController();
  final _searchController = TextEditingController();
  final List<UserSearchResult> _selected = [];
  List<UserSearchResult> _results = [];
  bool _loading = false;

  @override
  void dispose() {
    _nameController.dispose();
    _descController.dispose();
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _search() async {
    final query = _searchController.text.trim();
    if (query.isEmpty) return;
    setState(() => _loading = true);
    try {
      final results = await ref.read(chatRepositoryProvider).searchUsers(query);
      setState(() => _results = results);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _createGroup() async {
    final name = _nameController.text.trim();
    if (name.isEmpty) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Grup adı gerekli')));
      return;
    }
    await ref
        .read(chatRepositoryProvider)
        .createGroup(
          name: name,
          description: _descController.text.trim(),
          memberIds: _selected.map((u) => u.id).toList(),
        );
    ref.invalidate(chatListProvider);
    if (context.mounted) {
      Navigator.of(context).pop();
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Grup oluşturuldu')));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(
        bottom: MediaQuery.of(context).viewInsets.bottom + 18,
        left: 16,
        right: 16,
        top: 4,
      ),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TaxSection(
              title: 'Grup Oluştur',
              child: Column(
                children: [
                  TextField(
                    controller: _nameController,
                    decoration: const InputDecoration(labelText: 'Grup adı'),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _descController,
                    maxLines: 2,
                    decoration: const InputDecoration(
                      labelText: 'Açıklama (opsiyonel)',
                    ),
                  ),
                  const SizedBox(height: 12),
                  TaxSearchField(
                    controller: _searchController,
                    hint: 'Üye ekle...',
                    onSubmitted: (_) => _search(),
                  ),
                  const SizedBox(height: 10),
                  FilledButton.icon(
                    onPressed: _loading ? null : _search,
                    icon: const Icon(Icons.search),
                    label: const Text('Ara'),
                  ),
                  if (_selected.isNotEmpty) ...[
                    const SizedBox(height: 10),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [
                        for (final user in _selected)
                          Chip(
                            label: Text(user.visibleName),
                            onDeleted: () =>
                                setState(() => _selected.remove(user)),
                          ),
                      ],
                    ),
                  ],
                  const SizedBox(height: 12),
                  FilledButton(
                    onPressed: _createGroup,
                    child: const Text('Grubu Oluştur'),
                  ),
                ],
              ),
            ),
            if (_loading) const LinearProgressIndicator(minHeight: 2),
            for (final user in _results)
              ListTile(
                leading: TaxAvatar(
                  name: user.visibleName,
                  avatarUrl: user.avatarUrl,
                  status: user.status,
                ),
                title: Text(user.visibleName),
                subtitle: Text('@${user.username}'),
                trailing: _selected.any((u) => u.id == user.id)
                    ? const Icon(Icons.check)
                    : const Icon(Icons.add),
                onTap: () {
                  setState(() {
                    if (_selected.any((u) => u.id == user.id)) {
                      _selected.removeWhere((u) => u.id == user.id);
                    } else {
                      _selected.add(user);
                    }
                  });
                },
              ),
          ],
        ),
      ),
    );
  }
}

class _JoinInviteSheet extends ConsumerStatefulWidget {
  const _JoinInviteSheet();

  @override
  ConsumerState<_JoinInviteSheet> createState() => _JoinInviteSheetState();
}

class _JoinInviteSheetState extends ConsumerState<_JoinInviteSheet> {
  final _controller = TextEditingController();
  bool _loading = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _join() async {
    final token = _controller.text.trim();
    if (token.isEmpty) return;
    setState(() => _loading = true);
    try {
      await ref.read(chatRepositoryProvider).joinInvite(token);
      ref.invalidate(chatListProvider);
      if (!mounted) return;
      Navigator.of(context).pop();
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Gruba katıldınız')));
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(const SnackBar(content: Text('Davet kodu geçersiz')));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(
        left: 16,
        right: 16,
        top: 4,
        bottom: MediaQuery.of(context).viewInsets.bottom + 18,
      ),
      child: TaxSection(
        title: 'Davet Kodu',
        subtitle: 'Paylaşılan grup davet kodunu girin.',
        child: Column(
          children: [
            TextField(
              controller: _controller,
              decoration: const InputDecoration(labelText: 'Kod'),
            ),
            const SizedBox(height: 12),
            FilledButton.icon(
              onPressed: _loading ? null : _join,
              icon: const Icon(Icons.login),
              label: const Text('Katıl'),
            ),
          ],
        ),
      ),
    );
  }
}
