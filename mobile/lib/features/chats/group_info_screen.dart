import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../profile/mini_profile.dart';
import 'chat_models.dart';

final groupMembersProvider = FutureProvider.family<List<GroupMember>, int>((
  ref,
  groupId,
) async {
  return ref.watch(chatRepositoryProvider).fetchGroupMembers(groupId);
});

class GroupInfoScreen extends ConsumerStatefulWidget {
  const GroupInfoScreen({super.key, required this.conversation});

  final Conversation conversation;

  @override
  ConsumerState<GroupInfoScreen> createState() => _GroupInfoScreenState();
}

class _GroupInfoScreenState extends ConsumerState<GroupInfoScreen> {
  late final TextEditingController _nameController;
  late final TextEditingController _descriptionController;
  bool _shareable = false;

  @override
  void initState() {
    super.initState();
    _nameController = TextEditingController(text: widget.conversation.name);
    _descriptionController = TextEditingController(
      text: widget.conversation.description ?? '',
    );
    _shareable = widget.conversation.isShareable;
  }

  @override
  void dispose() {
    _nameController.dispose();
    _descriptionController.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    await ref
        .read(chatRepositoryProvider)
        .updateGroup(
          groupId: widget.conversation.id,
          name: _nameController.text.trim(),
          description: _descriptionController.text.trim(),
          isShareable: _shareable,
        );
    if (!mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(const SnackBar(content: Text('Grup güncellendi')));
  }

  @override
  Widget build(BuildContext context) {
    final members = ref.watch(groupMembersProvider(widget.conversation.id));
    final colors = context.colors;

    return Scaffold(
      appBar: AppBar(title: const Text('Grup Bilgileri')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          TaxSection(
            title: 'Grup',
            subtitle:
                '${widget.conversation.memberCount ?? 0} / ${widget.conversation.maxMembers ?? 100} üye',
            child: Column(
              children: [
                TaxAvatar(
                  name: widget.conversation.name,
                  avatarUrl: widget.conversation.avatarUrl,
                  radius: 42,
                ),
                const SizedBox(height: 16),
                TextField(
                  controller: _nameController,
                  decoration: const InputDecoration(labelText: 'Grup adı'),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _descriptionController,
                  maxLines: 3,
                  decoration: const InputDecoration(labelText: 'Açıklama'),
                ),
                const SizedBox(height: 8),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Paylaşılabilir grup'),
                  subtitle: const Text('Davet kodu ile katılım'),
                  value: _shareable,
                  onChanged: (value) => setState(() => _shareable = value),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () => _openAvatarNotice(context),
                        icon: const Icon(Icons.photo_camera_outlined),
                        label: const Text('Fotoğraf Değiştir'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: FilledButton.icon(
                        onPressed: _save,
                        icon: const Icon(Icons.save_outlined),
                        label: const Text('Kaydet'),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          TaxSection(
            title: 'Üyeler',
            trailing: IconButton.filled(
              icon: const Icon(Icons.person_add_alt_1),
              onPressed: _openAddMemberSheet,
            ),
            child: members.when(
              data: (items) => Column(
                children: [
                  for (final member in items)
                    ListTile(
                      onTap: () => showMiniProfile(member.userId),
                      contentPadding: EdgeInsets.zero,
                      leading: TaxAvatar(
                        name: member.visibleName,
                        avatarUrl: member.avatarUrl,
                        status: member.status,
                      ),
                      title: Text(member.visibleName),
                      subtitle: Text('@${member.username} • ${member.role}'),
                      trailing: PopupMenuButton<String>(
                        onSelected: (value) async {
                          if (value == 'remove') {
                            await ref
                                .read(chatRepositoryProvider)
                                .removeGroupMember(
                                  groupId: widget.conversation.id,
                                  userId: member.userId,
                                );
                          } else {
                            await ref
                                .read(chatRepositoryProvider)
                                .updateGroupMemberRole(
                                  groupId: widget.conversation.id,
                                  userId: member.userId,
                                  role: value,
                                );
                          }
                          ref.invalidate(
                            groupMembersProvider(widget.conversation.id),
                          );
                        },
                        itemBuilder: (_) => const [
                          PopupMenuItem(
                            value: 'admin',
                            child: Text('Admin yap'),
                          ),
                          PopupMenuItem(
                            value: 'moderator',
                            child: Text('Moderatör yap'),
                          ),
                          PopupMenuItem(
                            value: 'member',
                            child: Text('Üye yap'),
                          ),
                          PopupMenuDivider(),
                          PopupMenuItem(
                            value: 'remove',
                            child: Text('Gruptan çıkar'),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
              error: (_, __) => const Text('Üyeler yüklenemedi'),
              loading: () => const Center(child: CircularProgressIndicator()),
            ),
          ),
          const SizedBox(height: 14),
          TaxSection(
            title: 'Davet Kodu',
            subtitle: 'Geçerlilik, kullanım limiti ve tek kullanımlık davet.',
            child: _InviteControls(groupId: widget.conversation.id),
          ),
          const SizedBox(height: 14),
          TaxSection(
            title: 'Grup Emojileri',
            subtitle: 'Bu grubun özel emoji paketi.',
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    TaxBadge(label: ':aethrowire:', color: colors.primary),
                    TaxBadge(label: ':team:', color: colors.success),
                    TaxBadge(label: ':ship:', color: colors.info),
                  ],
                ),
                const SizedBox(height: 12),
                OutlinedButton.icon(
                  onPressed: () => _openAvatarNotice(context),
                  icon: const Icon(Icons.add_reaction_outlined),
                  label: const Text('Emoji Yükle'),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          const TaxSection(
            title: 'Takvim ve Hatırlatıcılar',
            subtitle: 'Planlı aramalar ve paylaşılan tarihler.',
            child: TaxEmptyMini(
              text: 'Henüz takvim veya hatırlatıcı paylaşımı yok',
            ),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () async {
                    await ref
                        .read(chatRepositoryProvider)
                        .leaveGroup(widget.conversation.id);
                    if (context.mounted) Navigator.of(context).pop();
                  },
                  icon: const Icon(Icons.logout),
                  label: const Text('Gruptan Ayrıl'),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  void _openAvatarNotice(BuildContext context) {
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Dosya seçimi şu anda başlatılamadı')),
    );
  }

  void _openAddMemberSheet() {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _AddMemberSheet(groupId: widget.conversation.id),
    );
  }
}

class _InviteControls extends StatefulWidget {
  const _InviteControls({required this.groupId});

  final int groupId;

  @override
  State<_InviteControls> createState() => _InviteControlsState();
}

class _InviteControlsState extends State<_InviteControls> {
  final _expiryController = TextEditingController();
  final _maxUsesController = TextEditingController();
  bool _singleUse = false;
  Map<String, dynamic>? _invite;
  bool _loading = false;

  @override
  void dispose() {
    _expiryController.dispose();
    _maxUsesController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Consumer(
      builder: (context, ref, _) {
        return Column(
          children: [
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _expiryController,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'Geçerlilik (dk)',
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    controller: _maxUsesController,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'Kullanım limiti',
                    ),
                  ),
                ),
              ],
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Tek kullanımlık yap'),
              value: _singleUse,
              onChanged: (value) => setState(() => _singleUse = value),
            ),
            FilledButton.icon(
              onPressed: _loading
                  ? null
                  : () async {
                      setState(() => _loading = true);
                      final invite = await ref
                          .read(chatRepositoryProvider)
                          .createInvite(
                            groupId: widget.groupId,
                            expiresInMinutes: int.tryParse(
                              _expiryController.text.trim(),
                            ),
                            maxUses: int.tryParse(
                              _maxUsesController.text.trim(),
                            ),
                            singleUse: _singleUse,
                          );
                      setState(() {
                        _invite = invite;
                        _loading = false;
                      });
                    },
              icon: const Icon(Icons.link),
              label: const Text('Kod Oluştur'),
            ),
            if (_invite != null) ...[
              const SizedBox(height: 12),
              SelectableText(
                (_invite!['token'] ??
                        _invite!['code'] ??
                        _invite!['inviteCode'] ??
                        '')
                    .toString(),
                textAlign: TextAlign.center,
                style: const TextStyle(fontWeight: FontWeight.w900),
              ),
            ],
          ],
        );
      },
    );
  }
}

class _AddMemberSheet extends ConsumerStatefulWidget {
  const _AddMemberSheet({required this.groupId});

  final int groupId;

  @override
  ConsumerState<_AddMemberSheet> createState() => _AddMemberSheetState();
}

class _AddMemberSheetState extends ConsumerState<_AddMemberSheet> {
  final _controller = TextEditingController();
  List<UserSearchResult> _results = [];
  bool _loading = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _search() async {
    final query = _controller.text.trim();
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
        top: 4,
        bottom: MediaQuery.of(context).viewInsets.bottom + 18,
      ),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TaxSection(
              title: 'Üye Ekle',
              child: Column(
                children: [
                  TaxSearchField(
                    controller: _controller,
                    hint: 'Kullanıcı ara...',
                    onSubmitted: (_) => _search(),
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
            const SizedBox(height: 8),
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
                  icon: const Icon(Icons.add),
                  onPressed: () async {
                    await ref
                        .read(chatRepositoryProvider)
                        .addGroupMember(
                          groupId: widget.groupId,
                          userId: user.id,
                        );
                    ref.invalidate(groupMembersProvider(widget.groupId));
                    if (context.mounted) Navigator.of(context).pop();
                  },
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class TaxEmptyMini extends StatelessWidget {
  const TaxEmptyMini({super.key, required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: colors.surfaceAlt,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: colors.border),
      ),
      child: Text(text, style: TextStyle(color: colors.textMuted)),
    );
  }
}
