import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_nav.dart';
import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../profile/mini_profile.dart';
import '../servers/server_sheets.dart';
import '../servers/server_widgets.dart';
import '../users/user_repository.dart';
import 'admin_repository.dart';

AdminRepository get _repo => appContainer.read(adminRepositoryProvider);

const _groupRoles = {
  'owner': 'Sahip',
  'admin': 'Yönetici',
  'moderator': 'Moderatör',
  'member': 'Üye',
};

int _int(dynamic value) => value is num ? value.toInt() : 0;
Map<String, dynamic> _map(dynamic value) =>
    value is Map ? Map<String, dynamic>.from(value) : {};
List<Map<String, dynamic>> _maps(dynamic value) => [
  for (final item in value as List? ?? const []) _map(item),
];
String _date(dynamic value) {
  final date = DateTime.tryParse('$value');
  return date == null ? '—' : formatLongDate(date);
}

/// Kritik işlemlerde sunucu şifreyi yeniden ister; sorulup tekrar denenir.
Future<T> withReauth<T>(Future<T> Function() action) async {
  try {
    return await action();
  } on DioException catch (error) {
    final data = error.response?.data;
    if (data is! Map || data['code'] != 'REAUTH_REQUIRED') rethrow;
    final confirmed = await showDialog<bool>(
      context: appContext,
      builder: (_) => const _ReauthDialog(),
    );
    if (confirmed != true) rethrow;
    return action();
  }
}

class _ReauthDialog extends StatefulWidget {
  const _ReauthDialog();

  @override
  State<_ReauthDialog> createState() => _ReauthDialogState();
}

class _ReauthDialogState extends State<_ReauthDialog> {
  final _password = TextEditingController();
  final _code = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _password.dispose();
    _code.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    try {
      await _repo.reauth(password: _password.text, code: _code.text.trim());
      if (mounted) Navigator.of(context).pop(true);
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = apiErrorMessage(error, 'Doğrulanamadı'));
    }
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: const Text('Şifreni doğrula'),
    content: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        const Text('Bu işlem kritik olduğu için şifren gerekiyor.'),
        const SizedBox(height: 12),
        TextField(
          controller: _password,
          obscureText: true,
          autofocus: true,
          decoration: const InputDecoration(labelText: 'Şifre'),
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _code,
          decoration: const InputDecoration(
            labelText: 'İki adımlı kod (açıksa)',
          ),
        ),
        FormError(_error),
      ],
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.of(context).pop(false),
        child: const Text('Vazgeç'),
      ),
      FilledButton(onPressed: _submit, child: const Text('Doğrula')),
    ],
  );
}

/// Tek satırlık metin sorar; vazgeçilirse null.
Future<String?> _askText(String title, String label, String hint) =>
    showDialog<String>(
      context: appContext,
      builder: (_) => _TextDialog(title: title, label: label, hint: hint),
    );

class _TextDialog extends StatefulWidget {
  const _TextDialog({
    required this.title,
    required this.label,
    required this.hint,
  });

  final String title;
  final String label;
  final String hint;

  @override
  State<_TextDialog> createState() => _TextDialogState();
}

class _TextDialogState extends State<_TextDialog> {
  final _text = TextEditingController();

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.title),
    content: TextField(
      controller: _text,
      autofocus: true,
      autocorrect: false,
      decoration: InputDecoration(
        labelText: widget.label,
        helperText: widget.hint,
        helperMaxLines: 3,
      ),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.of(context).pop(),
        child: const Text('Vazgeç'),
      ),
      FilledButton(
        onPressed: () => Navigator.of(context).pop(_text.text.trim()),
        child: const Text('Tamam'),
      ),
    ],
  );
}

class _Tag extends StatelessWidget {
  const _Tag(this.text, this.color);

  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
    decoration: BoxDecoration(
      color: color.withValues(alpha: 0.16),
      borderRadius: BorderRadius.circular(6),
    ),
    child: Text(
      text,
      style: TextStyle(color: color, fontSize: 12, fontWeight: FontWeight.w700),
    ),
  );
}

const _good = Color(0xFF4FBF7A);
const _warn = Color(0xFFE0A83A);
const _bad = Color(0xFFF0696B);

// ---- Kural formu -------------------------------------------------------------

/// Sunucudan gelen bölümlerden çizilen ayar formu
/// (server/src/utils/moderationRules.js; web karşılığı admin-manage.js).
class RuleForm extends StatefulWidget {
  const RuleForm({super.key, required this.data, required this.onSave});

