import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../../core/app_nav.dart';
import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../profile/badge_icon.dart';
import '../profile/mini_profile.dart';
import '../users/user_repository.dart';
import 'admin_repository.dart';

AdminRepository get _repo => appContainer.read(adminRepositoryProvider);

class BadgeRarity {
  const BadgeRarity(this.key, this.label, this.hex);

  final String key;
  final String label;
  final String hex;

  Color get color => parseHexColor(hex) ?? const Color(0xFF9AA4B2);

  factory BadgeRarity.fromJson(Map<dynamic, dynamic> json) =>
      BadgeRarity('${json['key']}', '${json['label']}', '${json['color']}');
}

class AdminBadge {
  AdminBadge(Map<String, dynamic> json)
    : id = (json['id'] as num).toInt(),
      badge = ProfileBadge.fromJson(json),
      rarity = json['rarity']?.toString() ?? 'common',
      holders = (json['holderCount'] as num?)?.toInt() ?? 0,
      isActive = json['isActive'] != false,
      isAuto = json['autoRule'] == 'register_before',
      autoUntil = DateTime.tryParse('${json['autoUntil']}')?.toLocal();

  final int id;
  final ProfileBadge badge;
  final String rarity;
  final int holders;
  final bool isActive;
  final bool isAuto;
  final DateTime? autoUntil;
}

class AdminBadgesScreen extends StatefulWidget {
  const AdminBadgesScreen({super.key});

  @override
  State<AdminBadgesScreen> createState() => _AdminBadgesScreenState();
}

class _AdminBadgesScreenState extends State<AdminBadgesScreen> {
  List<AdminBadge>? _badges;
  List<BadgeRarity> _rarities = const [];
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final result = await _repo.send('GET', '/admin/badges');
      if (!mounted) return;
      setState(() {
        _error = null;
        _badges = [
          for (final item in result['data'] as List)
            AdminBadge(Map<String, dynamic>.from(item as Map)),
        ];
        _rarities = [
          for (final item in result['rarities'] as List? ?? const [])
            BadgeRarity.fromJson(item as Map),
        ];
      });
    } catch (error) {
      if (mounted) {
        setState(() => _error = apiErrorMessage(error, 'Rozetler yüklenemedi'));
      }
    }
  }

  Future<void> _edit([AdminBadge? badge]) async {
    final saved = await pushPage<bool>(
      BadgeEditorScreen(badge: badge, rarities: _rarities),
    );
    if (saved == true) await _load();
  }

  Future<void> _delete(AdminBadge badge) async {
    final ok = await confirmAction(
      context,
      title: '“${badge.badge.name}” silinsin mi?',
      message: '${badge.holders} kişinin profilinden de kalkar. Geri alınamaz.',
      confirmLabel: 'Sil',
    );
    if (!ok) return;
    try {
      toast(await _repo.change('DELETE', '/admin/badges/${badge.id}'));
      await _load();
    } catch (error) {
      toast(apiErrorMessage(error, 'Rozet silinemedi'));
    }
  }

  Widget _card(AdminBadge item) {
    final colors = context.colors;
    final color =
        parseHexColor(item.badge.rarityColor) ?? const Color(0xFF9AA4B2);
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: colors.card,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: color.withValues(alpha: 0.5)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              BadgeIcon(item.badge, size: 48),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      item.badge.name,
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      item.badge.rarityLabel,
                      style: TextStyle(
                        color: color,
                        fontSize: 13,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (item.badge.description.isNotEmpty)
                      Text(item.badge.description),
                    const SizedBox(height: 4),
                    Text(
                      '${item.holders} kişide · '
                      '${item.isAuto ? 'kayıt olana otomatik' : 'elle verilir'}'
                      '${item.isActive ? '' : ' · pasif'}',
                      style: TextStyle(color: colors.textMuted, fontSize: 12.5),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 4,
            children: [
              TextButton(
                onPressed: () async {
                  await pushPage(_HoldersScreen(badge: item));
                  await _load();
                },
                child: const Text('Ver / sahipler'),
              ),
              TextButton(
                onPressed: () => _edit(item),
                child: const Text('Düzenle'),
              ),
              TextButton(
                onPressed: () => _delete(item),
                child: Text('Sil', style: TextStyle(color: colors.error)),
              ),
            ],
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Rozetler')),
    floatingActionButton: _badges == null
        ? null
        : FloatingActionButton.extended(
            onPressed: _edit,
            icon: const Icon(Icons.add),
            label: const Text('Yeni rozet'),
          ),
    body: _badges == null
        ? Center(
            child: _error == null
                ? const CircularProgressIndicator()
                : TextButton(
                    onPressed: _load,
                    child: Text('$_error\nTekrar dene'),
                  ),
          )
        : RefreshIndicator(
            onRefresh: _load,
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 90),
              children: [
                for (final badge in _badges!) _card(badge),
                if (_badges!.isEmpty)
                  const Text('Henüz rozet yok.', textAlign: TextAlign.center),
              ],
            ),
          ),
  );
}

