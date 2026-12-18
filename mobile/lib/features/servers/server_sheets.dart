import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';

import '../../core/app_nav.dart';
import '../../core/message_text.dart';
import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../users/user_repository.dart';
import 'server_feature_sheets.dart';
import 'server_models.dart';
import 'server_repository.dart';
import 'server_store.dart';
import 'server_widgets.dart';

// Sunucu oluşturma, katılma, davet, kanal ve kategori formları.

const _iconMaxBytes = 8 * 1024 * 1024;

/// Galeriden sunucu simgesi seçer; kurallara uymuyorsa null.
Future<XFile?> pickServerIcon() async {
  final image = await ImagePicker().pickImage(source: ImageSource.gallery);
  if (image == null) return null;
  final valid = RegExp(
    r'\.(png|jpe?g|gif|webp)$',
    caseSensitive: false,
  ).hasMatch(image.name);
  if (!valid || await image.length() > _iconMaxBytes) {
    toast('Simge PNG, JPG, GIF veya WEBP olmalı ve 8 MB’ı geçmemeli.');
    return null;
  }
  return image;
}

Future<void> showCreateServerSheet() =>
    showFormSheet<void>(appContext, (_) => const _CreateServerForm());

class _CreateServerForm extends StatefulWidget {
  const _CreateServerForm();

  @override
  State<_CreateServerForm> createState() => _CreateServerFormState();
}

class _CreateServerFormState extends State<_CreateServerForm> {
  late final TextEditingController _name;
  XFile? _icon;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final user = appContainer.read(authControllerProvider).user;
    final display = user?.displayName?.isNotEmpty == true
        ? user!.displayName!
        : user?.username ?? '';
    _name = TextEditingController(
      text: display.isEmpty ? '' : '$display sunucusu',
    );
  }

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final name = _name.text.trim();
    if (name.isEmpty) {
      setState(() => _error = 'Sunucu adı gerekli.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final store = appContainer.read(serverStoreProvider);
    try {
      final server = await store.repository.create(
        name,
        iconPath: _icon?.path,
        iconName: _icon?.name,
      );
      store.adopt(server);
      if (mounted) Navigator.of(context).pop();
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = apiErrorMessage(error, 'Sunucu oluşturulamadı');
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SheetTitle(
          'Sunucunu oluştur',
          subtitle:
              'Sunucun, arkadaşlarınla takıldığınız yerdir. Bir ad ve simge '
              'ver; istediğin zaman değiştirebilirsin.',
        ),
        Center(
          child: InkWell(
            borderRadius: BorderRadius.circular(28),
            onTap: () async {
              final icon = await pickServerIcon();
              if (icon != null && mounted) setState(() => _icon = icon);
            },
            child: Container(
              width: 84,
              height: 84,
              clipBehavior: Clip.antiAlias,
              decoration: BoxDecoration(
                color: colors.surfaceAlt,
                borderRadius: BorderRadius.circular(28),
                border: Border.all(color: colors.hairline),
              ),
              child: _icon == null
                  ? Icon(
                      Icons.add_a_photo_outlined,
                      color: colors.textMuted,
                      semanticLabel: 'Simge seç',
                    )
                  : Image.file(File(_icon!.path), fit: BoxFit.cover),
            ),
          ),
        ),
        const SizedBox(height: 16),
        TextField(
          controller: _name,
          maxLength: 100,
          decoration: const InputDecoration(
            labelText: 'Sunucu adı',
            counterText: '',
          ),
          onSubmitted: (_) => _submit(),
        ),
        FormError(_error),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: _busy ? null : _submit,
          child: const Text('Oluştur'),
        ),
        const SizedBox(height: 8),
        TextButton(
          onPressed: () {
            Navigator.of(context).pop();
            showJoinServerSheet();
          },
          child: const Text('Zaten bir davetin var mı? Sunucuya katıl'),
        ),
      ],
    );
  }
}

Future<void> showJoinServerSheet({String prefill = ''}) =>
    showFormSheet<void>(appContext, (_) => _JoinServerForm(prefill: prefill));

class _JoinServerForm extends StatefulWidget {
  const _JoinServerForm({required this.prefill});

  final String prefill;

  @override
  State<_JoinServerForm> createState() => _JoinServerFormState();
}