  /// `sections`, `values` ve varsa `inherited`.
  final Map<String, dynamic> data;
  final Future<void> Function(Map<String, dynamic> values) onSave;

  @override
  State<RuleForm> createState() => _RuleFormState();
}

class _RuleFormState extends State<RuleForm>
    with AutomaticKeepAliveClientMixin {
  late final Map<String, dynamic> _values = _map(widget.data['values']);
  late final List<Map<String, dynamic>> _sections = _maps(
    widget.data['sections'],
  );
  final Map<String, TextEditingController> _texts = {};
  bool _busy = false;
  String? _error;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    for (final field in _sections.expand((s) => _maps(s['fields']))) {
      if (field['type'] == 'toggle') continue;
      final key = '${field['key']}';
      _texts[key] = TextEditingController(text: '${_values[key] ?? ''}');
    }
  }

  @override
  void dispose() {
    for (final text in _texts.values) {
      text.dispose();
    }
    super.dispose();
  }

  bool _visible(Map<String, dynamic> field) {
    final rule = field['showIf'];
    return rule is! Map ||
        (rule['values'] as List).contains(_values[rule['key']]);
  }

  Future<void> _save() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    final values = <String, dynamic>{};
    for (final field in _sections.expand((s) => _maps(s['fields']))) {
      final key = '${field['key']}';
      values[key] = switch (field['type']) {
        'toggle' => _values[key] == true,
        'number' => int.tryParse(_texts[key]!.text.trim()),
        _ => _texts[key]!.text,
      };
    }
    try {
      await widget.onSave(values);
    } catch (error) {
      if (mounted) {
        setState(() => _error = apiErrorMessage(error, 'Kaydedilemedi'));
      }
    }
    if (mounted) setState(() => _busy = false);
  }

  Widget _field(Map<String, dynamic> field) {
    final key = '${field['key']}';
    final label = '${field['label']}';
    final hint = '${field['hint'] ?? ''}';
    if (field['type'] == 'toggle') {
      return SwitchListTile(
        contentPadding: EdgeInsets.zero,
        title: Text(label),
        subtitle: hint.isEmpty ? null : Text(hint),
        value: _values[key] == true,
        onChanged: (value) => setState(() => _values[key] = value),
      );
    }
    final number = field['type'] == 'number';
    final inherited = _map(widget.data['inherited'])[key];
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: TextField(
        controller: _texts[key],
        keyboardType: number ? TextInputType.number : null,
        inputFormatters: number
            ? [FilteringTextInputFormatter.digitsOnly]
            : null,
        maxLength: number ? null : _int(field['max']),
        minLines: field['type'] == 'textarea' ? 2 : 1,
        maxLines: field['type'] == 'textarea' ? 5 : 1,
        decoration: InputDecoration(
          labelText: label,
          helperText: hint.isEmpty ? null : hint,
          helperMaxLines: 3,
          counterText: '',
          hintText: field['nullable'] == true && inherited != null
              ? 'Genel kural: ${inherited == 0 ? 'sınırsız' : inherited}'
              : null,
          floatingLabelBehavior: FloatingLabelBehavior.always,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final section in _sections)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: TaxSection(
                title: '${section['title']}',
                subtitle: section['hint']?.toString(),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    for (final field in _maps(section['fields']))
                      if (_visible(field))
                        KeyedSubtree(
                          key: ValueKey(field['key']),
                          child: _field(field),
                        ),
                  ],
                ),
              ),
            ),
          FormError(_error),
          const SizedBox(height: 8),
          FilledButton(
            onPressed: _busy ? null : _save,
            child: const Text('Kaydet'),
          ),
        ],
      ),
    );
  }
}

/// Bütün sunucular ya da gruplar için geçerli kurallar.
class GlobalRulesScreen extends StatelessWidget {
  const GlobalRulesScreen({super.key, required this.kind});

  final String kind;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Text(
        kind == 'servers' ? 'Genel sunucu kuralları' : 'Genel grup kuralları',
      ),
    ),
    body: _Loader(
      load: () => _repo.fetchMap('/admin/panel/rules/$kind'),
      builder: (data, _) => RuleForm(
        data: data,
        onSave: (values) async {
          toast(
            await _repo.change('PUT', '/admin/panel/rules/$kind', data: values),
          );
          if (context.mounted) Navigator.of(context).pop();
        },
      ),
    ),
  );
}