/// Rozet oluşturma ve düzenleme: resim, ad, açıklama ve nadirlik.
class BadgeEditorScreen extends StatefulWidget {
  const BadgeEditorScreen({super.key, this.badge, required this.rarities});

  final AdminBadge? badge;
  final List<BadgeRarity> rarities;

  @override
  State<BadgeEditorScreen> createState() => _BadgeEditorScreenState();
}

class _BadgeEditorScreenState extends State<BadgeEditorScreen> {
  late final _name = TextEditingController(text: widget.badge?.badge.name);
  late final _description = TextEditingController(
    text: widget.badge?.badge.description,
  );
  late String _rarity = widget.badge?.rarity ?? 'common';
  late bool _active = widget.badge?.isActive ?? true;
  late bool _auto = widget.badge?.isAuto ?? false;
  late DateTime? _until = widget.badge?.autoUntil;
  XFile? _image;
  bool _busy = false;
  String? _error;

  BadgeRarity get _current =>
      widget.rarities.where((item) => item.key == _rarity).firstOrNull ??
      const BadgeRarity('common', 'Yaygın', '#9aa4b2');

  @override
  void dispose() {
    _name.dispose();
    _description.dispose();
    super.dispose();
  }

  Future<void> _pick() async {
    final image = await ImagePicker().pickImage(source: ImageSource.gallery);
    if (image == null || !mounted) return;
    final valid = RegExp(
      r'\.(png|jpe?g|gif|webp)$',
      caseSensitive: false,
    ).hasMatch(image.name);
    final size = await image.length();
    if (!mounted) return;
    setState(() {
      _error = !valid
          ? 'Rozet resmi PNG, WEBP, GIF veya JPG olmalı'
          : size > 2 * 1024 * 1024
          ? 'Rozet resmi en fazla 2 MB olabilir'
          : null;
      if (_error == null) _image = image;
    });
  }

  Future<void> _pickUntil() async {
    final now = DateTime.now();
    final date = await showDatePicker(
      context: context,
      firstDate: now,
      lastDate: DateTime(now.year + 10),
      initialDate: _until != null && _until!.isAfter(now) ? _until! : now,
    );
    if (date != null && mounted) {
      setState(
        () => _until = DateTime(date.year, date.month, date.day, 23, 59),
      );
    }
  }

  Future<void> _save() async {
    final badge = widget.badge;
    final problem = _image == null && badge == null
        ? 'Önce rozet resmini yükle'
        : _name.text.trim().isEmpty
        ? 'Rozet adını yaz'
        : null;
    setState(() {
      _error = problem;
      _busy = problem == null;
    });
    if (problem != null) return;
    try {
      final form = _image == null
          ? FormData()
          : await _repo.imageForm('image', _image!.path, _image!.name);
      form.fields.addAll(
        {
          'name': _name.text.trim(),
          'description': _description.text.trim(),
          'rarity': _rarity,
          // Eski rozetler, nadirliği değişmedikçe kendi rengini korur.
          if (_rarity != badge?.rarity) 'color': _current.hex,
          'isActive': '$_active',
          'autoRule': _auto ? 'register_before' : 'none',
          'autoUntil': _auto && _until != null
              ? _until!.toUtc().toIso8601String()
              : '',
        }.entries,
      );
      toast(
        await _repo.change(
          badge == null ? 'POST' : 'PATCH',
          badge == null ? '/admin/badges' : '/admin/badges/${badge.id}',
          data: form,
        ),
      );
      if (mounted) Navigator.of(context).pop(true);
    } catch (error) {
      if (mounted) {
        setState(() {
          _error = apiErrorMessage(error, 'Rozet kaydedilemedi');
          _busy = false;
        });
      }
    }
  }