class _JoinServerFormState extends State<_JoinServerForm> {
  late final _code = TextEditingController(text: widget.prefill);
  final ServerRepository _repository = appContainer.read(
    serverRepositoryProvider,
  );
  Timer? _debounce;
  ServerSummary? _preview;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    if (widget.prefill.isNotEmpty) _loadPreview();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _code.dispose();
    super.dispose();
  }

  Future<void> _loadPreview() async {
    final code = inviteCodeFrom(_code.text);
    if (code == null) {
      if (mounted) setState(() => _preview = null);
      return;
    }
    try {
      final server = await _repository.previewInvite(code);
      // Yazı bu arada değiştiyse eski yanıt gösterilmez.
      if (!mounted || inviteCodeFrom(_code.text) != code) return;
      setState(() {
        _preview = server;
        _error = null;
      });
    } catch (error) {
      if (!mounted || inviteCodeFrom(_code.text) != code) return;
      setState(() {
        _preview = null;
        _error = apiErrorMessage(error, 'Davet yüklenemedi');
      });
    }
  }

  Future<void> _submit() async {
    final code = inviteCodeFrom(_code.text);
    if (code == null) {
      setState(() => _error = 'Geçerli bir davet bağlantısı gir.');
      return;
    }
    setState(() => _busy = true);
    try {
      final server = await _repository.joinInvite(code);
      appContainer.read(serverStoreProvider).adopt(server);
      if (mounted) Navigator.of(context).pop();
      goToServer(server.id);
      toast('${server.name} sunucusuna katıldın');
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = apiErrorMessage(error, 'Sunucuya katılınamadı');
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final preview = _preview;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SheetTitle(
          'Bir sunucuya katıl',
          subtitle: 'Davet bağlantısını ya da kodunu gir.',
        ),
        TextField(
          controller: _code,
          autocorrect: false,
          decoration: const InputDecoration(
            labelText: 'Davet bağlantısı',
            hintText: '${inviteBase}Ab3dEf7h',
          ),
          onChanged: (_) {
            _debounce?.cancel();
            _debounce = Timer(const Duration(milliseconds: 350), _loadPreview);
          },
          onSubmitted: (_) => _submit(),
        ),
        if (preview != null)
          ListTile(
            contentPadding: const EdgeInsets.only(top: 12),
            leading: ServerIcon(name: preview.name, iconUrl: preview.iconUrl),
            title: Text(
              preview.name,
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
            subtitle: Text(
              '${preview.memberCount} üye'
              '${preview.isMember ? ' · Zaten üyesin' : ''}',
            ),
          ),
        FormError(_error),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: _busy ? null : _submit,
          child: Text(
            preview?.isMember == true ? 'Sunucuya git' : 'Sunucuya katıl',
          ),
        ),
      ],
    );
  }
}

Future<void> showInviteSheet(CommunityServer server) =>
    showFormSheet<void>(appContext, (_) => _InviteForm(server: server));

class _InviteForm extends StatefulWidget {
  const _InviteForm({required this.server});

  final CommunityServer server;

  @override
  State<_InviteForm> createState() => _InviteFormState();
}

class _InviteFormState extends State<_InviteForm> {
  final _username = TextEditingController();
  ServerInvite? _invite;
  String? _error;
  bool _busy = false;

  ServerStore get _store => appContainer.read(serverStoreProvider);

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _username.dispose();
    super.dispose();
  }

  Future<void> _load({bool fresh = false}) async {
    try {
      final invite = await _store.repository.invite(
        widget.server.id,
        fresh: fresh,
      );
      if (mounted) setState(() => _invite = invite);
    } catch (error) {
      if (mounted) {
        setState(() => _error = apiErrorMessage(error, 'Davet oluşturulamadı'));
      }
    }
  }

  Future<void> _add() async {
    final username = _username.text.trim().replaceFirst('@', '');
    if (username.isEmpty) {
      setState(() => _error = 'Kullanıcı adı gerekli.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await _store.repository.addMember(widget.server.id, username);
      await _store.refresh();
      if (mounted) Navigator.of(context).pop();
      toast('@$username sunucuya eklendi');
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = apiErrorMessage(error, 'Üye eklenemedi');
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final invite = _invite;
    final expires = invite?.expiresAt?.toLocal();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SheetTitle(
          'İnsanları davet et',
          subtitle: '${widget.server.name} sunucusuna arkadaşlarını davet et.',
        ),
        const Kicker('DAVET BAĞLANTISI'),
        const SizedBox(height: 8),
        Container(
          padding: const EdgeInsets.fromLTRB(14, 4, 4, 4),
          decoration: BoxDecoration(
            color: colors.surfaceAlt,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: colors.border),
          ),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  invite == null
                      ? 'Bağlantı oluşturuluyor…'
                      : '$inviteBase${invite.code}',
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              FilledButton(
                onPressed: invite == null
                    ? null
                    : () => copyText(
                        '$inviteBase${invite.code}',
                        'Davet bağlantısı',
                      ),
                child: const Text('Kopyala'),
              ),
            ],
          ),
        ),
        Row(
          children: [
            Expanded(
              child: Text(
                expires == null
                    ? 'Bu bağlantının süresi dolmaz.'
                    : 'Bu bağlantının süresi ${formatShortDate(expires)} '
                          'tarihinde dolar.',
                style: TextStyle(color: colors.textMuted, fontSize: 12),
              ),
            ),
            TextButton(
              onPressed: () => _load(fresh: true),
              child: const Text('Yeni bağlantı'),
            ),
          ],
        ),
        const SizedBox(height: 8),
        const Kicker('KULLANICI ADIYLA EKLE'),
        const SizedBox(height: 8),
        TextField(
          controller: _username,
          autocorrect: false,
          decoration: InputDecoration(
            hintText: 'kullaniciadi',
            prefixText: '@',
            suffixIcon: IconButton(
              tooltip: 'Ekle',
              onPressed: _busy ? null : _add,
              icon: const Icon(Icons.person_add_alt),
            ),
          ),
          onSubmitted: (_) => _add(),
        ),
        FormError(_error),
      ],
    );
  }
}