/// Yükler; hata olursa tekrar denetir. [builder]'a yenileme işlevi verilir.
class _Loader extends StatefulWidget {
  const _Loader({required this.load, required this.builder});

  final Future<Map<String, dynamic>> Function() load;
  final Widget Function(Map<String, dynamic> data, Future<void> Function())
  builder;

  @override
  State<_Loader> createState() => _LoaderState();
}

class _LoaderState extends State<_Loader> {
  Map<String, dynamic>? _data;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final data = await widget.load();
      if (mounted) {
        setState(() {
          _data = data;
          _error = null;
        });
      }
    } catch (error) {
      if (mounted) {
        setState(() => _error = apiErrorMessage(error, 'Yüklenemedi'));
      }
    }
  }

  @override
  Widget build(BuildContext context) => _data != null
      ? widget.builder(_data!, _load)
      : Center(
          child: _error == null
              ? const CircularProgressIndicator()
              : Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(_error!, textAlign: TextAlign.center),
                    TextButton(
                      onPressed: _load,
                      child: const Text('Tekrar dene'),
                    ),
                  ],
                ),
        );
}

// ---- Listeler ------------------------------------------------------------------

/// Aranabilir, sayfa sayfa yüklenen sunucu ya da grup listesi.
class AdminThingsScreen extends StatefulWidget {
  const AdminThingsScreen({super.key, required this.kind});

  /// `servers` ya da `groups`
  final String kind;

  @override
  State<AdminThingsScreen> createState() => _AdminThingsScreenState();
}

class _AdminThingsScreenState extends State<AdminThingsScreen> {
  final _search = TextEditingController();
  final List<Map<String, dynamic>> _rows = [];
  Timer? _timer;
  int _page = 0;
  int _pages = 1;
  int _turn = 0;
  bool _loading = false;
  String? _error;

  bool get _servers => widget.kind == 'servers';

  @override
  void initState() {
    super.initState();
    _load(reset: true);
  }

  @override
  void dispose() {
    _timer?.cancel();
    _search.dispose();
    super.dispose();
  }

  Future<void> _load({bool reset = false}) async {
    final turn = ++_turn;
    setState(() {
      _loading = true;
      _error = null;
    });
    final page = reset ? 1 : _page + 1;
    try {
      final result = await _repo.fetchPage(
        '/admin/panel/${widget.kind}',
        page: page,
        search: _search.text.trim(),
      );
      // Geç gelen eski arama yenisinin üstüne yazmaz.
      if (!mounted || turn != _turn) return;
      setState(() {
        if (reset) _rows.clear();
        _rows.addAll(_maps(result['data']));
        _page = page;
        _pages = _int(result['pages']);
        _loading = false;
      });
    } catch (error) {
      if (!mounted || turn != _turn) return;
      setState(() {
        _error = apiErrorMessage(error, 'Liste yüklenemedi');
        _loading = false;
      });
    }
  }

  Widget _row(Map<String, dynamic> row) {
    final owner = _map(row['owner']);
    final closed = !_servers && row['isActive'] == false;
    return ListTile(
      leading: ServerIcon(
        name: '${row['name']}',
        iconUrl: '${row[_servers ? 'iconUrl' : 'avatarUrl'] ?? ''}',
        size: 42,
      ),
      title: Row(
        children: [
          Flexible(
            child: Text('${row['name']}', overflow: TextOverflow.ellipsis),
          ),
          if (row['verified'] == true) const VerifiedServerBadge(),
        ],
      ),
      subtitle: Text(
        '${owner.isEmpty ? 'Sahipsiz' : '@${owner['username']}'} · '
        '${_int(row['members'])} üye · ${_int(row['messages'])} mesaj',
      ),
      trailing: closed
          ? const _Tag('Kapalı', _warn)
          : row['frozen'] == true
          ? const _Tag('Donduruldu', _bad)
          : const Icon(Icons.chevron_right),
      onTap: () async {
        await pushPage(
          AdminThingScreen(kind: widget.kind, id: _int(row['id'])),
        );
        if (mounted) await _load(reset: true);
      },
    );
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Text(_servers ? 'Sunucular' : 'Gruplar'),
      actions: [
        IconButton(
          tooltip: 'Genel kurallar',
          onPressed: () => pushPage(GlobalRulesScreen(kind: widget.kind)),
          icon: const Icon(Icons.tune),
        ),
      ],
    ),
    body: Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 6),
          child: TaxSearchField(
            controller: _search,
            hint: _servers ? 'Sunucu adı ara' : 'Grup adı ara',
            onChanged: (_) {
              _timer?.cancel();
              _timer = Timer(
                const Duration(milliseconds: 300),
                () => _load(reset: true),
              );
            },
          ),
        ),
        Expanded(
          child: ListView(
            children: [
              for (final row in _rows) _row(row),
              if (_loading)
                const Padding(
                  padding: EdgeInsets.all(24),
                  child: Center(child: CircularProgressIndicator()),
                )
              else if (_error != null)
                Padding(
                  padding: const EdgeInsets.all(24),
                  child: Text(_error!, textAlign: TextAlign.center),
                )
              else if (_rows.isEmpty)
                const Padding(
                  padding: EdgeInsets.all(24),
                  child: Text('Kayıt yok.', textAlign: TextAlign.center),
                )
              else if (_page < _pages)
                Center(
                  child: TextButton(
                    onPressed: _load,
                    child: const Text('Daha fazla göster'),
                  ),
                ),
            ],
          ),
        ),
      ],
    ),
  );
}