  Widget _art(double size) {
    final image = _image;
    if (image != null) {
      return kIsWeb
          ? Image.network(image.path, width: size, height: size)
          : Image.file(
              File(image.path),
              width: size,
              height: size,
              fit: BoxFit.contain,
            );
    }
    return widget.badge == null
        ? Icon(
            Icons.add_photo_alternate_outlined,
            size: size * 0.6,
            color: context.colors.textMuted,
          )
        : BadgeIcon(widget.badge!.badge, size: size);
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final rarity = _current;
    final muted = TextStyle(color: colors.textMuted, fontSize: 12.5);
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.badge == null ? 'Yeni rozet' : 'Rozeti düzenle'),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 28),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Material(
                color: rarity.color.withValues(alpha: 0.08),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(16),
                  side: BorderSide(color: rarity.color.withValues(alpha: 0.6)),
                ),
                child: InkWell(
                  borderRadius: BorderRadius.circular(16),
                  onTap: _busy ? null : _pick,
                  child: Padding(
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      children: [
                        SizedBox(height: 92, child: Center(child: _art(88))),
                        const SizedBox(height: 10),
                        Text(
                          _image == null && widget.badge == null
                              ? 'Rozet resmini seç'
                              : 'Başka resim seç',
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'PNG, WEBP, GIF veya JPG · en fazla 2 MB\n'
                          'Kare ve şeffaf zeminli resim en iyi görünür',
                          textAlign: TextAlign.center,
                          style: muted,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 20),
              TextField(
                controller: _name,
                maxLength: 80,
                decoration: const InputDecoration(
                  labelText: 'Rozet adı',
                  counterText: '',
                ),
              ),
              const SizedBox(height: 14),
              TextField(
                controller: _description,
                maxLength: 255,
                minLines: 2,
                maxLines: 4,
                decoration: const InputDecoration(
                  labelText: 'Açıklama',
                  counterText: '',
                ),
              ),
              const SizedBox(height: 20),
              const Text(
                'Nadirlik',
                style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 4,
                children: [
                  for (final item in widget.rarities)
                    ChoiceChip(
                      showCheckmark: false,
                      avatar: Icon(Icons.diamond, size: 16, color: item.color),
                      label: Text(item.label),
                      selected: item.key == _rarity,
                      selectedColor: item.color.withValues(alpha: 0.22),
                      side: BorderSide(
                        color: item.key == _rarity
                            ? item.color
                            : colors.hairline,
                      ),
                      onSelected: (_) => setState(() => _rarity = item.key),
                    ),
                ],
              ),
              const SizedBox(height: 12),
              ExpansionTile(
                tilePadding: EdgeInsets.zero,
                shape: const Border(),
                initiallyExpanded: _auto || !_active,
                title: const Text('Diğer ayarlar'),
                children: [
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Profillerde görünsün'),
                    value: _active,
                    onChanged: (value) => setState(() => _active = value),
                  ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Kayıt olan herkese otomatik ver'),
                    subtitle: const Text(
                      'Var olan kullanıcılara da hemen verilir.',
                    ),
                    value: _auto,
                    onChanged: (value) => setState(() => _auto = value),
                  ),
                  if (_auto)
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Otomatik verme bitişi'),
                      subtitle: Text(
                        _until == null ? 'Süresiz' : formatLongDate(_until!),
                      ),
                      onTap: _pickUntil,
                      trailing: _until == null
                          ? const Icon(Icons.calendar_today_outlined, size: 20)
                          : IconButton(
                              tooltip: 'Süresiz yap',
                              onPressed: () => setState(() => _until = null),
                              icon: const Icon(Icons.close),
                            ),
                    ),
                ],
              ),
              FormError(_error),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: _busy ? null : _save,
                child: Text(widget.badge == null ? 'Rozeti oluştur' : 'Kaydet'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _HoldersScreen extends StatefulWidget {
  const _HoldersScreen({required this.badge});

  final AdminBadge badge;

  @override
  State<_HoldersScreen> createState() => _HoldersScreenState();
}

class _HoldersScreenState extends State<_HoldersScreen> {
  final _names = TextEditingController();
  List<Map<String, dynamic>>? _users;

  String get _path => '/admin/badges/${widget.badge.id}';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _names.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final data = await _repo.fetchMap('$_path/users');
      if (!mounted) return;
      setState(
        () => _users = [
          for (final user in data['users'] as List)
            Map<String, dynamic>.from(user as Map),
        ],
      );
    } catch (error) {
      if (mounted) setState(() => _users = const []);
      toast(apiErrorMessage(error, 'Rozet sahipleri yüklenemedi'));
    }
  }

  Future<void> _change(String method, String path, {Object? data}) async {
    try {
      toast(await _repo.change(method, '$_path$path', data: data));
      _names.clear();
      await _load();
    } catch (error) {
      toast(apiErrorMessage(error, 'İşlem tamamlanamadı'));
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(widget.badge.badge.name)),
    body: ListView(
      padding: const EdgeInsets.all(16),
      children: [
        TextField(
          controller: _names,
          autocorrect: false,
          decoration: const InputDecoration(
            labelText: 'Kullanıcı adı veya görünen ad',
            helperText: 'Birden fazlasını virgülle ayır',
          ),
        ),
        const SizedBox(height: 10),
        FilledButton(
          onPressed: () {
            if (_names.text.trim().isEmpty) return;
            _change('POST', '/grant', data: {'usernames': _names.text});
          },
          child: const Text('Rozeti ver'),
        ),
        const SizedBox(height: 12),
        if (_users == null)
          const Center(child: CircularProgressIndicator())
        else if (_users!.isEmpty)
          const Text('Bu rozet kimsede yok.', textAlign: TextAlign.center)
        else
          for (final user in _users!)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: TaxAvatar(
                name: '${user['displayName'] ?? user['username']}',
                avatarUrl: user['avatarUrl']?.toString(),
                radius: 19,
              ),
              title: Text('${user['displayName'] ?? user['username']}'),
              subtitle: Text('@${user['username']}'),
              trailing: TextButton(
                onPressed: () => _change('DELETE', '/users/${user['id']}'),
                child: const Text('Geri al'),
              ),
            ),
      ],
    ),
  );
}
