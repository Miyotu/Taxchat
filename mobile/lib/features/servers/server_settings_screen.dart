import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import '../../core/app_nav.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../profile/mini_profile.dart';
import '../users/user_repository.dart';
import 'server_bot_tab.dart';
import 'server_models.dart';
import 'server_sheets.dart';
import 'server_store.dart';
import 'server_widgets.dart';

const _roleColors = [
  '#99aab5', '#1abc9c', '#2ecc71', '#3498db', '#9b59b6', //
  '#e91e63', '#f1c40f', '#e67e22', '#e74c3c', '#607d8b',
];

/// Yetkiye göre açılan sekmeler: Genel bakış, Roller, Üyeler, Emojiler, Bot,
/// Yasaklar, Denetim kaydı.
class ServerSettingsScreen extends ConsumerWidget {
  const ServerSettingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final server = ref.watch(serverStoreProvider).active;
    final tabs = <(String, Widget)>[
      if (server != null) ...[
        if (server.can('manageServer'))
          (
            'Genel bakış',
            _GeneralTab(key: ValueKey(server.id), server: server),
          ),
        if (server.can('manageRoles')) ('Roller', _RolesTab(server: server)),
        if (const [
          'manageRoles',
          'kickMembers',
          'banMembers',
          'moderateMembers',
        ].any(server.can))
          ('Üyeler', _MembersTab(server: server)),
        if (server.can('manageEmojis'))
          ('Emojiler', _EmojisTab(server: server)),
        if (server.can('manageServer'))
          (
            'Bot',
            ServerBotTab(key: ValueKey('bot${server.id}'), server: server),
          ),
        if (server.can('banMembers')) ('Yasaklar', _BansTab(server: server)),
        if (server.can('viewAuditLog'))
          ('Denetim kaydı', _AuditTab(server: server)),
      ],
    ];
    if (server == null || tabs.isEmpty) {
      return Scaffold(
        appBar: AppBar(title: const Text('Sunucu ayarları')),
        body: const TaxEmptyState(
          icon: Icons.lock_outline,
          title: 'Erişim yok',
          subtitle: 'Bu sunucunun ayarlarını açma yetkin yok.',
        ),
      );
    }
    return DefaultTabController(
      key: ValueKey(tabs.length),
      length: tabs.length,
      child: Scaffold(
        backgroundColor: context.colors.sidebar,
        appBar: AppBar(
          title: Text(server.name),
          bottom: TabBar(
            isScrollable: true,
            tabAlignment: TabAlignment.start,
            tabs: [for (final tab in tabs) Tab(text: tab.$1)],
          ),
        ),
        body: TabBarView(children: [for (final tab in tabs) tab.$2]),
      ),
    );
  }
}

class _GeneralTab extends StatefulWidget {
  const _GeneralTab({super.key, required this.server});

  final CommunityServer server;

  @override
  State<_GeneralTab> createState() => _GeneralTabState();
}

class _GeneralTabState extends State<_GeneralTab> {
  late final _name = TextEditingController(text: widget.server.name);
  bool _busy = false;

  ServerStore get _store => appContainer.read(serverStoreProvider);

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() action, String success) async {
    setState(() => _busy = true);
    try {
      await action();
      await _store.refresh();
      toast(success);
    } catch (error) {
      toast(apiErrorMessage(error, 'Sunucu güncellenemedi'));
    }
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _changeIcon() async {
    final icon = await pickServerIcon();
    if (icon == null || !mounted) return;
    await _run(
      () =>
          _store.repository.updateIcon(widget.server.id, icon.path, icon.name),
      'Sunucu simgesi güncellendi',
    );
  }

  Future<void> _save() async {
    final name = _name.text.trim();
    if (name.isEmpty) {
      toast('Sunucu adı gerekli.');
      return;
    }
    await _run(
      () => _store.repository.rename(widget.server.id, name),
      'Sunucu kaydedildi',
    );
  }

  @override
  Widget build(BuildContext context) => ListView(
    padding: const EdgeInsets.all(18),
    children: [
      Center(
        child: ServerIcon(
          name: widget.server.name,
          iconUrl: widget.server.iconUrl,
          size: 88,
        ),
      ),
      // Simge uç noktası yalnızca sunucu sahibine açık.
      if (widget.server.isOwner)
        Center(
          child: TextButton(
            onPressed: _busy ? null : _changeIcon,
            child: const Text('Simgeyi değiştir'),
          ),
        ),
      const SizedBox(height: 12),
      TextField(
        controller: _name,
        maxLength: 100,
        decoration: const InputDecoration(
          labelText: 'Sunucu adı',
          counterText: '',
        ),
      ),
      const SizedBox(height: 16),
      FilledButton(
        onPressed: _busy ? null : _save,
        child: const Text('Kaydet'),
      ),
    ],
  );
}