String formatShortDate(DateTime date) =>
    '${'${date.day}'.padLeft(2, '0')}.${'${date.month}'.padLeft(2, '0')}.'
    '${date.year}';

const _slowmodeOptions = {
  0: 'Kapalı',
  5: '5 saniye',
  10: '10 saniye',
  30: '30 saniye',
  60: '1 dakika',
  300: '5 dakika',
  900: '15 dakika',
  3600: '1 saat',
  21600: '6 saat',
};

/// [channel] verilirse düzenler, verilmezse yeni kanal oluşturur.
Future<void> showChannelSheet(
  CommunityServer server, {
  ServerChannel? channel,
  String type = 'text',
  int? categoryId,
}) => showFormSheet<void>(
  appContext,
  (_) => _ChannelForm(
    server: server,
    channel: channel,
    type: channel?.type ?? type,
    categoryId: channel == null ? categoryId : channel.categoryId,
  ),
);

class _ChannelForm extends StatefulWidget {
  const _ChannelForm({
    required this.server,
    required this.channel,
    required this.type,
    required this.categoryId,
  });

  final CommunityServer server;
  final ServerChannel? channel;
  final String type;
  final int? categoryId;

  @override
  State<_ChannelForm> createState() => _ChannelFormState();
}

class _ChannelFormState extends State<_ChannelForm> {
  late final _name = TextEditingController(text: widget.channel?.name ?? '');
  late String _type = widget.type;
  late int? _categoryId =
      widget.server.categories.any((c) => c.id == widget.categoryId)
      ? widget.categoryId
      : null;
  late int _slowmode = widget.channel?.slowmodeSeconds ?? 0;
  late final _limit = TextEditingController(
    text: '${widget.channel?.userLimit ?? 0}',
  );
  late final List<ChannelOverwrite> _overwrites = [
    for (final item in widget.channel?.overwrites ?? const <ChannelOverwrite>[])
      item.copy(),
  ];
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _limit.dispose();
    _name.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final name = _name.text.trim();
    if (name.isEmpty) {
      setState(() => _error = 'Kanal adı gerekli.');
      return;
    }
    setState(() => _busy = true);
    final store = appContainer.read(serverStoreProvider);
    try {
      final channel = widget.channel;
      if (channel == null) {
        await store.repository.createChannel(
          widget.server.id,
          name: name,
          type: _type,
          categoryId: _categoryId,
        );
      } else {
        String signature(List<ChannelOverwrite> list) => jsonEncode(
          [
            for (final item in list)
              if (!item.isEmpty) jsonEncode(item.toJson()),
          ]..sort(),
        );
        await store.repository.updateChannel(widget.server.id, channel.id, {
          'name': name,
          'categoryId': _categoryId,
          if (channel.isVoice)
            'userLimit': int.tryParse(_limit.text.trim()) ?? 0
          else
            'slowmodeSeconds': _slowmode,
          // İzinler yalnızca değiştiyse gönderilir; denetim kaydına yazılır.
          if (signature(_overwrites) != signature(channel.overwrites))
            'permissionOverwrites': [
              for (final item in _overwrites)
                if (!item.isEmpty) item.toJson(),
            ],
        });
      }
      await store.refresh();
      if (mounted) Navigator.of(context).pop();
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = apiErrorMessage(error, 'Kanal kaydedilemedi');
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final editing = widget.channel != null;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SheetTitle(
          editing ? 'Kanalı düzenle' : 'Kanal oluştur',
          subtitle: '${widget.server.name} içinde',
        ),
        if (!editing) ...[
          SegmentedButton<String>(
            segments: const [
              ButtonSegment(
                value: 'text',
                icon: Icon(Icons.tag),
                label: Text('Metin'),
              ),
              ButtonSegment(
                value: 'voice',
                icon: Icon(Icons.volume_up_outlined),
                label: Text('Ses'),
              ),
            ],
            selected: {_type},
            onSelectionChanged: (value) => setState(() => _type = value.first),
          ),
          const SizedBox(height: 14),
        ],
        TextField(
          controller: _name,
          maxLength: 100,
          decoration: InputDecoration(
            labelText: 'Kanal adı',
            hintText: _type == 'voice' ? 'Sohbet Odası' : 'yeni-kanal',
            counterText: '',
            prefixIcon: Icon(
              _type == 'voice' ? Icons.volume_up_outlined : Icons.tag,
            ),
          ),
          onSubmitted: (_) => _submit(),
        ),
        if (widget.server.categories.isNotEmpty) ...[
          const SizedBox(height: 14),
          DropdownButtonFormField<int?>(
            initialValue: _categoryId,
            isExpanded: true,
            decoration: const InputDecoration(labelText: 'Kategori'),
            items: [
              const DropdownMenuItem(child: Text('Kategori yok')),
              for (final category in widget.server.categories)
                DropdownMenuItem(
                  value: category.id,
                  child: Text(category.name, overflow: TextOverflow.ellipsis),
                ),
            ],
            onChanged: (value) => _categoryId = value,
          ),
        ],
        if (editing) ...[
          const SizedBox(height: 14),
          if (_type == 'voice')
            TextField(
              controller: _limit,
              keyboardType: TextInputType.number,
              inputFormatters: [
                FilteringTextInputFormatter.digitsOnly,
                LengthLimitingTextInputFormatter(2),
              ],
              decoration: const InputDecoration(
                labelText: 'Kullanıcı limiti (0 = sınırsız)',
              ),
            )
          else
            DropdownButtonFormField<int>(
              initialValue: _slowmode,
              decoration: const InputDecoration(labelText: 'Yavaş mod'),
              items: [
                for (final seconds in {..._slowmodeOptions.keys, _slowmode})
                  DropdownMenuItem(
                    value: seconds,
                    child: Text(
                      _slowmodeOptions[seconds] ?? formatDuration(seconds),
                    ),
                  ),
              ],
              onChanged: (value) => _slowmode = value ?? 0,
            ),
          const SizedBox(height: 18),
          const Kicker('İZİNLER'),
          const SizedBox(height: 8),
          ChannelPermissionEditor(
            server: widget.server,
            voice: _type == 'voice',
            overwrites: _overwrites,
          ),
        ],
        FormError(_error),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: _busy ? null : _submit,
          child: Text(editing ? 'Kaydet' : 'Kanal oluştur'),
        ),
      ],
    );
  }
}

