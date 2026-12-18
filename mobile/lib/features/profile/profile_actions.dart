import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/app_nav.dart';
import '../../core/providers.dart';
import '../../core/storage.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../calls/call_room_screen.dart';
import '../chats/chat_providers.dart';
import '../chats/chat_screen.dart';
import '../friends/friends_screen.dart';
import '../settings/settings_screen.dart';
import '../users/user_repository.dart';
import 'full_profile_screen.dart';

final profileProvider = FutureProvider.autoDispose
    .family<UserProfileDetails, int>(
      (ref, userId) => ref.watch(userRepositoryProvider).fetchUser(userId),
    );

/// Geliştirici modu (masaüstündeki `developerMode` ayarı).
final developerModeProvider =
    StateNotifierProvider<DeveloperModeController, bool>(
      (ref) => DeveloperModeController(ref.watch(storageProvider)),
    );

class DeveloperModeController extends StateNotifier<bool> {
  DeveloperModeController(this._storage)
    : super(_storage.getBool('developerMode') ?? false);

  final AppStorage _storage;

  Future<void> set(bool value) async {
    state = value;
    await _storage.setBool('developerMode', value);
  }
}

/// Yalnızca bu cihazda saklanan kişisel notlar.
class ProfileNotes {
  ProfileNotes(this._storage, this._ownerId);

  final AppStorage _storage;
  final int _ownerId;

  String get _key => 'profileNotes:$_ownerId';

  Map<String, dynamic> _all() {
    try {
      return Map<String, dynamic>.from(
        jsonDecode(_storage.getString(_key) ?? '{}') as Map,
      );
    } catch (_) {
      return {};
    }
  }

  String load(int userId) => _all()['$userId']?.toString() ?? '';

  Future<void> save(int userId, String text) {
    final notes = _all();
    if (text.trim().isEmpty) {
      notes.remove('$userId');
    } else {
      notes['$userId'] = text.length > 500 ? text.substring(0, 500) : text;
    }
    return _storage.setString(_key, jsonEncode(notes));
  }
}

Future<bool> _run(Future<void> Function() action, String success) async {
  try {
    await action();
    toast(success);
    return true;
  } catch (error) {
    toast(apiErrorMessage(error));
    return false;
  }
}

Future<void> openDirectMessage(int userId) async {
  try {
    final conversation = await appContainer
        .read(chatRepositoryProvider)
        .createConversation(userId);
    if (conversation == null) return;
    appContainer.invalidate(chatListProvider);
    await pushPage(ChatScreen(conversation: conversation));
  } catch (error) {
    toast(apiErrorMessage(error, 'Sohbet açılamadı'));
  }
}

Future<void> callFromProfile(UserProfileDetails profile) async {
  try {
    final conversation = await appContainer
        .read(chatRepositoryProvider)
        .createConversation(profile.id);
    await startUserCall(
      targetUserId: profile.id,
      conversationId: conversation?.id,
      name: profile.visibleName,
      avatarUrl: profile.avatarUrl,
      video: false,
    );
  } catch (error) {
    toast(apiErrorMessage(error, 'Arama başlatılamadı'));
  }
}

Future<void> addFriend(int userId) => _run(
  () => appContainer
      .read(userRepositoryProvider)
      .sendFriendRequest(userId: userId),
  'Arkadaşlık isteği gönderildi',
);

void _refresh(int userId) {
  appContainer
    ..invalidate(profileProvider(userId))
    ..invalidate(contactsProvider)
    ..invalidate(blockedUsersProvider);
}