class _RolesTab extends StatelessWidget {
  const _RolesTab({required this.server});

  final CommunityServer server;

  Future<void> _create() async {
    final store = appContainer.read(serverStoreProvider);
    try {
      final role = await store.repository.createRole(server.id);
      await store.refresh();
      await pushPage(RoleEditorScreen(serverId: server.id, role: role));
    } catch (error) {
      toast(apiErrorMessage(error, 'Rol oluşturulamadı'));
    }
  }

  @override
  Widget build(BuildContext context) {
    final roles = [...server.roles]
      ..sort((a, b) => b.position.compareTo(a.position));
    return ListView(
      padding: const EdgeInsets.symmetric(vertical: 14),
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: FilledButton.icon(
            onPressed: _create,
            icon: const Icon(Icons.add),
            label: const Text('Rol oluştur'),
          ),
        ),
        const SizedBox(height: 8),
        if (roles.isEmpty) const _Empty('Henüz rol yok.'),
        for (final role in roles)
          ListTile(
            leading: RoleDot(role.color),
            title: Text(role.name),
            subtitle: Text(
              '${server.members.where((m) => m.roleIds.contains(role.id)).length} üye',
            ),
            trailing: const Icon(Icons.chevron_right),
            onTap: () =>
                pushPage(RoleEditorScreen(serverId: server.id, role: role)),
          ),
      ],
    );
  }
}

class _Empty extends StatelessWidget {
  const _Empty(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.all(24),
    child: Text(
      text,
      textAlign: TextAlign.center,
      style: TextStyle(color: context.colors.textMuted),
    ),
  );
}

class RoleEditorScreen extends StatefulWidget {
  const RoleEditorScreen({
    super.key,
    required this.serverId,
    required this.role,
  });

  final int serverId;
  final ServerRole role;

  @override
  State<RoleEditorScreen> createState() => _RoleEditorScreenState();
}

class _RoleEditorScreenState extends State<RoleEditorScreen> {
  late final _name = TextEditingController(text: widget.role.name);
  late final _hex = TextEditingController(text: _color);
  late String _color = widget.role.color.isEmpty
      ? _roleColors.first
      : widget.role.color.toLowerCase();

  // Bu sürümün göstermediği izinler de aynen geri gönderilir; yoksa kaydetmek
  // onları sıfırlardı.
  late final Map<String, bool> _permissions = {...widget.role.permissions};
  bool _busy = false;

  ServerStore get _store => appContainer.read(serverStoreProvider);

