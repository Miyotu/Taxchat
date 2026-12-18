import 'dart:io';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../../core/app_nav.dart';
import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../users/user_repository.dart';
import 'server_models.dart';
import 'server_sheets.dart';
import 'server_store.dart';
import 'server_widgets.dart';

// Bildirim ayarları, sunucu profili, moderasyon, rol seçme mesajı ve kanal
// izinleri formları.

ServerStore get _store => appContainer.read(serverStoreProvider);

/// Kaydederken düğmeyi kilitler, hatayı formda gösterir, bitince kapatır.
mixin _SheetSubmit<T extends StatefulWidget> on State<T> {
  bool busy = false;
  String? error;

  Future<void> submit(
    Future<void> Function() action,
    String success, {
    String failure = 'Kaydedilemedi',
  }) async {
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await action();
      if (mounted) Navigator.of(context).pop();
      toast(success);
    } catch (cause) {
      if (!mounted) return;
      setState(() {
        busy = false;
        error = apiErrorMessage(cause, failure);
      });
    }
  }
}

// ---- Bildirim ayarları ----

const _levels = {
  'all': 'Tüm mesajlar',
  'mentions': 'Yalnızca bahsetmeler',
  'none': 'Hiçbiri',
};

Future<void> showNotificationSheet(CommunityServer server) =>
    showFormSheet<void>(appContext, (_) => _NotificationForm(server: server));

class _NotificationForm extends StatefulWidget {
  const _NotificationForm({required this.server});

  final CommunityServer server;

  @override
  State<_NotificationForm> createState() => _NotificationFormState();
}

class _NotificationFormState extends State<_NotificationForm>
    with _SheetSubmit {
  late String _level = widget.server.notifications.level;
  late bool _muted = widget.server.notifications.muted;
  late final Map<int, String?> _channels = {
    for (final channel in widget.server.channels)
      if (!channel.isVoice)
        channel.id: widget.server.notifications.channels[channel.id],
  };

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      SheetTitle('Bildirim ayarları', subtitle: widget.server.name),
      RadioGroup<String>(
        groupValue: _level,
        onChanged: (value) => setState(() => _level = value!),
        child: Column(
          children: [
            for (final entry in _levels.entries)
              RadioListTile<String>(
                contentPadding: EdgeInsets.zero,
                dense: true,
                value: entry.key,
                title: Text(entry.value, style: const TextStyle(fontSize: 15)),
              ),
          ],
        ),
      ),
      SwitchListTile(
        contentPadding: EdgeInsets.zero,
        title: const Text('Sunucuyu sustur'),
        value: _muted,
        onChanged: (value) => setState(() => _muted = value),
      ),
      if (_channels.isNotEmpty) ...[
        const SizedBox(height: 10),
        const Kicker('KANALLAR'),
        for (final channel in widget.server.channels)
          if (!channel.isVoice)
            Row(
              children: [
                Expanded(
                  child: Text(
                    '# ${channel.name}',
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                DropdownButton<String?>(
                  value: _channels[channel.id],
                  underline: const SizedBox.shrink(),
                  items: [
                    const DropdownMenuItem(child: Text('Sunucu ayarı')),
                    for (final entry in _levels.entries)
                      DropdownMenuItem(
                        value: entry.key,
                        child: Text(entry.value),
                      ),
                  ],
                  onChanged: (value) =>
                      setState(() => _channels[channel.id] = value),
                ),
              ],
            ),
      ],
      FormError(error),
      const SizedBox(height: 16),
      FilledButton(
        onPressed: busy
            ? null
            : () => submit(() async {
                _store.applyNotifications(
                  widget.server.id,
                  await _store.repository.updateNotifications(
                    widget.server.id,
                    level: _level,
                    muted: _muted,
                    channels: _channels,
                  ),
                );
              }, 'Bildirim ayarları kaydedildi'),
        child: const Text('Kaydet'),
      ),
    ],
  );
}

// ---- Sunucu profili ----

Future<void> showServerProfileSheet(CommunityServer server) async {
  final member = server.member(_store.ownUserId);
  if (member == null) return;
  await showFormSheet<void>(
    appContext,
    (_) => _ServerProfileForm(server: server, member: member),
  );
}

class _ServerProfileForm extends StatefulWidget {
  const _ServerProfileForm({required this.server, required this.member});