/// Mini ve tam profildeki "…" menüsü.
Future<void> showProfileMenu(
  BuildContext context,
  UserProfileDetails profile, {
  bool mini = false,
}) {
  // Mini profil bir alt sayfadır; başka yere giderken o da kapanır.
  void leave(VoidCallback action) {
    if (mini) appNavigatorKey.currentState!.pop();
    action();
  }

  final users = appContainer.read(userRepositoryProvider);
  final developer = appContainer.read(developerModeProvider);
  return showMenuSheet(context, [
    if (mini)
      MenuRow(
        icon: Icons.person_outline,
        label: 'Profili görüntüle',
        onTap: () => leave(() => openFullProfile(profile.id)),
      ),
    if (profile.isSelf)
      MenuRow(
        icon: Icons.edit_outlined,
        label: 'Profili düzenle',
        onTap: () => leave(() => pushPage(const ProfileSettingsPage())),
      )
    else if (!profile.isBot) ...[
      MenuRow(
        icon: Icons.chat_bubble_outline,
        label: 'Mesaj gönder',
        onTap: () => leave(() => openDirectMessage(profile.id)),
      ),
      MenuRow(
        icon: Icons.call_outlined,
        label: 'Sesli ara',
        onTap: () => leave(() => callFromProfile(profile)),
      ),
      const Divider(height: 12),
      if (profile.isFriend)
        MenuRow(
          icon: Icons.person_remove_outlined,
          label: 'Arkadaşlıktan çıkar',
          danger: true,
          onTap: () async {
            final ok = await confirmAction(
              appContext,
              title: 'Arkadaşlıktan çıkar',
              message:
                  '${profile.visibleName} arkadaş listenden çıkarılsın mı?',
              confirmLabel: 'Çıkar',
            );
            if (!ok) return;
            await _run(() => users.removeFriend(profile.id), 'Arkadaş silindi');
            _refresh(profile.id);
          },
        )
      else
        MenuRow(
          icon: Icons.person_add_alt,
          label: 'Arkadaş ekle',
          onTap: () => addFriend(profile.id),
        ),
      MenuRow(
        icon: Icons.block,
        label: profile.isBlocked ? 'Engeli kaldır' : 'Engelle',
        danger: true,
        onTap: () async {
          if (profile.isBlocked) {
            await _run(() => users.unblockUser(profile.id), 'Engel kaldırıldı');
          } else {
            final ok = await confirmAction(
              appContext,
              title: 'Engelle',
              message:
                  '${profile.visibleName} engellensin mi? Sana mesaj '
                  'gönderemez ve seni arayamaz.',
              confirmLabel: 'Engelle',
            );
            if (!ok) return;
            await _run(
              () => users.blockUser(profile.id),
              'Kullanıcı engellendi',
            );
          }
          _refresh(profile.id);
        },
      ),
      MenuRow(
        icon: Icons.flag_outlined,
        label: 'Bildir',
        danger: true,
        onTap: () => showReportUserSheet(profile.id, profile.visibleName),
      ),
    ],
    if (developer) ...[
      const Divider(height: 12),
      MenuRow(
        icon: Icons.badge_outlined,
        label: "Kullanıcı ID'sini kopyala",
        onTap: () => copyText(profile.id, 'Kullanıcı ID'),
      ),
    ],
  ]);
}

Future<void> showReportUserSheet(int userId, String name) => showReportSheet(
  title: 'Kullanıcıyı bildir',
  subtitle: name,
  reasons: const {
    'spam': 'Spam',
    'harassment': 'Taciz',
    'impersonation': 'Taklit',
    'hate': 'Nefret söylemi',
    'other': 'Diğer',
  },
  onSubmit: (reason, details) => appContainer
      .read(userRepositoryProvider)
      .reportUser(id: userId, reason: reason, details: details),
);

/// Kullanıcı ve sunucu mesajı bildirimlerinin ortak formu.
Future<void> showReportSheet({
  required String title,
  String? subtitle,
  required Map<String, String> reasons,
  required Future<void> Function(String reason, String details) onSubmit,
}) => showFormSheet<void>(
  appContext,
  (_) => _ReportForm(
    title: title,
    subtitle: subtitle,
    reasons: reasons,
    onSubmit: onSubmit,
  ),
);

class _ReportForm extends StatefulWidget {
  const _ReportForm({
    required this.title,
    required this.subtitle,
    required this.reasons,
    required this.onSubmit,
  });

  final String title;
  final String? subtitle;
  final Map<String, String> reasons;
  final Future<void> Function(String reason, String details) onSubmit;

  @override
  State<_ReportForm> createState() => _ReportFormState();
}

class _ReportFormState extends State<_ReportForm> {
  final _details = TextEditingController();
  late String _reason = widget.reasons.keys.first;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _details.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() => _busy = true);
    try {
      await widget.onSubmit(_reason, _details.text.trim());
      if (mounted) Navigator.of(context).pop();
      toast('Bildirimin alındı. Teşekkürler!');
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = apiErrorMessage(error, 'Bildirim gönderilemedi');
      });
    }
  }

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      SheetTitle(widget.title, subtitle: widget.subtitle),
      const Kicker('NEDEN'),
      const SizedBox(height: 8),
      Wrap(
        spacing: 8,
        children: [
          for (final entry in widget.reasons.entries)
            ChoiceChip(
              label: Text(entry.value),
              selected: _reason == entry.key,
              onSelected: (_) => setState(() => _reason = entry.key),
            ),
        ],
      ),
      const SizedBox(height: 12),
      TextField(
        controller: _details,
        maxLength: 500,
        maxLines: 3,
        decoration: const InputDecoration(labelText: 'Ek bilgi (isteğe bağlı)'),
      ),
      FormError(_error),
      const SizedBox(height: 10),
      FilledButton(
        onPressed: _busy ? null : _submit,
        child: const Text('Bildir'),
      ),
    ],
  );
}

/// Kendi durumunu seçme sayfası.
Future<void> showStatusSheet(BuildContext context) {
  final current = appContainer.read(authControllerProvider).user?.status;
  return showMenuSheet(context, [
    for (final status in AppStorage.statuses)
      Builder(
        builder: (context) => ListTile(
          leading: Icon(
            Icons.circle,
            size: 14,
            color: statusColor(context.colors, status),
          ),
          title: Text(formatOwnStatus(status)),
          trailing: formatOwnStatus(current) == formatOwnStatus(status)
              ? Icon(Icons.check, color: Theme.of(context).colorScheme.primary)
              : null,
          onTap: () async {
            Navigator.of(context).pop();
            final ok = await appContainer
                .read(authControllerProvider.notifier)
                .setPresence(status);
            if (!ok) toast('Durum güncellenemedi');
          },
        ),
      ),
  ]);
}