  @override
  void dispose() {
    _name.dispose();
    _hex.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() action, String success) async {
    setState(() => _busy = true);
    try {
      await action();
      await _store.refresh();
      if (mounted) Navigator.of(context).pop();
      toast(success);
    } catch (error) {
      toast(apiErrorMessage(error, 'Rol güncellenemedi'));
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _save() async {
    if (_name.text.trim().isEmpty) {
      toast('Rol adı gerekli.');
      return;
    }
    await _run(
      () => _store.repository.updateRole(
        widget.serverId,
        widget.role.id,
        name: _name.text.trim(),
        color: _color,
        permissions: _permissions,
      ),
      'Rol kaydedildi',
    );
  }

  Future<void> _delete() async {
    final ok = await confirmAction(
      context,
      title: 'Rolü sil',
      message:
          '${widget.role.name} rolü silinecek ve tüm üyelerden kaldırılacak.',
      confirmLabel: 'Rolü sil',
    );
    if (!ok) return;
    await _run(
      () => _store.repository.deleteRole(widget.serverId, widget.role.id),
      'Rol silindi',
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Scaffold(
      backgroundColor: colors.sidebar,
      appBar: AppBar(
        title: const Text('Rolü düzenle'),
        actions: [
          TextButton(
            onPressed: _busy ? null : _save,
            child: const Text('Kaydet'),
          ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(18),
          children: [
            TextField(
              controller: _name,
              maxLength: 60,
              decoration: const InputDecoration(
                labelText: 'Rol adı',
                counterText: '',
              ),
            ),
            const SizedBox(height: 18),
            const Kicker('ROL RENGİ'),
            const SizedBox(height: 10),
            Wrap(
              spacing: 10,
              runSpacing: 10,
              children: [
                for (final color in _roleColors)
                  Semantics(
                    button: true,
                    selected: _color == color,
                    label: 'Renk $color',
                    child: InkWell(
                      borderRadius: BorderRadius.circular(10),
                      onTap: () => setState(() {
                        _color = color;
                        _hex.text = color;
                      }),
                      child: Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(
                          color: parseHexColor(color),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(
                            color: _color == color
                                ? colors.text
                                : Colors.transparent,
                            width: 3,
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 20),
            TextField(
              controller: _hex,
              autocorrect: false,
              decoration: InputDecoration(
                labelText: 'Özel renk',
                hintText: '#5865f2',
                prefixIcon: Padding(
                  padding: const EdgeInsets.all(14),
                  child: RoleDot(_color),
                ),
              ),
              onChanged: (value) {
                final color = parseHexColor(value);
                if (color != null) setState(() => _color = hexOf(color));
              },
            ),
            const SizedBox(height: 18),
            const Kicker('İZİNLER'),
            for (final (key, label, hint) in serverPermissions)
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(
                  label,
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                subtitle: Text(
                  hint,
                  style: TextStyle(color: colors.textMuted, fontSize: 12.5),
                ),
                value: _permissions[key] ?? false,
                onChanged: (value) => setState(() => _permissions[key] = value),
              ),
            const SizedBox(height: 16),
            OutlinedButton.icon(
              style: OutlinedButton.styleFrom(foregroundColor: colors.error),
              onPressed: _busy ? null : _delete,
              icon: const Icon(Icons.delete_outline),
              label: const Text('Rolü sil'),
            ),
          ],
        ),
      ),
    );
  }
}

class _MembersTab extends StatefulWidget {
  const _MembersTab({required this.server});

  final CommunityServer server;

  @override
  State<_MembersTab> createState() => _MembersTabState();
}

class _MembersTabState extends State<_MembersTab> {
  final _filter = TextEditingController();

  @override
  void dispose() {
    _filter.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final server = widget.server;
    final filter = _filter.text.trim().toLowerCase();
    final members = server.members
        .where(
          (m) => '${m.user.displayName} ${m.user.username}'
              .toLowerCase()
              .contains(filter),
        )
        .toList();
    return ListView.builder(
      padding: const EdgeInsets.all(14),
      itemCount: members.length + 1,
      itemBuilder: (context, index) {
        if (index == 0) {
          return Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Column(
              children: [
                TaxSearchField(
                  controller: _filter,
                  hint: 'Üye ara',
                  onChanged: (_) => setState(() {}),
                ),
                if (members.isEmpty) const _Empty('Üye bulunamadı.'),
              ],
            ),
          );
        }
        final member = members[index - 1];
        final joined = member.joinedAt?.toLocal();
        return Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              GestureDetector(
                onTap: () => showMiniProfile(member.user.id, inServer: true),
                child: TaxAvatar(
                  name: member.user.displayName,
                  avatarUrl: member.user.avatarUrl,
                  radius: 20,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      member.isOwner
                          ? '${member.user.displayName} · Sahip'
                          : member.user.displayName,
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                    Text(
                      '@${member.user.username}'
                      '${joined == null ? '' : ' · ${formatShortDate(joined)} tarihinde katıldı'}'
                      '${member.isTimedOut ? ' · Zaman aşımında' : ''}',
                      style: TextStyle(color: colors.textMuted, fontSize: 12),
                    ),
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [
                        for (final role in server.rolesOf(member))
                          TaxBadge(
                            label: role.name,
                            color: parseHexColor(role.color),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
              IconButton(
                tooltip: 'Üye işlemleri',
                onPressed: () => showMemberMenu(context, member),
                icon: const Icon(Icons.more_vert, size: 20),
              ),
            ],
          ),
        );
      },
    );
  }
}

/// Dosya adından geçerli bir emoji adı üretir (a-z, 0-9, _; 2–32 karakter).
String emojiNameFrom(String fileName, int existing) {
  final name = fileName
      .replaceFirst(RegExp(r'\.[^.]+$'), '')
      .toLowerCase()
      .replaceAll(RegExp(r'[^a-z0-9_]'), '_')
      .replaceAll(RegExp(r'_+'), '_')
      .replaceAll(RegExp(r'^_|_$'), '');
  final short = name.length > 32 ? name.substring(0, 32) : name;
  return short.length < 2 ? 'emoji_${existing + 1}' : short;
}

class _EmojisTab extends StatefulWidget {
  const _EmojisTab({required this.server});

  final CommunityServer server;

  @override
  State<_EmojisTab> createState() => _EmojisTabState();
}

class _EmojisTabState extends State<_EmojisTab> {
  bool _busy = false;

  ServerStore get _store => appContainer.read(serverStoreProvider);

  Future<void> _run(Future<void> Function() action, String failure) async {
    setState(() => _busy = true);
    try {
      await action();
      await _store.refresh();
    } catch (error) {
      toast(apiErrorMessage(error, failure));
    }
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _upload() async {
    final image = await ImagePicker().pickImage(source: ImageSource.gallery);
    if (image == null || !mounted) return;
    if (await image.length() > 512 * 1024) {
      toast('Emoji en fazla 512 KB olabilir');
      return;
    }
    if (!mounted) return;
    // Telefondaki dosya adları anlamsızdır; ad yüklemeden önce sorulur.
    final name = await showDialog<String>(
      context: context,
      builder: (_) => _EmojiNameDialog(
        initial: emojiNameFrom(image.name, widget.server.emojis.length),
      ),
    );
    if (name == null) return;
    await _run(
      () => _store.repository.createEmoji(
        widget.server.id,
        name,
        image.path,
        image.name,
      ),
      'Emoji eklenemedi',
    );
  }

  @override
  Widget build(BuildContext context) {
    final emojis = widget.server.emojis;
    return ListView(
      padding: const EdgeInsets.symmetric(vertical: 14),
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: FilledButton.icon(
            onPressed: _busy ? null : _upload,
            icon: const Icon(Icons.add_reaction_outlined),
            label: Text(
              'Emoji yükle (${emojis.length}'
              '${widget.server.maxEmojis == 0 ? '' : '/${widget.server.maxEmojis}'})',
            ),
          ),
        ),
        const SizedBox(height: 8),
        if (emojis.isEmpty)
          const _Empty(
            'Henüz özel emoji yok. Yüklediğin emojiler mesajlarda :ad: olarak '
            'kullanılabilir.',
          ),
        for (final emoji in emojis)
          ListTile(
            leading: Image.network(
              mediaUrl(emoji.imageUrl),
              width: 32,
              height: 32,
              errorBuilder: (_, _, _) =>
                  const Icon(Icons.broken_image_outlined),
            ),
            title: Text(':${emoji.name}:'),
            trailing: IconButton(
              tooltip: 'Emojiyi sil',
              onPressed: _busy
                  ? null
                  : () => _run(
                      () => _store.repository.deleteEmoji(
                        widget.server.id,
                        emoji.id,
                      ),
                      'Emoji silinemedi',
                    ),
              icon: const Icon(Icons.delete_outline, size: 20),
            ),
          ),
      ],
    );
  }
}

class _EmojiNameDialog extends StatefulWidget {
  const _EmojiNameDialog({required this.initial});

  final String initial;

  @override
  State<_EmojiNameDialog> createState() => _EmojiNameDialogState();
}

class _EmojiNameDialogState extends State<_EmojiNameDialog> {
  late final _name = TextEditingController(text: widget.initial);

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Emoji adı'),
    content: TextField(
      controller: _name,
      autofocus: true,
      autocorrect: false,
      maxLength: 32,
      decoration: const InputDecoration(
        prefixText: ':',
        suffixText: ':',
        helperText: 'Yalnızca a-z, 0-9 ve _',
      ),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.of(context).pop(),
        child: const Text('Vazgeç'),
      ),
      FilledButton(
        onPressed: () =>
            Navigator.of(context).pop(emojiNameFrom(_name.text.trim(), 0)),
        child: const Text('Yükle'),
      ),
    ],
  );
}

class _BansTab extends StatefulWidget {
  const _BansTab({required this.server});

  final CommunityServer server;

  @override
  State<_BansTab> createState() => _BansTabState();
}

class _BansTabState extends State<_BansTab> {
  late Future<List<ServerBan>> _bans = _load();

  Future<List<ServerBan>> _load() =>
      appContainer.read(serverRepositoryProvider).bans(widget.server.id);

  Future<void> _unban(ServerBan ban) async {
    try {
      await appContainer
          .read(serverRepositoryProvider)
          .unban(widget.server.id, ban.user.id);
      toast('Yasak kaldırıldı');
    } catch (error) {
      toast(apiErrorMessage(error, 'Yasak kaldırılamadı'));
    }
    if (!mounted) return;
    final next = _load();
    setState(() {
      _bans = next;
    });
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<List<ServerBan>>(
    future: _bans,
    builder: (context, snapshot) {
      if (snapshot.connectionState == ConnectionState.waiting) {
        return const Center(child: CircularProgressIndicator());
      }
      if (snapshot.hasError) {
        return _Empty(apiErrorMessage(snapshot.error!, 'Yasaklar yüklenemedi'));
      }
      final bans = snapshot.data ?? const <ServerBan>[];
      if (bans.isEmpty) return const _Empty('Yasaklı kullanıcı yok.');
      return ListView(
        children: [
          for (final ban in bans)
            ListTile(
              leading: TaxAvatar(
                name: ban.user.displayName,
                avatarUrl: ban.user.avatarUrl,
                radius: 18,
              ),
              title: Text(ban.user.displayName),
              subtitle: Text(
                '@${ban.user.username} · '
                '${ban.reason.isEmpty ? 'Sebep belirtilmedi' : ban.reason}',
              ),
              trailing: TextButton(
                onPressed: () => _unban(ban),
                child: const Text('Yasağı kaldır'),
              ),
            ),
        ],
      );
    },
  );
}

class _AuditTab extends StatefulWidget {
  const _AuditTab({required this.server});

  final CommunityServer server;

  @override
  State<_AuditTab> createState() => _AuditTabState();
}

class _AuditTabState extends State<_AuditTab> {
  late Future<List<AuditEntry>> _entries = _load();

  Future<List<AuditEntry>> _load() =>
      appContainer.read(serverRepositoryProvider).auditLog(widget.server.id);

  Future<void> _refresh() async {
    final next = _load();
    setState(() {
      _entries = next;
    });
    try {
      await next;
    } catch (_) {
      // Hata FutureBuilder içinde gösterilir.
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return RefreshIndicator(
      onRefresh: _refresh,
      child: FutureBuilder<List<AuditEntry>>(
        future: _entries,
        builder: (context, snapshot) {
          if (snapshot.connectionState == ConnectionState.waiting) {
            return const Center(child: CircularProgressIndicator());
          }
          final entries = snapshot.data ?? const <AuditEntry>[];
          if (entries.isEmpty) {
            return ListView(
              children: [
                _Empty(
                  snapshot.hasError
                      ? apiErrorMessage(
                          snapshot.error!,
                          'Denetim kaydı yüklenemedi',
                        )
                      : 'Henüz kayıt yok.',
                ),
              ],
            );
          }
          return ListView.builder(
            itemCount: entries.length,
            itemBuilder: (context, index) {
              final entry = entries[index];
              final name = entry.user?.displayName ?? 'Bilinmeyen';
              final target =
                  widget.server.member(entry.targetId)?.user.displayName ??
                  'üye';
              return ListTile(
                leading: TaxAvatar(
                  name: name,
                  avatarUrl: entry.user?.avatarUrl,
                  radius: 18,
                ),
                title: Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(
                        text: '$name ',
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                      TextSpan(text: entry.describe(target)),
                    ],
                  ),
                  style: const TextStyle(fontSize: 14),
                ),
                subtitle: Text(
                  formatMessageTime(entry.createdAt),
                  style: TextStyle(color: colors.textFaint, fontSize: 12),
                ),
              );
            },
          );
        },
      ),
    );
  }
}
