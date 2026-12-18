import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../chats/chat_models.dart';
import '../chats/chat_screen.dart';
import '../profile/full_profile_screen.dart';
import '../profile/mini_profile.dart';
import '../users/user_repository.dart';

final contactsProvider = FutureProvider<List<ContactInfo>>((ref) async {
  return ref.watch(userRepositoryProvider).fetchContacts();
});

final friendRequestsProvider = FutureProvider<List<FriendRequestInfo>>((
  ref,
) async {
  return ref.watch(userRepositoryProvider).fetchFriendRequests();
});

class FriendsScreen extends ConsumerStatefulWidget {
  const FriendsScreen({super.key});

  @override
  ConsumerState<FriendsScreen> createState() => _FriendsScreenState();
}

class _FriendsScreenState extends ConsumerState<FriendsScreen> {
  final _searchController = TextEditingController();
  String _query = '';

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final contacts = ref.watch(contactsProvider);
    final requests = ref.watch(friendRequestsProvider);
    final colors = context.colors;

    return Scaffold(
      backgroundColor: colors.sidebar,
      appBar: AppBar(
        title: const Text('Arkadaşlar'),
        actions: [
          IconButton(
            tooltip: 'Arkadaş ekle',
            icon: const Icon(Icons.person_add_alt_1),
            onPressed: () => _openAddFriendSheet(context),
          ),
          IconButton(
            tooltip: 'Yenile',
            icon: const Icon(Icons.refresh),
            onPressed: () {
              ref.invalidate(contactsProvider);
              ref.invalidate(friendRequestsProvider);
            },
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(contactsProvider);
          ref.invalidate(friendRequestsProvider);
        },
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
          children: [
            Card(
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Row(
                  children: [
                    Container(
                      width: 44,
                      height: 44,
                      decoration: BoxDecoration(color: colors.info.withValues(alpha: .12), borderRadius: BorderRadius.circular(13)),
                      child: Icon(Icons.people_outline, color: colors.info),
                    ),
                    const SizedBox(width: 12),
                    const Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('Arkadaşların', style: TextStyle(fontWeight: FontWeight.w900)), Text('Mesajlaş veya arama başlat', style: TextStyle(fontSize: 12))])),
                    IconButton.filled(onPressed: () => _openAddFriendSheet(context), icon: const Icon(Icons.person_add_alt_1)),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 12),
            TaxSearchField(
              controller: _searchController,
              hint: 'Arkadaş ara...',
              onChanged: (value) => setState(() => _query = value.trim().toLowerCase()),
            ),
            const SizedBox(height: 14),
            requests.when(
              data: (items) => _RequestSection(
                requests: items,
                onChanged: () {
                  ref.invalidate(friendRequestsProvider);
                  ref.invalidate(contactsProvider);
                },
              ),
              error: (_, __) => const SizedBox.shrink(),
              loading: () => const LinearProgressIndicator(minHeight: 2),
            ),
            const SizedBox(height: 14),
            contacts.when(
              data: (items) {
                final filtered = _query.isEmpty
                    ? items
                    : items
                          .where(
                            (item) =>
                                item.visibleName.toLowerCase().contains(
                                  _query,
                                ) ||
                                item.username.toLowerCase().contains(_query),
                          )
                          .toList();
                if (filtered.isEmpty) {
                  return TaxEmptyState(
                    icon: Icons.people_outline,
                    title: 'Henüz arkadaş yok',
                    subtitle:
                        'Arkadaş bulmak için üstteki ekle butonunu kullanın.',
                    action: FilledButton.icon(
                      onPressed: () => _openAddFriendSheet(context),
                      icon: const Icon(Icons.person_add_alt_1),
                      label: const Text('Arkadaş Bul'),
                    ),
                  );
                }
                return TaxSection(
                  title: 'Arkadaşlarım',
                  subtitle: '${filtered.length} kişi',
                  child: Column(
                    children: [
                      for (final contact in filtered)
                        _ContactTile(
                          contact: contact,
                          onChanged: () => ref.invalidate(contactsProvider),
                        ),
                    ],
                  ),
                );
              },
              error: (_, __) => const TaxEmptyState(
                icon: Icons.error_outline,
                title: 'Arkadaşlar yüklenemedi',
                subtitle: 'Lütfen tekrar deneyin.',
              ),
              loading: () => const Center(
                child: Padding(
                  padding: EdgeInsets.all(28),
                  child: CircularProgressIndicator(),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _openAddFriendSheet(BuildContext context) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => const _AddFriendSheet(),
    );
  }
}

class _RequestSection extends ConsumerWidget {
  const _RequestSection({required this.requests, required this.onChanged});

  final List<FriendRequestInfo> requests;
  final VoidCallback onChanged;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (requests.isEmpty) return const SizedBox.shrink();
    final colors = context.colors;
    return TaxSection(
      title: 'Gelen İstekler',
      trailing: TaxBadge(label: '${requests.length}', color: colors.error),
      child: Column(
        children: [
          for (final request in requests)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: GestureDetector(
                onTap: () => showMiniProfile(request.userId),
                child: TaxAvatar(
                  name: request.visibleName,
                  avatarUrl: request.avatarUrl,
                  radius: 22,
                ),
              ),
              title: Text(request.visibleName),
              subtitle: Text(
                [
                  '@${request.username}',
                  if (request.message?.isNotEmpty == true) request.message!,
                ].join(' • '),
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
              ),
              trailing: Wrap(
                spacing: 6,
                children: [
                  IconButton.filled(
                    tooltip: 'Kabul et',
                    icon: const Icon(Icons.check),
                    onPressed: () async {
                      await ref
                          .read(userRepositoryProvider)
                          .acceptFriendRequest(request.id);
                      onChanged();
                    },
                  ),
                  IconButton.outlined(
                    tooltip: 'Reddet',
                    icon: const Icon(Icons.close),
                    onPressed: () async {
                      await ref
                          .read(userRepositoryProvider)
                          .rejectFriendRequest(request.id);
                      onChanged();
                    },
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _ContactTile extends ConsumerWidget {
  const _ContactTile({required this.contact, required this.onChanged});

  final ContactInfo contact;
  final VoidCallback onChanged;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = context.colors;
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: ListTile(
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
      leading: GestureDetector(
        onTap: () => showMiniProfile(contact.userId),
        child: TaxAvatar(
          name: contact.visibleName,
          avatarUrl: contact.avatarUrl,
          status: contact.status ?? 'offline',
        ),
      ),
      title: Row(
        children: [
          Expanded(child: Text(contact.visibleName)),
          if (contact.isFavorite)
            Icon(Icons.star, color: colors.warning, size: 16),
        ],
      ),
      subtitle: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('@${contact.username} • ${formatStatus(contact.status)}'),
          if (contact.note?.isNotEmpty == true)
            Text(contact.note!, maxLines: 1, overflow: TextOverflow.ellipsis),
          if (contact.tags.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 5),
              child: Wrap(
                spacing: 5,
                runSpacing: 5,
                children: [
                  for (final tag in contact.tags)
                    TaxBadge(
                      label: tag.name,
                      color: _parseColor(tag.color, colors.info),
                    ),
                ],
              ),
            ),
        ],
      ),
      trailing: IconButton(
        icon: const Icon(Icons.more_horiz),
        onPressed: () => _openContactActions(context, ref),
      ),
      onTap: () async {
        final repo = ref.read(chatRepositoryProvider);
        final conversation = await repo.createConversation(contact.userId);
        if (!context.mounted || conversation == null) return;
        Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => ChatScreen(conversation: conversation),
          ),
        );
      },
    ));
  }

  void _openContactActions(BuildContext context, WidgetRef ref) {
    showModalBottomSheet(
      context: context,
      showDragHandle: true,
      builder: (_) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 18),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TaxActionTile(
                icon: Icons.person_outline,
                title: 'Profili görüntüle',
                onTap: () {
                  Navigator.of(context).pop();
                  openFullProfile(contact.userId);
                },
              ),
              TaxActionTile(
                icon: Icons.edit_outlined,
                title: 'Arkadaş Düzenle',
                subtitle: 'Takma ad, not, favori ve etiketler',
                onTap: () {
                  Navigator.of(context).pop();
                  _openEditContactSheet(context, ref);
                },
              ),
              TaxActionTile(
                icon: Icons.block,
                title: 'Engelle',
                destructive: true,
                onTap: () async {
                  Navigator.of(context).pop();
                  await ref
                      .read(userRepositoryProvider)
                      .blockUser(contact.userId);
                  onChanged();
                },
              ),
              TaxActionTile(
                icon: Icons.person_remove_outlined,
                title: 'Arkadaşlıktan Çıkar',
                destructive: true,
                onTap: () async {
                  Navigator.of(context).pop();
                  await ref
                      .read(userRepositoryProvider)
                      .removeContact(contact.id);
                  onChanged();
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _openEditContactSheet(BuildContext context, WidgetRef ref) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _EditContactSheet(contact: contact, onChanged: onChanged),
    );
  }
}

class _AddFriendSheet extends ConsumerStatefulWidget {
  const _AddFriendSheet();

  @override
  ConsumerState<_AddFriendSheet> createState() => _AddFriendSheetState();
}

class _AddFriendSheetState extends ConsumerState<_AddFriendSheet> {
  final _queryController = TextEditingController();
  final _noteController = TextEditingController();
  List<UserSearchResult> _results = [];
  bool _loading = false;

  @override
  void dispose() {
    _queryController.dispose();
    _noteController.dispose();
    super.dispose();
  }

  Future<void> _search() async {
    final query = _queryController.text.trim();
    if (query.isEmpty) return;
    setState(() => _loading = true);
    try {
      final results = await ref.read(chatRepositoryProvider).searchUsers(query);
      setState(() => _results = results);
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
        bottom: MediaQuery.of(context).viewInsets.bottom + 18,
        top: 4,
      ),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TaxSection(
              title: 'Arkadaş Ekle',
              subtitle: 'Kullanıcı adı veya görünen ad ile arayın.',
              child: Column(
                children: [
                  TaxSearchField(
                    controller: _queryController,
                    hint: 'Kullanıcı ara...',
                    onSubmitted: (_) => _search(),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _noteController,
                    maxLines: 2,
                    decoration: const InputDecoration(
                      labelText: 'İstek notu',
                      hintText: 'Kısa bir not yazın',
                    ),
                  ),
                  const SizedBox(height: 12),
                  FilledButton.icon(
                    onPressed: _loading ? null : _search,
                    icon: const Icon(Icons.search),
                    label: const Text('Ara'),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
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
                trailing: IconButton.filled(
                  icon: const Icon(Icons.person_add_alt_1),
                  onPressed: () async {
                    await ref
                        .read(userRepositoryProvider)
                        .sendFriendRequest(
                          userId: user.id,
                          message: _noteController.text.trim(),
                        );
                    if (!context.mounted) return;
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(content: Text('İstek gönderildi')),
                    );
                  },
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _EditContactSheet extends ConsumerStatefulWidget {
  const _EditContactSheet({required this.contact, required this.onChanged});

  final ContactInfo contact;
  final VoidCallback onChanged;

  @override
  ConsumerState<_EditContactSheet> createState() => _EditContactSheetState();
}

class _EditContactSheetState extends ConsumerState<_EditContactSheet> {
  late final TextEditingController _nicknameController;
  late final TextEditingController _noteController;
  bool _favorite = false;

  @override
  void initState() {
    super.initState();
    _nicknameController = TextEditingController(
      text: widget.contact.nickname ?? '',
    );
    _noteController = TextEditingController(text: widget.contact.note ?? '');
    _favorite = widget.contact.isFavorite;
  }

  @override
  void dispose() {
    _nicknameController.dispose();
    _noteController.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    await ref
        .read(userRepositoryProvider)
        .updateContact(
          widget.contact.id,
          nickname: _nicknameController.text.trim(),
          note: _noteController.text.trim(),
          isFavorite: _favorite,
        );
    widget.onChanged();
    if (mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(
        left: 16,
        right: 16,
        bottom: MediaQuery.of(context).viewInsets.bottom + 18,
        top: 4,
      ),
      child: SingleChildScrollView(
        child: TaxSection(
          title: 'Arkadaş Düzenle',
          subtitle: widget.contact.visibleName,
          child: Column(
            children: [
              TextField(
                controller: _nicknameController,
                decoration: const InputDecoration(labelText: 'Takma Ad'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _noteController,
                maxLines: 3,
                decoration: const InputDecoration(labelText: 'Not'),
              ),
              const SizedBox(height: 8),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Favori'),
                value: _favorite,
                onChanged: (value) => setState(() => _favorite = value),
              ),
              const SizedBox(height: 10),
              FilledButton(onPressed: _save, child: const Text('Kaydet')),
            ],
          ),
        ),
      ),
    );
  }
}

Color _parseColor(String value, Color fallback) {
  final cleaned = value.replaceFirst('#', '');
  final parsed = int.tryParse(
    cleaned.length == 6 ? 'FF$cleaned' : cleaned,
    radix: 16,
  );
  return parsed == null ? fallback : Color(parsed);
}
