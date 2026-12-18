import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_nav.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../profile/badge_icon.dart';
import '../users/user_repository.dart';
import 'server_models.dart';
import 'server_sheets.dart';
import 'server_store.dart';
import 'server_widgets.dart';

const _premiumGold = Color(0xFFF0B232);

ServerStore get _store => appContainer.read(serverStoreProvider);

/// Sunucu ayarları > Bot. Özellik listesi ve alanları sunucudan gelir
/// (server/src/utils/botFeatures.js); masaüstündeki karşılığı server-bot.js.
class ServerBotTab extends StatefulWidget {
  const ServerBotTab({super.key, required this.server});

  final CommunityServer server;

  @override
  State<ServerBotTab> createState() => _ServerBotTabState();
}

class _ServerBotTabState extends State<ServerBotTab>
    with AutomaticKeepAliveClientMixin {
  ServerBot? _bot;
  String? _error;
  bool _busy = false;
  final _name = TextEditingController();

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  void _show(ServerBot bot) => setState(() {
    _error = null;
    _bot = bot;
    _name.text = bot.name;
  });

  Future<void> _load() async {
    try {
      final bot = await _store.repository.bot(widget.server.id);
      if (mounted) _show(bot);
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = apiErrorMessage(error, 'Bot yüklenemedi'));
    }
  }

  Future<bool> _run(
    Future<ServerBot> Function() action, [
    String? success,
  ]) async {
    if (_busy) return false;
    setState(() => _busy = true);
    var saved = false;
    try {
      final bot = await action();
      saved = true;
      if (mounted) _show(bot);
      if (success != null) toast(success);
    } catch (error) {
      toast(apiErrorMessage(error, 'Bot ayarları kaydedilemedi'));
    }
    if (mounted) setState(() => _busy = false);
    return saved;
  }

  Future<void> _toggleBot(bool enabled) async {
    if (!enabled) {
      final ok = await confirmAction(
        context,
        title: 'Botu kapat',
        message:
            'Bot sunucudan çıkar ve korumalar durur. Ayarların saklanır, '
            'istediğinde yeniden açabilirsin.',
        confirmLabel: 'Botu kapat',
      );
      if (!ok || !mounted) return;
    }
    final saved = await _run(
      () => _store.repository.updateBot(widget.server.id, enabled: enabled),
      enabled ? 'Bot açıldı' : 'Bot kapatıldı',
    );
    if (saved) await _store.refresh();
  }

  Future<void> _toggleFeature(BotFeature feature, bool enabled) async {
    final saved = await _run(
      () => _store.repository.updateBot(
        widget.server.id,
        settings: {
          feature.key: {'enabled': enabled},
        },
      ),
    );
    // Kanal ya da rol seçilmeden çalışmaz; hemen sorulur.
    if (saved && mounted && enabled && _bot!.isMissing(feature)) {
      await _customize(feature);
    }
  }

  Future<void> _customize(BotFeature feature) async {
    final bot = await pushPage<ServerBot>(
      BotFeatureScreen(server: widget.server, bot: _bot!, feature: feature),
    );
    if (bot != null && mounted) _show(bot);
  }

  Future<void> _pickAvatar() async {
    final image = await pickServerIcon();
    if (image == null || !mounted) return;
    await _run(
      () => _store.repository.updateBotProfile(
        widget.server.id,
        avatarPath: image.path,
        avatarName: image.name,
      ),
      'Bot resmi güncellendi',
    );
  }

  Widget _profile(ServerBot bot) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      const SizedBox(height: 22),
      const Row(
        children: [
          Flexible(
            child: Text(
              'Botun adı ve resmi',
              style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
            ),
          ),
          SizedBox(width: 8),
          Text(
            'Premium',
            style: TextStyle(
              color: _premiumGold,
              fontSize: 12,
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      ),
      const SizedBox(height: 6),
      _Hint(
        bot.premium
            ? 'Yalnızca bu sunucuda geçerli olur. Abonelik bitince bot '
                  'varsayılan adına ve resmine döner.'
            : 'Değiştirmek için sunucu sahibinin premium aboneliği gerekir.',
      ),
      const SizedBox(height: 10),
      TextField(
        controller: _name,
        enabled: bot.premium && !_busy,
        maxLength: 32,
        decoration: const InputDecoration(
          labelText: 'Bot adı',
          counterText: '',
        ),
      ),
      if (bot.premium)
        Wrap(
          spacing: 8,
          children: [
            TextButton(
              onPressed: _busy
                  ? null
                  : () => _run(
                      () => _store.repository.updateBotProfile(
                        widget.server.id,
                        name: _name.text.trim(),
                      ),
                      'Bot adı kaydedildi',
                    ),
              child: const Text('Adı kaydet'),
            ),
            TextButton(
              onPressed: _busy ? null : _pickAvatar,
              child: const Text('Resim seç'),
            ),
            if (bot.hasCustomAvatar)
              TextButton(
                onPressed: _busy
                    ? null
                    : () => _run(
                        () => _store.repository.updateBotProfile(
                          widget.server.id,
                          removeAvatar: true,
                        ),
                        'Bot resmi sıfırlandı',
                      ),
                child: const Text('Ejderhaya dön'),
              ),
          ],
        ),
    ],
  );

  Widget _featureRow(ServerBot bot, BotFeature feature) {
    final enabled = bot.isOn(feature);
    final locked = feature.ownerOnly && !bot.isOwner;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 9),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  feature.title,
                  style: const TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 2),
                _Hint(
                  '${feature.description}'
                  '${locked ? ' Yalnızca sunucu sahibi değiştirebilir.' : ''}',
                ),
                if (bot.isMissing(feature))
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Text(
                      "${feature.needsText}. Özelleştir'den seç.",
                      style: const TextStyle(
                        color: _premiumGold,
                        fontSize: 12.5,
                      ),
                    ),
                  ),
                if (enabled && !locked)
                  TextButton.icon(
                    style: TextButton.styleFrom(
                      padding: EdgeInsets.zero,
                      visualDensity: VisualDensity.compact,
                    ),
                    onPressed: _busy ? null : () => _customize(feature),
                    icon: const Icon(Icons.tune, size: 17),
                    label: const Text('Özelleştir'),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 12),
          Semantics(
            label: feature.title,
            child: Switch(
              value: enabled,
              onChanged: _busy || locked
                  ? null
                  : (value) => _toggleFeature(feature, value),
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final bot = _bot;
    if (bot == null) {
      return Center(
        child: _error == null
            ? const CircularProgressIndicator()
            : Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(_error!, textAlign: TextAlign.center),
                    TextButton(
                      onPressed: _load,
                      child: const Text('Tekrar dene'),
                    ),
                  ],
                ),
              ),
      );
    }
    final groups = {for (final feature in bot.features) feature.group};
    return ListView(
      padding: const EdgeInsets.fromLTRB(18, 18, 18, 32),
      children: [
        Row(
          children: [
            TaxAvatar(name: bot.name, avatarUrl: bot.avatarUrl, radius: 28),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Flexible(
                        child: Text(
                          bot.name,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                      const BotBadge(size: 19),
                    ],
                  ),
                  const SizedBox(height: 2),
                  _Hint(
                    bot.enabled
                        ? 'Bot açık ve üye listesinde görünüyor.'
                        : 'Sunucunu korur, üyeleri karşılar ve komutlara '
                              'cevap verir. Açınca üye listesine eklenir.',
                  ),
                ],
              ),
            ),
            const SizedBox(width: 10),
            Semantics(
              label: 'Botu aç veya kapat',
              child: Switch(
                value: bot.enabled,
                onChanged: _busy ? null : _toggleBot,
              ),
            ),
          ],
        ),
        if (bot.enabled) ...[
          _profile(bot),
          for (final group in groups) ...[
            const SizedBox(height: 24),
            Text(
              group,
              style: TextStyle(
                color: context.colors.textMuted,
                fontSize: 13,
                fontWeight: FontWeight.w700,
              ),
            ),
            for (final feature in bot.features)
              if (feature.group == group) _featureRow(bot, feature),
          ],
        ],
      ],
    );
  }
}