// ---- Tek sunucu ya da grup -------------------------------------------------------

class AdminThingScreen extends StatefulWidget {
  const AdminThingScreen({super.key, required this.kind, required this.id});

  final String kind;
  final int id;

  @override
  State<AdminThingScreen> createState() => _AdminThingScreenState();
}

class _AdminThingScreenState extends State<AdminThingScreen> {
  Map<String, dynamic>? _data;
  String? _error;

  /// Kayıttan sonra form yeni değerlerle baştan kurulur.
  int _version = 0;

  bool get _server => widget.kind == 'servers';
  String get _base => '/admin/panel/${widget.kind}/${widget.id}';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final data = await _repo.fetchMap(_base);
      if (mounted) _show(data);
    } catch (error) {
      if (mounted) {
        setState(() => _error = apiErrorMessage(error, 'Yüklenemedi'));
      }
    }
  }

  void _show(Map<String, dynamic> data) => setState(() {
    _data = data;
    _error = null;
    _version++;
  });

  Future<void> _send(String method, String path, {Object? data}) async {
    final result = await withReauth(
      () => _repo.send(method, '$_base$path', data: data),
    );
    final message = result['message']?.toString();
    if (message != null) toast(message);
    if (mounted && result['data'] is Map) _show(_map(result['data']));
  }

  Future<void> _act(
    String method,
    String path, {
    Object? data,
    (String title, String message, String label)? ask,
  }) async {
    if (ask != null &&
        !await confirmAction(
          context,
          title: ask.$1,
          message: ask.$2,
          confirmLabel: ask.$3,
        )) {
      return;
    }
    try {
      await _send(method, path, data: data);
    } catch (error) {
      toast(apiErrorMessage(error, 'İşlem tamamlanamadı'));
    }
  }

  Future<void> _transfer() async {
    final name = await _askText(
      'Sahipliği devret',
      'Yeni sahibin kullanıcı adı',
      _server
          ? 'Sunucunun üyesi olmalı. Eski sahip normal üye olur.'
          : 'Grubun üyesi olmalı. Eski sahip yönetici olur.',
    );
    if (name == null || name.isEmpty) return;
    await _act('POST', '/owner', data: {'username': name});
  }

  Future<void> _icon() async {
    final image = await pickServerIcon();
    if (image == null) return;
    try {
      final form = await _repo.imageForm('icon', image.path, image.name);
      await _send('POST', '/icon', data: form);
    } catch (error) {
      toast(apiErrorMessage(error, 'Simge değiştirilemedi'));
    }
  }

  Future<void> _deleteServer() async {
    final ok = await confirmAction(
      context,
      title: '“${_data!['name']}” silinsin mi?',
      message:
          'Bütün kanalları ve mesajları kalıcı olarak silinir. Geri alınamaz.',
      confirmLabel: 'Sunucuyu sil',
    );
    if (!ok) return;
    try {
      await withReauth(() => _repo.send('DELETE', _base));
      toast('Sunucu silindi');
      if (mounted) Navigator.of(context).pop();
    } catch (error) {
      toast(apiErrorMessage(error, 'Sunucu silinemedi'));
    }
  }

  void _menu(Map<String, dynamic> data) {
    final picture = '${data[_server ? 'iconUrl' : 'avatarUrl'] ?? ''}';
    final active = data['isActive'] != false;
    showMenuSheet(context, [
      if (_server)
        MenuRow(
          icon: Icons.image_outlined,
          label: 'Simgeyi değiştir',
          onTap: _icon,
        ),
      if (picture.isNotEmpty)
        MenuRow(
          icon: Icons.hide_image_outlined,
          label: _server ? 'Simgeyi kaldır' : 'Grup resmini kaldır',
          onTap: () => _server
              ? _act('POST', '/icon', data: {'remove': true})
              : _act('DELETE', '/avatar'),
        ),
      MenuRow(
        icon: Icons.key_outlined,
        label: 'Sahipliği devret',
        onTap: _transfer,
      ),
      MenuRow(
        icon: Icons.link_off,
        label: 'Tüm davetleri iptal et',
        onTap: () => _act(
          'DELETE',
          '/invites',
          ask: (
            'Davetler iptal edilsin mi?',
            'Paylaşılmış davet bağlantıları çalışmaz olur.',
            'İptal et',
          ),
        ),
      ),
      if (_server)
        MenuRow(
          icon: Icons.delete_outline,
          label: 'Sunucuyu sil',
          danger: true,
          onTap: _deleteServer,
        )
      else if (active)
        MenuRow(
          icon: Icons.block,
          label: 'Grubu kapat',
          danger: true,
          onTap: () => _act(
            'PUT',
            '/active',
            data: {'active': false},
            ask: (
              'Grup kapatılsın mı?',
              'Üyelerin sohbet listesinden kalkar. Mesajlar silinmez, sonra '
                  'yeniden açabilirsin.',
              'Grubu kapat',
            ),
          ),
        )
      else
        MenuRow(
          icon: Icons.refresh,
          label: 'Grubu yeniden aç',
          onTap: () => _act('PUT', '/active', data: {'active': true}),
        ),
    ]);
  }

  Widget _header(Map<String, dynamic> data) {
    final stats = _map(data['stats']);
    final values = _map(data['values']);
    final owner = _map(data['owner']);
    final muted = TextStyle(color: context.colors.textMuted, fontSize: 13);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
      child: Row(
        children: [
          ServerIcon(
            name: '${data['name']}',
            iconUrl: '${data[_server ? 'iconUrl' : 'avatarUrl'] ?? ''}',
            size: 56,
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Sahibi: ${owner.isEmpty ? '—' : '@${owner['username']}'}',
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 2),
                Text(
                  _server
                      ? '${_int(stats['members'])} üye · '
                            '${_int(stats['channels'])} kanal · '
                            '${_int(stats['roles'])} rol · '
                            '${_int(stats['emojis'])} emoji · '
                            '${_int(stats['messages'])} mesaj'
                      : '${_int(stats['members'])} üye · '
                            '${_int(stats['messages'])} mesaj · '
                            '${_int(stats['invites'])} davet linki',
                  style: muted,
                ),
                Text('Kuruluş: ${_date(data['createdAt'])}', style: muted),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  children: [
                    if (data['isActive'] == false)
                      const _Tag('Kapalı', _warn)
                    else if (values['frozen'] == true)
                      const _Tag('Donduruldu', _bad)
                    else
                      const _Tag('Açık', _good),
                    if (values['verified'] == true)
                      _Tag('Onaylı', context.colors.primary),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _person(Map<String, dynamic> user, {String? note, Widget? trailing}) =>
      ListTile(
        leading: TaxAvatar(
          name: '${user['displayName']}',
          avatarUrl: user['avatarUrl']?.toString(),
          radius: 19,
        ),
        title: Text('${user['displayName']}', overflow: TextOverflow.ellipsis),
        subtitle: Text('@${user['username']}${note == null ? '' : ' · $note'}'),
        trailing: trailing,
        onTap: () => showMiniProfile(_int(user['id'])),
      );

  Widget _list(List<Widget> children, String emptyText) => ListView(
    padding: const EdgeInsets.symmetric(vertical: 8),
    children: children.isEmpty
        ? [
            Padding(
              padding: const EdgeInsets.all(24),
              child: Text(emptyText, textAlign: TextAlign.center),
            ),
          ]
        : children,
  );

  Widget _members(Map<String, dynamic> data) => _list([
    for (final member in _maps(data['members']))
      _person(
        member,
        note: member['isBot'] == true
            ? 'Bot'
            : _groupRoles[member['role']] ?? 'Üye',
        trailing: member['role'] == 'owner' || member['isBot'] == true
            ? null
            : PopupMenuButton<String>(
                tooltip: 'Üye işlemleri',
                onSelected: (value) => value == 'kick'
                    ? _act(
                        'DELETE',
                        '/members/${member['id']}',
                        ask: (
                          'Üye çıkarılsın mı?',
                          '@${member['username']} yeniden davet edilebilir.',
                          'Çıkar',
                        ),
                      )
                    : _act(
                        'PUT',
                        '/members/${member['id']}/role',
                        data: {'role': value},
                      ),
                itemBuilder: (_) => [
                  if (!_server)
                    for (final role in const ['admin', 'moderator', 'member'])
                      if (role != member['role'])
                        PopupMenuItem(
                          value: role,
                          child: Text('${_groupRoles[role]} yap'),
                        ),
                  const PopupMenuItem(value: 'kick', child: Text('Çıkar')),
                ],
              ),
      ),
  ], 'Üye yok.');

  Widget _channels(Map<String, dynamic> data) => _list([
    for (final channel in _maps(data['channels']))
      ListTile(
        leading: Icon(channel['type'] == 'voice' ? Icons.volume_up : Icons.tag),
        title: Text('${channel['name']}'),
        subtitle: channel['type'] == 'voice'
            ? null
            : Text('${_int(channel['messages'])} mesaj'),
        trailing: IconButton(
          tooltip: 'Kanalı sil',
          icon: const Icon(Icons.delete_outline),
          onPressed: () => _act(
            'DELETE',
            '/channels/${channel['id']}',
            ask: (
              'Kanal silinsin mi?',
              'İçindeki bütün mesajlar da kalıcı olarak silinir.',
              'Kanalı sil',
            ),
          ),
        ),
      ),
  ], 'Kanal yok.');

  Widget _invites(Map<String, dynamic> data) => _list([
    for (final invite in _maps(data['invites']))
      ListTile(
        leading: const Icon(Icons.link),
        title: Text('${invite['code']}'),
        subtitle: Text(
          '${_int(invite['uses'])} kullanım · '
          '${invite['expiresAt'] == null ? 'süresiz' : _date(invite['expiresAt'])}',
        ),
      ),
  ], 'Davet yok.');

  Widget _bans(Map<String, dynamic> data) => _list([
    for (final ban in _maps(data['bans']))
      _person(
        _map(ban['user']),
        note: '${ban['reason']}'.isEmpty
            ? 'Sebep belirtilmedi'
            : '${ban['reason']}',
        trailing: TextButton(
          onPressed: () => _act('DELETE', '/bans/${_map(ban['user'])['id']}'),
          child: const Text('Kaldır'),
        ),
      ),
  ], 'Yasaklı kişi yok.');

  @override
  Widget build(BuildContext context) {
    final data = _data;
    if (data == null) {
      return Scaffold(
        appBar: AppBar(),
        body: Center(
          child: _error == null
              ? const CircularProgressIndicator()
              : TextButton(
                  onPressed: _load,
                  child: Text('$_error\nTekrar dene'),
                ),
        ),
      );
    }
    final tabs = <(String, Widget)>[
      (
        'Ayarlar',
        RuleForm(
          key: ValueKey(_version),
          data: data,
          onSave: (values) => _send('PUT', '/settings', data: values),
        ),
      ),
      ('Üyeler', _members(data)),
      if (_server) ...[
        ('Kanallar', _channels(data)),
        ('Davetler', _invites(data)),
        ('Yasaklar', _bans(data)),
      ],
    ];
    return DefaultTabController(
      length: tabs.length,
      child: Scaffold(
        appBar: AppBar(
          title: Text('${data['name']}'),
          actions: [
            IconButton(
              tooltip: 'İşlemler',
              onPressed: () => _menu(data),
              icon: const Icon(Icons.more_vert),
            ),
          ],
        ),
        body: Column(
          children: [
            _header(data),
            TabBar(
              isScrollable: true,
              tabAlignment: TabAlignment.start,
              tabs: [for (final tab in tabs) Tab(text: tab.$1)],
            ),
            Expanded(
              child: TabBarView(children: [for (final tab in tabs) tab.$2]),
            ),
          ],
        ),
      ),
    );
  }
}