  final CommunityServer server;
  final ServerMember member;

  @override
  State<_ServerProfileForm> createState() => _ServerProfileFormState();
}

class _ServerProfileFormState extends State<_ServerProfileForm>
    with _SheetSubmit {
  late final _nickname = TextEditingController(
    text: widget.member.nickname ?? '',
  );
  XFile? _avatar;
  bool _remove = false;

  @override
  void dispose() {
    _nickname.dispose();
    super.dispose();
  }

  Future<void> _pick() async {
    final image = await pickServerIcon();
    if (image == null || !mounted) return;
    setState(() {
      _avatar = image;
      _remove = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final saved = _remove ? null : widget.member.serverAvatarUrl;
    final account = appContainer.read(authControllerProvider).user?.avatarUrl;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SheetTitle(
          'Sunucu profilini düzenle',
          subtitle: 'Yalnızca ${widget.server.name} sunucusunda görünür.',
        ),
        Row(
          children: [
            if (_avatar != null)
              CircleAvatar(
                radius: 36,
                backgroundImage: FileImage(File(_avatar!.path)),
              )
            else
              TaxAvatar(
                name: widget.member.user.displayName,
                avatarUrl: saved ?? account,
                radius: 36,
              ),
            const SizedBox(width: 12),
            Expanded(
              child: Wrap(
                spacing: 8,
                children: [
                  OutlinedButton(
                    onPressed: _pick,
                    child: const Text('Resim seç'),
                  ),
                  if (_avatar != null || saved != null)
                    TextButton(
                      onPressed: () => setState(() {
                        _avatar = null;
                        _remove = true;
                      }),
                      child: const Text('Resmi kaldır'),
                    ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        TextField(
          controller: _nickname,
          maxLength: 32,
          decoration: InputDecoration(
            labelText: 'Sunucudaki adın',
            hintText: widget.member.globalName,
            floatingLabelBehavior: FloatingLabelBehavior.always,
          ),
        ),
        FormError(error),
        const SizedBox(height: 10),
        FilledButton(
          onPressed: busy
              ? null
              : () => submit(() async {
                  await _store.repository.updateProfile(
                    widget.server.id,
                    nickname: _nickname.text.trim(),
                    avatarPath: _avatar?.path,
                    avatarName: _avatar?.name,
                    removeAvatar: _remove,
                  );
                  await _store.refresh();
                }, 'Sunucu profilin kaydedildi'),
          child: const Text('Kaydet'),
        ),
      ],
    );
  }
}

// ---- Moderasyon ----

Future<void> showTimeoutSheet(ServerMember member) =>
    showFormSheet<void>(appContext, (_) => _ModerationForm(member: member));

Future<void> showBanSheet(ServerMember member) => showFormSheet<void>(
  appContext,
  (_) => _ModerationForm(member: member, ban: true),
);

Future<void> removeTimeout(ServerMember member) async {
  final server = _store.active;
  if (server == null) return;
  try {
    await _store.repository.setTimeout(server.id, member.user.id, 0);
    await _store.refresh();
    toast('Zaman aşımı kaldırıldı');
  } catch (error) {
    toast(apiErrorMessage(error, 'Zaman aşımı kaldırılamadı'));
  }
}

class _ModerationForm extends StatefulWidget {
  const _ModerationForm({required this.member, this.ban = false});

  final ServerMember member;
  final bool ban;

  @override
  State<_ModerationForm> createState() => _ModerationFormState();
}

class _ModerationFormState extends State<_ModerationForm> with _SheetSubmit {
  static const _durations = {
    1: '60 saniye',
    5: '5 dakika',
    10: '10 dakika',
    60: '1 saat',
    1440: '1 gün',
    10080: '1 hafta',
  };
  final _reason = TextEditingController();
  final int _serverId = _store.active?.id ?? 0;
  int _minutes = 10;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  Future<void> _apply() async {
    final userId = widget.member.user.id;
    if (widget.ban) {
      await _store.repository.ban(_serverId, userId, _reason.text.trim());
    } else {
      await _store.repository.setTimeout(_serverId, userId, _minutes);
    }
    await _store.refresh();
  }

  @override
  Widget build(BuildContext context) {
    final name = widget.member.user.displayName;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SheetTitle(
          widget.ban ? 'Üyeyi yasakla' : 'Zaman aşımı uygula',
          subtitle: widget.ban
              ? '$name sunucudan çıkarılır ve davetle geri dönemez.'
              : '$name bu sürede yazamaz, tepki veremez ve ses kanalına '
                    'giremez.',
        ),
        if (widget.ban)
          TextField(
            controller: _reason,
            maxLength: 255,
            decoration: const InputDecoration(
              labelText: 'Sebep (isteğe bağlı)',
            ),
          )
        else
          Wrap(
            spacing: 8,
            runSpacing: 4,
            children: [
              for (final entry in _durations.entries)
                ChoiceChip(
                  label: Text(entry.value),
                  selected: _minutes == entry.key,
                  onSelected: (_) => setState(() => _minutes = entry.key),
                ),
            ],
          ),
        FormError(error),
        const SizedBox(height: 16),
        FilledButton(
          style: FilledButton.styleFrom(
            backgroundColor: Color.lerp(Colors.black, context.colors.error, .8),
          ),
          onPressed: busy
              ? null
              : () => submit(
                  _apply,
                  widget.ban ? 'Üye yasaklandı' : 'Zaman aşımı uygulandı',
                  failure: 'İşlem uygulanamadı',
                ),
          child: Text(widget.ban ? 'Yasakla' : 'Uygula'),
        ),
      ],
    );
  }
}

// ---- Rol seçme mesajı ----

/// Oluşturulan mesaj [onCreated] ile kanala eklenir.
Future<void> showRolePickerSheet(
  CommunityServer server,
  int channelId,
  ValueChanged<ServerMessage> onCreated,
) => showFormSheet<void>(
  appContext,
  (_) => _RolePickerForm(
    server: server,
    channelId: channelId,
    onCreated: onCreated,
  ),
);

class _RoleDraft {
  _RoleDraft(this.role);

  final ServerRole role;
  final emoji = TextEditingController();
  final label = TextEditingController();
  bool selected = false;
}

class _RolePickerForm extends StatefulWidget {
  const _RolePickerForm({
    required this.server,
    required this.channelId,
    required this.onCreated,
  });

  final CommunityServer server;
  final int channelId;
  final ValueChanged<ServerMessage> onCreated;

  @override
  State<_RolePickerForm> createState() => _RolePickerFormState();
}

class _RolePickerFormState extends State<_RolePickerForm> with _SheetSubmit {
  final _title = TextEditingController();
  late final List<_RoleDraft> _drafts = [
    for (final role in widget.server.selfAssignableRoles) _RoleDraft(role),
  ];

  @override
  void dispose() {
    _title.dispose();
    for (final draft in _drafts) {
      draft.emoji.dispose();
      draft.label.dispose();
    }
    super.dispose();
  }

  void _send() {
    final options = [
      for (final draft in _drafts)
        if (draft.selected)
          RoleOption(
            roleId: draft.role.id,
            emoji: draft.emoji.text.trim(),
            label: draft.label.text.trim(),
          ),
    ];
    if (options.isEmpty) {
      setState(() => error = 'En az bir rol seç.');
      return;
    }
    submit(
      () async => widget.onCreated(
        await _store.repository.createRolePicker(
          widget.server.id,
          widget.channelId,
          _title.text.trim(),
          options,
        ),
      ),
      'Rol seçme mesajı gönderildi',
      failure: 'Rol seçme mesajı oluşturulamadı',
    );
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      const SheetTitle(
        'Rol seçme mesajı',
        subtitle: 'Üyeler düğmelere dokunarak rol alır ya da bırakır.',
      ),
      TextField(
        controller: _title,
        maxLength: 300,
        decoration: const InputDecoration(
          labelText: 'Mesaj',
          hintText: 'Rolünü seç',
          counterText: '',
        ),
      ),
      const SizedBox(height: 10),
      if (_drafts.isEmpty)
        Text(
          'Herkese açılabilecek bir rol yok. Yönetim yetkisi içermeyen bir rol '
          'oluştur.',
          style: TextStyle(color: context.colors.textMuted),
        ),
      for (final draft in _drafts) ...[
        CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          dense: true,
          controlAffinity: ListTileControlAffinity.leading,
          value: draft.selected,
          onChanged: (value) => setState(() => draft.selected = value ?? false),
          title: Row(
            children: [
              RoleDot(draft.role.color),
              const SizedBox(width: 8),
              Flexible(
                child: Text(
                  draft.role.name,
                  style: const TextStyle(fontSize: 15),
                ),
              ),
            ],
          ),
        ),
        if (draft.selected)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Row(
              children: [
                SizedBox(
                  width: 84,
                  child: TextField(
                    controller: draft.emoji,
                    maxLength: 16,
                    decoration: const InputDecoration(
                      hintText: '🎮',
                      labelText: 'Emoji',
                      counterText: '',
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: TextField(
                    controller: draft.label,
                    maxLength: 60,
                    decoration: InputDecoration(
                      labelText: 'Düğme yazısı',
                      hintText: draft.role.name,
                      counterText: '',
                    ),
                  ),
                ),
              ],
            ),
          ),
      ],
      FormError(error),
      const SizedBox(height: 16),
      FilledButton(
        onPressed: busy || _drafts.isEmpty ? null : _send,
        child: const Text('Gönder'),
      ),
    ],
  );
}

// ---- Kanal izinleri ----

const channelPermissionLabels = {
  'viewChannel': 'Kanalı gör',
  'sendMessages': 'Mesaj gönder',
  'connect': 'Bağlan',
};

/// Her rol için engelle / varsayılan / izin ver. [overwrites] yerinde değişir.
class ChannelPermissionEditor extends StatefulWidget {
  const ChannelPermissionEditor({
    super.key,
    required this.server,
    required this.voice,
    required this.overwrites,
  });

  final CommunityServer server;
  final bool voice;
  final List<ChannelOverwrite> overwrites;

  @override
  State<ChannelPermissionEditor> createState() =>
      _ChannelPermissionEditorState();
}

class _ChannelPermissionEditorState extends State<ChannelPermissionEditor> {
  ChannelOverwrite? _find(int? roleId) =>
      widget.overwrites.where((item) => item.roleId == roleId).firstOrNull;

  void _set(int? roleId, String key, bool? value) => setState(() {
    var entry = _find(roleId);
    if (entry == null) {
      entry = ChannelOverwrite(roleId);
      widget.overwrites.add(entry);
    }
    entry.setState(key, value);
  });

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final keys = widget.voice
        ? const ['viewChannel', 'connect']
        : const ['viewChannel', 'sendMessages'];
    final rows = <(int?, String, String)>[
      (null, '@everyone', '#99aab5'),
      for (final role in widget.server.roles) (role.id, role.name, role.color),
    ];
    return Container(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: colors.hairline),
      ),
      child: Column(
        children: [
          for (final (index, (id, name, color)) in rows.indexed) ...[
            if (index > 0) Divider(height: 1, color: colors.hairline),
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 10, 12, 6),
              child: Column(
                children: [
                  Row(
                    children: [
                      RoleDot(color),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          name,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                      ),
                    ],
                  ),
                  for (final key in keys)
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              channelPermissionLabels[key]!,
                              style: TextStyle(color: colors.textMuted),
                            ),
                          ),
                          _TriState(
                            label: '$name: ${channelPermissionLabels[key]}',
                            value: _find(id)?.state(key),
                            onChanged: (value) => _set(id, key, value),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _TriState extends StatelessWidget {
  const _TriState({
    required this.label,
    required this.value,
    required this.onChanged,
  });

  final String label;
  final bool? value;
  final ValueChanged<bool?> onChanged;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    const states = <(bool?, IconData, Color, String)>[
      (false, Icons.close, Color(0xFFDA373C), 'Engelle'),
      (null, Icons.horizontal_rule, Color(0xFF6D6F78), 'Varsayılan'),
      (true, Icons.check, Color(0xFF248046), 'İzin ver'),
    ];
    return ClipRRect(
      borderRadius: BorderRadius.circular(8),
      child: Material(
        color: colors.surfaceAlt,
        child: Row(
          children: [
            for (final (state, icon, color, name) in states)
              Semantics(
                button: true,
                selected: value == state,
                label: '$label, $name',
                child: InkWell(
                  onTap: () => onChanged(state),
                  child: Container(
                    width: 44,
                    height: 36,
                    color: value == state ? color : null,
                    child: Icon(
                      icon,
                      size: 17,
                      color: value == state ? Colors.white : colors.textFaint,
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