Future<void> showCategorySheet(
  CommunityServer server, {
  ServerCategory? category,
}) => showFormSheet<void>(
  appContext,
  (_) => _CategoryForm(server: server, category: category),
);

class _CategoryForm extends StatefulWidget {
  const _CategoryForm({required this.server, required this.category});

  final CommunityServer server;
  final ServerCategory? category;

  @override
  State<_CategoryForm> createState() => _CategoryFormState();
}

class _CategoryFormState extends State<_CategoryForm> {
  late final _name = TextEditingController(text: widget.category?.name ?? '');
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final name = _name.text.trim();
    if (name.isEmpty) {
      setState(() => _error = 'Kategori adı gerekli.');
      return;
    }
    setState(() => _busy = true);
    final store = appContainer.read(serverStoreProvider);
    try {
      await store.repository.saveCategory(
        widget.server.id,
        name,
        categoryId: widget.category?.id,
      );
      await store.refresh();
      if (mounted) Navigator.of(context).pop();
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = apiErrorMessage(error, 'Kategori kaydedilemedi');
      });
    }
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      SheetTitle(
        widget.category == null ? 'Kategori oluştur' : 'Kategoriyi düzenle',
        subtitle: 'Kategoriler kanalları gruplar.',
      ),
      TextField(
        controller: _name,
        maxLength: 100,
        decoration: const InputDecoration(
          labelText: 'Kategori adı',
          counterText: '',
        ),
        onSubmitted: (_) => _submit(),
      ),
      FormError(_error),
      const SizedBox(height: 16),
      FilledButton(
        onPressed: _busy ? null : _submit,
        child: const Text('Kaydet'),
      ),
    ],
  );
}