class _Hint extends StatelessWidget {
  const _Hint(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Text(
    text,
    style: TextStyle(
      color: context.colors.textMuted,
      fontSize: 12.5,
      height: 1.4,
    ),
  );
}

class _CommandFields {
  _CommandFields([String name = '', String reply = ''])
    : name = TextEditingController(text: name),
      reply = TextEditingController(text: reply);

  final TextEditingController name;
  final TextEditingController reply;

  void dispose() {
    name.dispose();
    reply.dispose();
  }
}

/// Bir bot özelliğinin "Özelleştir" ekranı; kaydedince yeni hâli döndürür.
class BotFeatureScreen extends StatefulWidget {
  const BotFeatureScreen({
    super.key,
    required this.server,
    required this.bot,
    required this.feature,
  });

  final CommunityServer server;
  final ServerBot bot;
  final BotFeature feature;

  @override
  State<BotFeatureScreen> createState() => _BotFeatureScreenState();
}

class _BotFeatureScreenState extends State<BotFeatureScreen> {
  late final Map<String, dynamic> _values = {
    ...widget.bot.valuesOf(widget.feature),
  };
  final Map<String, TextEditingController> _texts = {};
  final List<_CommandFields> _commands = [];
  final List<_CommandFields> _removed = [];
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    for (final field in widget.feature.fields) {
      final value = _values[field.key];
      switch (field.type) {
        case 'number' || 'text' || 'prefix':
          _texts[field.key] = TextEditingController(text: '${value ?? ''}');
        case 'words':
          _texts[field.key] = TextEditingController(
            text: (value as List? ?? const []).join(', '),
          );
        case 'commands':
          for (final item in (value as List? ?? const []).whereType<Map>()) {
            _commands.add(
              _CommandFields('${item['name']}', '${item['reply']}'),
            );
          }
      }
    }
  }

  @override
  void dispose() {
    for (final text in _texts.values) {
      text.dispose();
    }
    for (final command in [..._commands, ..._removed]) {
      command.dispose();
    }
    super.dispose();
  }

  bool _visible(BotField field) =>
      field.showIfKey == null ||
      field.showIfValues.contains(_values[field.showIfKey]);

  dynamic _valueOf(BotField field) => switch (field.type) {
    // Boş ya da bozuk sayı null gider; açıklamalı hata sunucudan gelir.
    'number' => int.tryParse(_texts[field.key]!.text.trim()),
    'text' || 'prefix' => _texts[field.key]!.text,
    'words' => [
      for (final word in _texts[field.key]!.text.split(RegExp(r'[,\n]')))
        if (word.trim().isNotEmpty) word.trim(),
    ],
    'commands' => [
      for (final command in _commands)
        {'name': command.name.text, 'reply': command.reply.text},
    ],
    _ => _values[field.key],
  };

  Future<void> _save() async {
    setState(() => _busy = true);
    try {
      final bot = await _store.repository.updateBot(
        widget.server.id,
        settings: {
          widget.feature.key: {
            for (final field in widget.feature.fields)
              if (field.isKnown && _visible(field)) field.key: _valueOf(field),
          },
        },
      );
      toast('Ayarlar kaydedildi');
      if (mounted) Navigator.of(context).pop(bot);
    } catch (error) {
      toast(apiErrorMessage(error, 'Bot ayarları kaydedilemedi'));
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _chips(BotField field, List<(Object, String, String?)> items) {
    final chosen = [...(_values[field.key] as List? ?? const [])];
    if (items.isEmpty) return const _Hint('Seçenek yok.');
    return Wrap(
      spacing: 8,
      children: [
        for (final (id, label, color) in items)
          FilterChip(
            avatar: color == null ? null : RoleDot(color),
            label: Text(label),
            selected: chosen.contains(id),
            onSelected: (on) => setState(
              () => _values[field.key] = on
                  ? [...chosen, id]
                  : [...chosen.where((item) => item != id)],
            ),
          ),
      ],
    );
  }

  Widget _dropdown(BotField field, List<(Object?, String)> items) =>
      DropdownButtonFormField<Object?>(
        initialValue: items.any((item) => item.$1 == _values[field.key])
            ? _values[field.key] as Object?
            : null,
        isExpanded: true,
        items: [
          for (final (id, label) in items)
            DropdownMenuItem(
              value: id,
              child: Text(label, overflow: TextOverflow.ellipsis),
            ),
        ],
        onChanged: (value) => setState(() => _values[field.key] = value),
      );

  Widget _commandList() => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      for (final command in _commands)
        Padding(
          key: ObjectKey(command),
          padding: const EdgeInsets.only(bottom: 14),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  children: [
                    TextField(
                      controller: command.name,
                      maxLength: 24,
                      decoration: const InputDecoration(
                        labelText: 'Komut adı',
                        counterText: '',
                      ),
                    ),
                    const SizedBox(height: 6),
                    TextField(
                      controller: command.reply,
                      maxLength: 1000,
                      minLines: 1,
                      maxLines: 4,
                      decoration: const InputDecoration(
                        labelText: 'Botun cevabı',
                        counterText: '',
                      ),
                    ),
                  ],
                ),
              ),
              IconButton(
                tooltip: 'Komutu sil',
                onPressed: () => setState(() {
                  _commands.remove(command);
                  _removed.add(command);
                }),
                icon: const Icon(Icons.delete_outline),
              ),
            ],
          ),
        ),
      OutlinedButton.icon(
        onPressed: _commands.length >= widget.bot.commandLimit
            ? null
            : () => setState(() => _commands.add(_CommandFields())),
        icon: const Icon(Icons.add),
        label: const Text('Komut ekle'),
      ),
    ],
  );

  Widget _control(BotField field) {
    final roles = [...widget.server.roles]
      ..sort((a, b) => b.position.compareTo(a.position));
    final channels = widget.server.channels.where((c) => !c.isVoice);
    return switch (field.type) {
      'number' => TextField(
        controller: _texts[field.key],
        keyboardType: TextInputType.number,
        inputFormatters: [FilteringTextInputFormatter.digitsOnly],
      ),
      'text' => TextField(
        controller: _texts[field.key],
        maxLength: field.max,
        minLines: 2,
        maxLines: 5,
        decoration: const InputDecoration(counterText: ''),
      ),
      'prefix' => TextField(
        controller: _texts[field.key],
        maxLength: field.max,
        decoration: const InputDecoration(counterText: ''),
      ),
      'words' => TextField(
        controller: _texts[field.key],
        minLines: 2,
        maxLines: 5,
      ),
      'select' => _dropdown(field, field.options),
      'checks' => _chips(field, [
        for (final (id, label) in field.options) (id, label, null),
      ]),
      'roles' => _chips(field, [
        for (final role in roles) (role.id, role.name, role.color),
      ]),
      'channels' => _chips(field, [
        for (final channel in channels) (channel.id, '#${channel.name}', null),
      ]),
      'channel' => _dropdown(field, [
        (null, 'Kanal seç'),
        for (final channel in channels) (channel.id, '#${channel.name}'),
      ]),
      'role' => _dropdown(field, [
        (null, 'Rol seç'),
        for (final role in widget.server.selfAssignableRoles)
          (role.id, role.name),
      ]),
      'commands' => _commandList(),
      _ => const SizedBox.shrink(),
    };
  }

  Widget _field(BotField field) {
    if (field.type == 'toggle') {
      return SwitchListTile(
        contentPadding: EdgeInsets.zero,
        title: Text(field.label),
        subtitle: field.hint.isEmpty ? null : _Hint(field.hint),
        value: _values[field.key] == true,
        onChanged: (value) => setState(() => _values[field.key] = value),
      );
    }
    final bot = widget.bot;
    final limit = field.type != 'commands'
        ? ''
        : bot.premium
        ? ' (en fazla ${bot.commandLimit})'
        : ' (ücretsiz ${bot.freeCommandLimit}, premium ile '
              '${bot.premiumCommandLimit})';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          '${field.label}$limit',
          style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 8),
        _control(field),
        if (field.hint.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: _Hint(field.hint),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: context.colors.sidebar,
    appBar: AppBar(
      title: Text(widget.feature.title),
      actions: [
        TextButton(
          onPressed: _busy ? null : _save,
          child: const Text('Kaydet'),
        ),
      ],
    ),
    body: SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(18, 14, 18, 32),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _Hint(widget.feature.description),
            for (final field in widget.feature.fields)
              if (field.isKnown && _visible(field))
                Padding(
                  key: ValueKey(field.key),
                  padding: const EdgeInsets.only(top: 20),
                  child: _field(field),
                ),
          ],
        ),
      ),
    ),
  );
}
