import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';

import '../../core/app_nav.dart';
import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../admin/admin_screen.dart';
import '../premium/premium_repository.dart';
import '../profile/full_profile_screen.dart';
import '../profile/profile_actions.dart';
import '../users/user_repository.dart';

final meProvider = FutureProvider<UserProfileDetails>((ref) async {
  return ref.watch(userRepositoryProvider).fetchMe();
});

final sessionsProvider = FutureProvider<List<SessionInfo>>((ref) async {
  return ref.watch(userRepositoryProvider).fetchSessions();
});

final twoFactorStatusProvider = FutureProvider<TwoFactorStatus>((ref) async {
  return ref.watch(userRepositoryProvider).fetchTwoFactorStatus();
});

final ipRulesProvider = FutureProvider<List<IpRuleInfo>>((ref) async {
  return ref.watch(userRepositoryProvider).fetchIpRules();
});

final blockedUsersProvider = FutureProvider<List<UserProfileDetails>>((
  ref,
) async {
  return ref.watch(userRepositoryProvider).fetchBlockedUsers();
});

final premiumPlansProvider = FutureProvider<List<PremiumPlan>>((ref) async {
  return ref.watch(premiumRepositoryProvider).fetchPlans();
});

final subscriptionProvider = FutureProvider<SubscriptionInfo>((ref) async {
  return ref.watch(premiumRepositoryProvider).fetchSubscription();
});

class SettingsScreen extends ConsumerWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final authState = ref.watch(authControllerProvider);
    final user = authState.user;
    final colors = context.colors;

    return Scaffold(
      backgroundColor: colors.sidebar,
      appBar: AppBar(title: const Text('Ayarlar')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Row(
                children: [
                  GestureDetector(
                    onTap: () => openFullProfile(user?.id ?? 0),
                    child: TaxAvatar(
                      name: user?.displayName ?? user?.username ?? 'Kullanıcı',
                      avatarUrl: user?.avatarUrl,
                      status: user?.status ?? 'online',
                      radius: 31,
                    ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                user?.displayName ??
                                    user?.username ??
                                    'Kullanıcı',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 18,
                                  fontWeight: FontWeight.w900,
                                ),
                              ),
                            ),
                            if (authState.isAdmin)
                              TaxBadge(
                                label: 'Admin',
                                color: colors.warning,
                                icon: Icons.shield,
                              ),
                          ],
                        ),
                        const SizedBox(height: 4),
                        Text(
                          user?.email ?? '@${user?.username ?? '-'}',
                          style: TextStyle(color: colors.textMuted),
                        ),
                        const SizedBox(height: 8),
                        ActionChip(
                          avatar: Icon(
                            Icons.circle,
                            size: 12,
                            color: statusColor(
                              colors,
                              user?.status ?? 'online',
                            ),
                          ),
                          label: Text(formatOwnStatus(user?.status)),
                          onPressed: () => showStatusSheet(context),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          TaxSection(
            title: 'Kategoriler',
            child: Column(
              children: [
                _SettingsNavTile(
                  icon: Icons.person_outline,
                  title: 'Profil',
                  subtitle: 'Avatar, banner, bio, rozetler ve şifre',
                  page: const ProfileSettingsPage(),
                ),
                _SettingsNavTile(
                  icon: Icons.palette_outlined,
                  title: 'Görünüm',
                  subtitle: 'Tema, yazı, baloncuk, yoğunluk ve kod blokları',
                  page: const AppearanceSettingsPage(),
                ),
                _SettingsNavTile(
                  icon: Icons.notifications_none,
                  title: 'Bildirimler',
                  subtitle: 'Global sessiz, DND, ses, titreşim ve pop-up',
                  page: const NotificationsSettingsPage(),
                ),
                _SettingsNavTile(
                  icon: Icons.mic_none,
                  title: 'Ses',
                  subtitle: 'Bitrate, push-to-talk, noise suppression',
                  page: const VoiceSettingsPage(),
                ),
                _SettingsNavTile(
                  icon: Icons.privacy_tip_outlined,
                  title: 'Gizlilik',
                  subtitle: 'Konum, otomatik indirme ve engelleme',
                  page: const PrivacySettingsPage(),
                ),
                _SettingsNavTile(
                  icon: Icons.security_outlined,
                  title: 'Güvenlik',
                  subtitle: '2FA, passkey, IP kuralları ve güvenli cihazlar',
                  page: const SecuritySettingsPage(),
                ),
                _SettingsNavTile(
                  icon: Icons.devices_outlined,
                  title: 'Hesap ve Oturumlar',
                  subtitle: 'Oturum listesi, cihaz onayı ve hesap işlemleri',
                  page: const AccountSettingsPage(),
                ),
                if (authState.isAdmin)
                  _SettingsNavTile(
                    icon: Icons.shield_outlined,
                    title: 'Admin Paneli',
                    subtitle: 'Kullanıcılar, raporlar ve sistem yönetimi',
                    page: const AdminScreen(),
                  ),
                _SettingsNavTile(
                  icon: Icons.star_border,
                  title: 'Premium',
                  subtitle: 'Planlar, kod kullanma ve abonelik',
                  page: const PremiumSettingsPage(),
                ),
                _SettingsNavTile(
                  icon: Icons.block,
                  title: 'Engellenenler',
                  subtitle: 'Engellenen kullanıcılar',
                  page: const BlockedUsersPage(),
                ),
                _SettingsNavTile(
                  icon: Icons.code,
                  title: 'Geliştirici',
                  subtitle: 'Geliştirici modu ve kullanıcı ID\'n',
                  page: const DeveloperSettingsPage(),
                ),
                _SettingsNavTile(
                  icon: Icons.info_outline,
                  title: 'Hakkında',
                  subtitle: 'AethroWire, güncelleme ve bağlantılar',
                  page: const AboutSettingsPage(),
                ),
                const Divider(),
                TaxActionTile(
                  icon: Icons.logout,
                  title: 'Çıkış Yap',
                  destructive: true,
                  onTap: () =>
                      ref.read(authControllerProvider.notifier).logout(),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _SettingsNavTile extends StatelessWidget {
  const _SettingsNavTile({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.page,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final Widget page;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      color: colors.surfaceAlt,
      child: ListTile(
        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
        leading: Container(
          width: 40,
          height: 40,
          decoration: BoxDecoration(
            color: colors.info.withValues(alpha: .12),
            borderRadius: BorderRadius.circular(11),
          ),
          child: Icon(icon, color: colors.info, size: 20),
        ),
        title: Text(title, style: const TextStyle(fontWeight: FontWeight.w800)),
        subtitle: Text(
          subtitle,
          style: TextStyle(color: colors.textMuted, fontSize: 12),
        ),
        trailing: Icon(Icons.chevron_right, color: colors.textFaint),
        onTap: () =>
            Navigator.of(context).push(MaterialPageRoute(builder: (_) => page)),
      ),
    );
  }
}

class ProfileSettingsPage extends ConsumerStatefulWidget {
  const ProfileSettingsPage({super.key});

  @override
  ConsumerState<ProfileSettingsPage> createState() =>
      _ProfileSettingsPageState();
}

class _ProfileSettingsPageState extends ConsumerState<ProfileSettingsPage> {
  final _displayName = TextEditingController();
  final _email = TextEditingController();
  final _bio = TextEditingController();
  final _currentPassword = TextEditingController();
  final _newPassword = TextEditingController();
  final List<_LinkFields> _links = [];
  String _design = 'aurora';
  bool _loaded = false;

  @override
  void dispose() {
    _displayName.dispose();
    _email.dispose();
    _bio.dispose();
    for (final link in _links) {
      link.dispose();
    }
    _currentPassword.dispose();
    _newPassword.dispose();
    super.dispose();
  }

  void _bind(UserProfileDetails me) {
    if (_loaded) return;
    _loaded = true;
    _displayName.text = me.displayName ?? '';
    _email.text = me.email ?? '';
    _bio.text = me.bio ?? '';
    _design = me.profileDesign ?? 'aurora';
    _links.addAll(me.links.map(_LinkFields.new));
  }

  Future<void> _guard(Future<void> Function() action, String success) async {
    try {
      await action();
      toast(success);
    } catch (error) {
      toast(apiErrorMessage(error));
    }
  }

  void _refreshProfile() {
    final id = ref.read(authControllerProvider).user?.id ?? 0;
    ref
      ..invalidate(meProvider)
      ..invalidate(profileProvider(id));
  }

  Future<void> _saveProfile() => _guard(() async {
    final name = _displayName.text.trim();
    await ref
        .read(userRepositoryProvider)
        .updateProfile(
          displayName: name,
          email: _email.text.trim(),
          bio: _bio.text.trim(),
          profileDesign: _design,
          links: [
            for (final link in _links)
              if (link.url.text.trim().isNotEmpty) link.toLink(),
          ],
        );
    await ref
        .read(authControllerProvider.notifier)
        .updateLocalUser(displayName: name);
    if (mounted) _refreshProfile();
  }, 'Profil kaydedildi');

  Future<void> _changePassword() => _guard(() async {
    await ref
        .read(userRepositoryProvider)
        .changePassword(
          currentPassword: _currentPassword.text,
          newPassword: _newPassword.text,
        );
    _currentPassword.clear();
    _newPassword.clear();
  }, 'Şifre değiştirildi');

  Future<void> _pickImage({required bool banner}) async {
    final image = await ImagePicker().pickImage(
      source: ImageSource.gallery,
      maxWidth: banner ? 1600 : 800,
      imageQuality: 92,
    );
    if (image == null || !mounted) return;
    final users = ref.read(userRepositoryProvider);
    await _guard(() async {
      if (banner) {
        await users.uploadBanner(image.path, image.name);
      } else {
        final url = await users.uploadAvatar(image.path, image.name);
        await appContainer
            .read(authControllerProvider.notifier)
            .updateLocalUser(avatarUrl: url);
      }
      if (mounted) _refreshProfile();
    }, banner ? 'Banner güncellendi' : 'Profil fotoğrafı güncellendi');
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Scaffold(
      backgroundColor: colors.sidebar,
      appBar: AppBar(title: const Text('Profil Ayarları')),
      body: ref
          .watch(meProvider)
          .when(
            data: (me) {
              _bind(me);
              return ListView(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
                children: [
                  TaxSection(
                    title: 'Profil Kartı',
                    subtitle: '@${me.username}',
                    child: Column(
                      children: [
                        TaxAvatar(
                          name: me.visibleName,
                          avatarUrl: me.avatarUrl,
                          radius: 43,
                        ),
                        const SizedBox(height: 12),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          alignment: WrapAlignment.center,
                          children: [
                            if (me.isVerified)
                              TaxBadge(
                                label: 'Doğrulanmış',
                                color: colors.info,
                                icon: Icons.verified,
                              ),
                            TaxBadge(label: _design, color: colors.primary),
                          ],
                        ),
                        const SizedBox(height: 12),
                        Row(
                          children: [
                            Expanded(
                              child: OutlinedButton.icon(
                                onPressed: () => _pickImage(banner: false),
                                icon: const Icon(Icons.photo_camera_outlined),
                                label: const Text('Avatar'),
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: OutlinedButton.icon(
                                onPressed: () => _pickImage(banner: true),
                                icon: const Icon(Icons.panorama_outlined),
                                label: const Text('Banner'),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),
                  TaxSection(
                    title: 'Profil Bilgileri',
                    child: Column(
                      children: [
                        TextField(
                          enabled: false,
                          decoration: InputDecoration(
                            labelText: 'Kullanıcı adı',
                            hintText: me.username,
                          ),
                        ),
                        const SizedBox(height: 12),
                        TextField(
                          controller: _displayName,
                          decoration: const InputDecoration(
                            labelText: 'Görünen Ad',
                          ),
                        ),
                        const SizedBox(height: 12),
                        TextField(
                          controller: _email,
                          keyboardType: TextInputType.emailAddress,
                          decoration: const InputDecoration(
                            labelText: 'E-posta',
                          ),
                        ),
                        const SizedBox(height: 12),
                        TextField(
                          controller: _bio,
                          maxLength: 200,
                          maxLines: 3,
                          decoration: const InputDecoration(
                            labelText: 'Biyografi',
                          ),
                        ),
                        const SizedBox(height: 12),
                        for (final link in _links)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 12),
                            child: Row(
                              children: [
                                Expanded(
                                  flex: 2,
                                  child: TextField(
                                    controller: link.label,
                                    maxLength: 40,
                                    decoration: const InputDecoration(
                                      labelText: 'Bağlantı adı',
                                      counterText: '',
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  flex: 3,
                                  child: TextField(
                                    controller: link.url,
                                    keyboardType: TextInputType.url,
                                    decoration: const InputDecoration(
                                      labelText: 'Adres',
                                    ),
                                  ),
                                ),
                                IconButton(
                                  tooltip: 'Bağlantıyı kaldır',
                                  icon: const Icon(Icons.close),
                                  onPressed: () =>
                                      setState(() => (_links..remove(link))),
                                ),
                              ],
                            ),
                          ),
                        OutlinedButton.icon(
                          onPressed: () =>
                              setState(() => _links.add(_LinkFields())),
                          icon: const Icon(Icons.add_link),
                          label: const Text('Bağlantı ekle'),
                        ),
                        const SizedBox(height: 12),
                        Wrap(
                          spacing: 8,
                          children: [
                            for (final design in const [
                              'aurora',
                              'ember',
                              'ocean',
                              'graphite',
                            ])
                              ChoiceChip(
                                label: Text(design),
                                selected: _design == design,
                                onSelected: (_) =>
                                    setState(() => _design = design),
                              ),
                          ],
                        ),
                        const SizedBox(height: 16),
                        FilledButton.icon(
                          onPressed: _saveProfile,
                          icon: const Icon(Icons.save_outlined),
                          label: const Text('Kaydet'),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),
                  TaxSection(
                    title: 'Rozetlerin',
                    subtitle: 'Rozetler profilinde otomatik olarak görünür.',
                    child: me.badges.isEmpty
                        ? const Text('Henüz rozet yok.')
                        : ProfileBadgeGrid(badges: me.badges),
                  ),
                  const SizedBox(height: 14),
                  TaxSection(
                    title: 'Şifre Değiştir',
                    child: Column(
                      children: [
                        TextField(
                          controller: _currentPassword,
                          obscureText: true,
                          decoration: const InputDecoration(
                            labelText: 'Mevcut Şifre',
                          ),
                        ),
                        const SizedBox(height: 12),
                        TextField(
                          controller: _newPassword,
                          obscureText: true,
                          decoration: const InputDecoration(
                            labelText: 'Yeni Şifre',
                          ),
                        ),
                        const SizedBox(height: 12),
                        FilledButton(
                          onPressed: _changePassword,
                          child: const Text('Şifreyi Değiştir'),
                        ),
                      ],
                    ),
                  ),
                ],
              );
            },
            error: (_, __) => const TaxEmptyState(
              icon: Icons.person_off_outlined,
              title: 'Profil yüklenemedi',
              subtitle: 'Tekrar deneyin.',
            ),
            loading: () => const Center(child: CircularProgressIndicator()),
          ),
    );
  }
}

class _LinkFields {
  _LinkFields([this._source])
    : label = TextEditingController(text: _source?.label ?? ''),
      url = TextEditingController(text: _source?.url ?? '');

  final ProfileLink? _source;
  final TextEditingController label;
  final TextEditingController url;

  ProfileLink toLink() => ProfileLink(
    id: _source?.id,
    label: label.text.trim(),
    url: url.text.trim(),
  );

  void dispose() {
    label.dispose();
    url.dispose();
  }
}

/// Masaüstündeki "Geliştirici Özellikleri" bölümü.
class DeveloperSettingsPage extends ConsumerWidget {
  const DeveloperSettingsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = context.colors;
    final userId = ref.watch(authControllerProvider).user?.id;
    return Scaffold(
      backgroundColor: colors.sidebar,
      appBar: AppBar(title: const Text('Geliştirici')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          TaxSection(
            title: 'Geliştirici Modu',
            subtitle:
                'Açıkken profillerde ve menülerde "Kullanıcı ID\'sini kopyala" '
                'seçeneği ile profil altında kullanıcı ID\'si görünür.',
            child: SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Geliştirici modunu aç'),
              value: ref.watch(developerModeProvider),
              onChanged: (value) {
                ref.read(developerModeProvider.notifier).set(value);
                toast(
                  value
                      ? 'Geliştirici modu açıldı'
                      : 'Geliştirici modu kapatıldı',
                );
              },
            ),
          ),
          const SizedBox(height: 14),
          TaxSection(
            title: "Kullanıcı ID'n",
            subtitle: 'Hesabının benzersiz numarası.',
            child: Row(
              children: [
                Expanded(
                  child: Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: colors.sidebar,
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: colors.border),
                    ),
                    child: Text(
                      '${userId ?? '—'}',
                      style: const TextStyle(fontFamily: 'monospace'),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                OutlinedButton(
                  onPressed: userId == null
                      ? null
                      : () => copyText(userId, 'Kullanıcı ID'),
                  child: const Text('Kopyala'),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class AppearanceSettingsPage extends ConsumerWidget {
  const AppearanceSettingsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final prefs = ref.watch(appPreferencesProvider);
    final controller = ref.read(appPreferencesProvider.notifier);

    return Scaffold(
      backgroundColor: context.colors.sidebar,
      appBar: AppBar(title: const Text('Görünüm Ayarları')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          TaxSection(
            title: 'Tema',
            child: Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                ChoiceChip(
                  label: const Text('Sistem'),
                  selected: prefs.themeName == 'system',
                  onSelected: (_) =>
                      controller.patch((p) => p.copyWith(themeName: 'system')),
                ),
                for (final palette in AppTheme.palettes)
                  ChoiceChip(
                    label: Text(palette.label),
                    selected: prefs.themeName == palette.name,
                    onSelected: (_) => controller.patch(
                      (p) => p.copyWith(themeName: palette.name),
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          TaxSection(
            title: 'Yazı ve Yerleşim',
            child: Column(
              children: [
                _SliderSetting(
                  label: 'Yazı boyutu',
                  value: prefs.fontScale,
                  min: 0.85,
                  max: 1.25,
                  onChanged: (value) =>
                      controller.patch((p) => p.copyWith(fontScale: value)),
                ),
                _SliderSetting(
                  label: 'Satır aralığı',
                  value: prefs.lineHeight,
                  min: 1.1,
                  max: 1.8,
                  onChanged: (value) =>
                      controller.patch((p) => p.copyWith(lineHeight: value)),
                ),
                _SwitchSetting(
                  label: 'Kompakt mod',
                  value: prefs.compactMode,
                  onChanged: (value) =>
                      controller.patch((p) => p.copyWith(compactMode: value)),
                ),
                const SizedBox(height: 8),
                SegmentedButton<String>(
                  selected: {prefs.listDensity},
                  onSelectionChanged: (value) => controller.patch(
                    (p) => p.copyWith(listDensity: value.first),
                  ),
                  segments: const [
                    ButtonSegment(value: 'compact', label: Text('Compact')),
                    ButtonSegment(
                      value: 'comfortable',
                      label: Text('Comfortable'),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          TaxSection(
            title: 'Mesaj Baloncukları',
            child: Column(
              children: [
                SegmentedButton<String>(
                  selected: {prefs.bubbleStyle},
                  onSelectionChanged: (value) => controller.patch(
                    (p) => p.copyWith(bubbleStyle: value.first),
                  ),
                  segments: const [
                    ButtonSegment(
                      value: 'rounded',
                      icon: Icon(Icons.chat_bubble_outline),
                      label: Text('Rounded'),
                    ),
                    ButtonSegment(
                      value: 'flat',
                      icon: Icon(Icons.view_agenda_outlined),
                      label: Text('Flat'),
                    ),
                  ],
                ),
                _SliderSetting(
                  label: 'Animasyon yoğunluğu',
                  value: prefs.animationLevel,
                  min: 0,
                  max: 1,
                  onChanged: (value) => controller.patch(
                    (p) => p.copyWith(animationLevel: value),
                  ),
                ),
                _SliderSetting(
                  label: 'Sohbet arka plan opaklığı',
                  value: prefs.wallpaperOpacity,
                  min: 0,
                  max: 0.18,
                  onChanged: (value) => controller.patch(
                    (p) => p.copyWith(wallpaperOpacity: value),
                  ),
                ),
                _SliderSetting(
                  label: 'Sohbet arka plan blur',
                  value: prefs.wallpaperBlur,
                  min: 0,
                  max: 12,
                  onChanged: (value) =>
                      controller.patch((p) => p.copyWith(wallpaperBlur: value)),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          TaxSection(
            title: 'Formatlar',
            child: Column(
              children: [
                _ChoiceRow(
                  label: 'Zaman formatı',
                  value: prefs.timeFormat,
                  options: const {'24': '24 Saat', '12': '12 Saat'},
                  onChanged: (value) =>
                      controller.patch((p) => p.copyWith(timeFormat: value)),
                ),
                _ChoiceRow(
                  label: 'Tarih formatı',
                  value: prefs.dateFormat,
                  options: const {'local': 'Lokal', 'iso': 'ISO'},
                  onChanged: (value) =>
                      controller.patch((p) => p.copyWith(dateFormat: value)),
                ),
                _ChoiceRow(
                  label: 'Kod blokları',
                  value: prefs.codeTheme,
                  options: const {
                    'taxchat-dark': 'AethroWire Dark',
                    'classic': 'Classic',
                    'high-contrast': 'High Contrast',
                  },
                  onChanged: (value) =>
                      controller.patch((p) => p.copyWith(codeTheme: value)),
                ),
                _ChoiceRow(
                  label: 'Renk körlüğü modu',
                  value: prefs.colorBlindMode,
                  options: const {
                    'none': 'Kapalı',
                    'protanopia': 'Protanopia',
                    'deuteranopia': 'Deuteranopia',
                    'tritanopia': 'Tritanopia',
                  },
                  onChanged: (value) => controller.patch(
                    (p) => p.copyWith(colorBlindMode: value),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class NotificationsSettingsPage extends ConsumerWidget {
  const NotificationsSettingsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final prefs = ref.watch(appPreferencesProvider);
    final controller = ref.read(appPreferencesProvider.notifier);

    return Scaffold(
      backgroundColor: context.colors.sidebar,
      appBar: AppBar(title: const Text('Bildirimler')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          TaxSection(
            title: 'Genel',
            child: Column(
              children: [
                _SwitchSetting(
                  label: 'Global sessize alma',
                  value: prefs.globalMute,
                  onChanged: (value) =>
                      controller.patch((p) => p.copyWith(globalMute: value)),
                ),
                _SwitchSetting(
                  label: 'Rahatsız Etmeyin',
                  value: prefs.dndEnabled,
                  onChanged: (value) =>
                      controller.patch((p) => p.copyWith(dndEnabled: value)),
                ),
                _SwitchSetting(
                  label: 'Titreşim',
                  value: prefs.vibration,
                  onChanged: (value) =>
                      controller.patch((p) => p.copyWith(vibration: value)),
                ),
                _SwitchSetting(
                  label: 'Pop-up bildirim',
                  value: prefs.popups,
                  onChanged: (value) =>
                      controller.patch((p) => p.copyWith(popups: value)),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          TaxSection(
            title: 'Bildirim Türleri',
            child: Column(
              children: const [
                TaxActionTile(
                  icon: Icons.alternate_email,
                  title: 'Mention',
                  subtitle: 'Ses: AethroWire Pop',
                ),
                TaxActionTile(
                  icon: Icons.person_outline,
                  title: 'DM',
                  subtitle: 'Ses: Soft Ping',
                ),
                TaxActionTile(
                  icon: Icons.groups_outlined,
                  title: 'Grup',
                  subtitle: 'Ses: Subtle',
                ),
                TaxActionTile(
                  icon: Icons.campaign_outlined,
                  title: 'Sistem',
                  subtitle: 'Ses: Announcement',
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class VoiceSettingsPage extends ConsumerWidget {
  const VoiceSettingsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final prefs = ref.watch(appPreferencesProvider);
    final controller = ref.read(appPreferencesProvider.notifier);
    return Scaffold(
      backgroundColor: context.colors.sidebar,
      appBar: AppBar(title: const Text('Ses Ayarları')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          TaxSection(
            title: 'Ses İşleme',
            child: Column(
              children: [
                _SwitchSetting(
                  label: 'Echo cancellation',
                  value: prefs.echoCancellation,
                  onChanged: (value) => controller.patch(
                    (p) => p.copyWith(echoCancellation: value),
                  ),
                ),
                _SwitchSetting(
                  label: 'Noise suppression',
                  value: prefs.noiseSuppression,
                  onChanged: (value) => controller.patch(
                    (p) => p.copyWith(noiseSuppression: value),
                  ),
                ),
                _SwitchSetting(
                  label: 'Auto gain control',
                  value: prefs.autoGainControl,
                  onChanged: (value) => controller.patch(
                    (p) => p.copyWith(autoGainControl: value),
                  ),
                ),
                _SwitchSetting(
                  label: 'Push-to-talk',
                  value: prefs.pushToTalk,
                  onChanged: (value) =>
                      controller.patch((p) => p.copyWith(pushToTalk: value)),
                ),
                _SliderSetting(
                  label: 'Voice activation threshold',
                  value: prefs.voiceActivationThreshold,
                  min: 0,
                  max: 1,
                  onChanged: (value) => controller.patch(
                    (p) => p.copyWith(voiceActivationThreshold: value),
                  ),
                ),
                _SwitchSetting(
                  label: 'Low bandwidth mode',
                  value: prefs.lowBandwidthMode,
                  onChanged: (value) => controller.patch(
                    (p) => p.copyWith(lowBandwidthMode: value),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          const TaxSection(
            title: 'Kalite',
            child: Column(
              children: [
                TaxActionTile(
                  icon: Icons.speed_outlined,
                  title: 'Bitrate',
                  subtitle: 'Adaptive bitrate',
                ),
                TaxActionTile(
                  icon: Icons.network_check,
                  title: 'Paket kaybı',
                  subtitle: 'Kalite göstergesi arama ekranında görünür',
                ),
                TaxActionTile(
                  icon: Icons.meeting_room_outlined,
                  title: 'Waiting room / lobby',
                  subtitle: 'Host kontrolleri ile çalışır',
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class PrivacySettingsPage extends ConsumerWidget {
  const PrivacySettingsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final prefs = ref.watch(appPreferencesProvider);
    final controller = ref.read(appPreferencesProvider.notifier);
    return Scaffold(
      backgroundColor: context.colors.sidebar,
      appBar: AppBar(title: const Text('Gizlilik')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          TaxSection(
            title: 'Paylaşım',
            child: Column(
              children: [
                _SwitchSetting(
                  label: 'Konum paylaşımı',
                  value: prefs.locationSharing,
                  onChanged: (value) => controller.patch(
                    (p) => p.copyWith(locationSharing: value),
                  ),
                ),
                _SwitchSetting(
                  label: 'Medya otomatik indirme',
                  value: prefs.mediaAutoDownload,
                  onChanged: (value) => controller.patch(
                    (p) => p.copyWith(mediaAutoDownload: value),
                  ),
                ),
                TaxActionTile(
                  icon: Icons.block,
                  title: 'Engellenen Kullanıcılar',
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute(builder: (_) => const BlockedUsersPage()),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class SecuritySettingsPage extends ConsumerWidget {
  const SecuritySettingsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Scaffold(
      backgroundColor: context.colors.sidebar,
      appBar: AppBar(title: const Text('Güvenlik')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          ref
              .watch(twoFactorStatusProvider)
              .when(
                data: (status) => TaxSection(
                  title: 'İki Adımlı Doğrulama',
                  subtitle: status.enabled
                      ? '${status.backupCodeCount} yedek kod'
                      : 'Kapalı',
                  child: Column(
                    children: [
                      TaxActionTile(
                        icon: status.enabled
                            ? Icons.verified_user
                            : Icons.verified_user_outlined,
                        title: status.enabled ? '2FA Aktif' : '2FA Kur',
                        onTap: () =>
                            _openTwoFactorSheet(context, ref, status.enabled),
                      ),
                      TaxActionTile(
                        icon: Icons.key_outlined,
                        title: 'Yedek Kodlar',
                        subtitle: 'Kodları yenile',
                        onTap: () => _openBackupCodeDialog(context, ref),
                      ),
                    ],
                  ),
                ),
                error: (_, __) => const TaxSection(
                  title: 'İki Adımlı Doğrulama',
                  child: Text('Durum alınamadı'),
                ),
                loading: () => const Center(child: CircularProgressIndicator()),
              ),
          const SizedBox(height: 14),
          TaxSection(
            title: 'Passkey',
            child: Column(
              children: const [
                TaxActionTile(
                  icon: Icons.fingerprint,
                  title: 'Passkey Girişi',
                  subtitle: 'WebAuthn kimlik bilgileri',
                ),
                TaxActionTile(
                  icon: Icons.devices_other_outlined,
                  title: 'Güvenli Cihazlar',
                  subtitle: 'Yeni cihaz onayı oturumlarda yönetilir',
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          TaxSection(title: 'IP Allowlist / Blocklist', child: _IpRulesPanel()),
        ],
      ),
    );
  }

  void _openTwoFactorSheet(BuildContext context, WidgetRef ref, bool enabled) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _TwoFactorSheet(enabled: enabled),
    );
  }

  void _openBackupCodeDialog(BuildContext context, WidgetRef ref) {
    final password = TextEditingController();
    final code = TextEditingController();
    showDialog(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Yedek Kodları Yenile'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: password,
              obscureText: true,
              decoration: const InputDecoration(labelText: 'Şifre'),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: code,
              decoration: const InputDecoration(labelText: 'Kod'),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Vazgeç'),
          ),
          FilledButton(
            onPressed: () async {
              final codes = await ref
                  .read(userRepositoryProvider)
                  .regenerateBackupCodes(
                    password: password.text,
                    code: code.text,
                  );
              if (!context.mounted) return;
              Navigator.of(context).pop();
              _showCodes(context, codes);
            },
            child: const Text('Yenile'),
          ),
        ],
      ),
    );
  }
}

class _TwoFactorSheet extends ConsumerStatefulWidget {
  const _TwoFactorSheet({required this.enabled});

  final bool enabled;

  @override
  ConsumerState<_TwoFactorSheet> createState() => _TwoFactorSheetState();
}

class _TwoFactorSheetState extends ConsumerState<_TwoFactorSheet> {
  final _code = TextEditingController();
  final _password = TextEditingController();
  TwoFactorSetup? _setup;

  @override
  void dispose() {
    _code.dispose();
    _password.dispose();
    super.dispose();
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
        child: TaxSection(
          title: widget.enabled ? '2FA Kapat' : '2FA Kur',
          child: Column(
            children: [
              if (!widget.enabled && _setup == null)
                FilledButton.icon(
                  onPressed: () async {
                    final setup = await ref
                        .read(userRepositoryProvider)
                        .setupTwoFactor();
                    setState(() => _setup = setup);
                  },
                  icon: const Icon(Icons.qr_code_2),
                  label: const Text('Kurulumu Başlat'),
                ),
              if (_setup != null) ...[
                SelectableText(_setup!.secret ?? 'Secret alınamadı'),
                const SizedBox(height: 12),
              ],
              if (widget.enabled)
                TextField(
                  controller: _password,
                  obscureText: true,
                  decoration: const InputDecoration(labelText: 'Şifre'),
                ),
              const SizedBox(height: 12),
              TextField(
                controller: _code,
                decoration: const InputDecoration(labelText: 'Doğrulama kodu'),
              ),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: () async {
                  if (widget.enabled) {
                    await ref
                        .read(userRepositoryProvider)
                        .disableTwoFactor(
                          password: _password.text,
                          code: _code.text,
                        );
                  } else {
                    final codes = await ref
                        .read(userRepositoryProvider)
                        .enableTwoFactor(_code.text);
                    if (context.mounted) _showCodes(context, codes);
                  }
                  ref.invalidate(twoFactorStatusProvider);
                  if (context.mounted) Navigator.of(context).pop();
                },
                child: Text(widget.enabled ? 'Kapat' : 'Aktifleştir'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _IpRulesPanel extends ConsumerStatefulWidget {
  @override
  ConsumerState<_IpRulesPanel> createState() => _IpRulesPanelState();
}

class _IpRulesPanelState extends ConsumerState<_IpRulesPanel> {
  final _ip = TextEditingController();
  String _type = 'allow';

  @override
  void dispose() {
    _ip.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _ip,
                decoration: const InputDecoration(labelText: 'IP adresi'),
              ),
            ),
            const SizedBox(width: 8),
            DropdownButton<String>(
              value: _type,
              items: const [
                DropdownMenuItem(value: 'allow', child: Text('Allow')),
                DropdownMenuItem(value: 'block', child: Text('Block')),
              ],
              onChanged: (value) => setState(() => _type = value ?? 'allow'),
            ),
          ],
        ),
        const SizedBox(height: 10),
        FilledButton.icon(
          onPressed: () async {
            await ref
                .read(userRepositoryProvider)
                .addIpRule(type: _type, ip: _ip.text.trim());
            _ip.clear();
            ref.invalidate(ipRulesProvider);
          },
          icon: const Icon(Icons.add),
          label: const Text('Kural Ekle'),
        ),
        const SizedBox(height: 12),
        ref
            .watch(ipRulesProvider)
            .when(
              data: (rules) => Column(
                children: [
                  for (final rule in rules)
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text(rule.ip),
                      subtitle: Text(rule.type),
                      trailing: IconButton(
                        icon: const Icon(Icons.delete_outline),
                        onPressed: () async {
                          await ref
                              .read(userRepositoryProvider)
                              .deleteIpRule(rule.id);
                          ref.invalidate(ipRulesProvider);
                        },
                      ),
                    ),
                ],
              ),
              error: (_, __) => const Text('Kurallar alınamadı'),
              loading: () => const CircularProgressIndicator(),
            ),
      ],
    );
  }
}

final sessionTimeoutProvider = FutureProvider.autoDispose<int>((ref) async {
  final settings = await ref.watch(userRepositoryProvider).fetchSettings();
  return (settings['sessionTimeoutMinutes'] as num?)?.toInt() ?? 0;
});

class SessionTimeoutSection extends ConsumerStatefulWidget {
  const SessionTimeoutSection({super.key});

  static const options = {
    0: 'Hiçbir zaman',
    525600: '1 yıl sonra',
    129600: '90 gün sonra',
    43200: '30 gün sonra',
    20160: '14 gün sonra',
    10080: '7 gün sonra',
    4320: '3 gün sonra',
    1440: '1 gün sonra',
    720: '12 saat sonra',
    240: '4 saat sonra',
    60: '1 saat sonra',
    30: '30 dakika sonra',
  };

  @override
  ConsumerState<SessionTimeoutSection> createState() =>
      _SessionTimeoutSectionState();
}

class _SessionTimeoutSectionState extends ConsumerState<SessionTimeoutSection> {
  bool _saving = false;

  Future<void> _save(int minutes) async {
    setState(() => _saving = true);
    try {
      await ref.read(userRepositoryProvider).updateSettings({
        'sessionTimeoutMinutes': minutes,
      });
      toast('Oturum süresi kaydedildi');
    } catch (_) {
      toast('Oturum süresi kaydedilemedi');
    }
    if (!mounted) return;
    // Kaydedilemediyse alan sunucudaki değere döner.
    ref.invalidate(sessionTimeoutProvider);
    setState(() => _saving = false);
  }

  @override
  Widget build(BuildContext context) {
    final current = ref.watch(sessionTimeoutProvider);
    return TaxSection(
      title: 'Oturumun Açık Kalma Süresi',
      subtitle:
          'Uygulamayı hiç kullanmazsan oturumun ne zaman kapansın? Her '
          'kullanımda süre baştan başlar, bütün cihazların için geçerlidir.',
      child: current.when(
        skipLoadingOnRefresh: false,
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (_, _) => TextButton(
          onPressed: () => ref.invalidate(sessionTimeoutProvider),
          child: const Text('Yüklenemedi, tekrar dene'),
        ),
        data: (minutes) => DropdownButtonFormField<int>(
          initialValue: SessionTimeoutSection.options.containsKey(minutes)
              ? minutes
              : null,
          isExpanded: true,
          items: [
            for (final option in SessionTimeoutSection.options.entries)
              DropdownMenuItem(value: option.key, child: Text(option.value)),
          ],
          onChanged: _saving
              ? null
              : (value) {
                  if (value != null && value != minutes) _save(value);
                },
          decoration: const InputDecoration(labelText: 'Kullanılmazsa kapat'),
        ),
      ),
    );
  }
}

class AccountSettingsPage extends ConsumerWidget {
  const AccountSettingsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Scaffold(
      backgroundColor: context.colors.sidebar,
      appBar: AppBar(title: const Text('Hesap ve Oturumlar')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          const SessionTimeoutSection(),
          const SizedBox(height: 14),
          ref
              .watch(sessionsProvider)
              .when(
                data: (sessions) => TaxSection(
                  title: 'Aktif Oturumlar',
                  subtitle: '${sessions.length} kayıt',
                  trailing: TextButton(
                    onPressed: () async {
                      await ref
                          .read(userRepositoryProvider)
                          .revokeOtherSessions();
                      ref.invalidate(sessionsProvider);
                    },
                    child: const Text('Diğerlerini kapat'),
                  ),
                  child: Column(
                    children: [
                      for (final session in sessions)
                        ListTile(
                          contentPadding: EdgeInsets.zero,
                          leading: Icon(
                            session.isTrusted
                                ? Icons.verified_user_outlined
                                : Icons.devices_outlined,
                          ),
                          title: Text(
                            session.deviceName ?? session.appName ?? 'Cihaz',
                          ),
                          subtitle: Text(
                            [
                              session.ipAddress ?? '-',
                              if (session.lastSeenAt != null)
                                DateFormat(
                                  'dd MMM HH:mm',
                                ).format(session.lastSeenAt!.toLocal()),
                              if (session.pendingApproval) 'onay bekliyor',
                            ].join(' • '),
                          ),
                          trailing: PopupMenuButton<String>(
                            onSelected: (value) async {
                              final repo = ref.read(userRepositoryProvider);
                              if (value == 'trust') {
                                await repo.updateSession(
                                  session.id,
                                  isTrusted: !session.isTrusted,
                                );
                              } else if (value == 'approve') {
                                await repo.approveSession(session.id);
                              } else if (value == 'deny') {
                                await repo.denySession(session.id);
                              } else {
                                await repo.revokeSession(session.id);
                              }
                              ref.invalidate(sessionsProvider);
                            },
                            itemBuilder: (_) => [
                              PopupMenuItem(
                                value: 'trust',
                                child: Text(
                                  session.isTrusted
                                      ? 'Güveni kaldır'
                                      : 'Güvenli cihaz yap',
                                ),
                              ),
                              if (session.pendingApproval)
                                const PopupMenuItem(
                                  value: 'approve',
                                  child: Text('Onayla'),
                                ),
                              if (session.pendingApproval)
                                const PopupMenuItem(
                                  value: 'deny',
                                  child: Text('Reddet'),
                                ),
                              const PopupMenuDivider(),
                              const PopupMenuItem(
                                value: 'revoke',
                                child: Text('Oturumu kapat'),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
                ),
                error: (_, __) => const TaxEmptyState(
                  icon: Icons.devices_outlined,
                  title: 'Oturumlar yüklenemedi',
                  subtitle: 'Tekrar deneyin.',
                ),
                loading: () => const Center(child: CircularProgressIndicator()),
              ),
          const SizedBox(height: 14),
          TaxSection(
            title: 'Hesap İşlemleri',
            child: Column(
              children: [
                TaxActionTile(
                  icon: Icons.pause_circle_outline,
                  title: 'Hesabı Dondur',
                  destructive: true,
                  onTap: () => _passwordAction(
                    context,
                    title: 'Hesabı Dondur',
                    action: (password) => ref
                        .read(userRepositoryProvider)
                        .deactivateAccount(password),
                  ),
                ),
                TaxActionTile(
                  icon: Icons.delete_forever_outlined,
                  title: 'Hesabı Sil',
                  subtitle: 'Bu işlem geri alınamaz',
                  destructive: true,
                  onTap: () => _passwordAction(
                    context,
                    title: 'Hesabı Sil',
                    action: (password) => ref
                        .read(userRepositoryProvider)
                        .deleteAccount(password),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class PremiumSettingsPage extends ConsumerStatefulWidget {
  const PremiumSettingsPage({super.key});

  @override
  ConsumerState<PremiumSettingsPage> createState() =>
      _PremiumSettingsPageState();
}

class _PremiumSettingsPageState extends ConsumerState<PremiumSettingsPage> {
  final _code = TextEditingController();
  bool _annual = true;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Scaffold(
      backgroundColor: colors.sidebar,
      appBar: AppBar(title: const Text('Premium')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          ref
              .watch(subscriptionProvider)
              .when(
                data: (sub) => TaxSection(
                  title: 'Mevcut Plan',
                  child: Row(
                    children: [
                      TaxBadge(
                        label: sub.isActive ? sub.planName : 'Ücretsiz',
                        color: sub.isActive ? colors.warning : colors.textFaint,
                        icon: Icons.star,
                      ),
                      const SizedBox(width: 12),
                      Expanded(child: Text(sub.status)),
                    ],
                  ),
                ),
                error: (_, __) => const SizedBox.shrink(),
                loading: () => const LinearProgressIndicator(minHeight: 2),
              ),
          const SizedBox(height: 14),
          TaxSection(
            title: 'Premium Kod Kullan',
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _code,
                    decoration: const InputDecoration(
                      hintText: 'TAX-AB12-CD34',
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                FilledButton(
                  onPressed: () async {
                    await ref
                        .read(premiumRepositoryProvider)
                        .redeemCode(_code.text.trim());
                    ref.invalidate(subscriptionProvider);
                  },
                  child: const Text('Kullan'),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Text('Aylık'),
              Switch(
                value: _annual,
                onChanged: (value) => setState(() => _annual = value),
              ),
              const Text('Yıllık'),
              const SizedBox(width: 8),
              const TaxBadge(label: '%20 Tasarruf'),
            ],
          ),
          const SizedBox(height: 14),
          ref
              .watch(premiumPlansProvider)
              .when(
                data: (plans) => Column(
                  children: [
                    for (final plan in plans) ...[
                      _PlanCard(plan: plan, annual: _annual),
                      const SizedBox(height: 12),
                    ],
                  ],
                ),
                error: (_, __) => const TaxEmptyState(
                  icon: Icons.star_border,
                  title: 'Planlar yüklenemedi',
                  subtitle: 'Tekrar deneyin.',
                ),
                loading: () => const Center(child: CircularProgressIndicator()),
              ),
        ],
      ),
    );
  }
}

class _PlanCard extends ConsumerWidget {
  const _PlanCard({required this.plan, required this.annual});

  final PremiumPlan plan;
  final bool annual;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final price = annual
        ? plan.annualPrice ?? plan.monthlyPrice
        : plan.monthlyPrice;
    return TaxSection(
      title: plan.name,
      subtitle: price == null ? null : '₺${price.toStringAsFixed(2)} / ay',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final feature in plan.features)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                children: [
                  const Icon(Icons.check_circle_outline, size: 18),
                  const SizedBox(width: 8),
                  Expanded(child: Text(feature)),
                ],
              ),
            ),
          const SizedBox(height: 10),
          FilledButton(
            onPressed: () async {
              await ref.read(premiumRepositoryProvider).subscribe(plan.id);
              ref.invalidate(subscriptionProvider);
            },
            child: const Text('Satın Al'),
          ),
        ],
      ),
    );
  }
}

class BlockedUsersPage extends ConsumerWidget {
  const BlockedUsersPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Scaffold(
      backgroundColor: context.colors.sidebar,
      appBar: AppBar(title: const Text('Engellenen Kullanıcılar')),
      body: ref
          .watch(blockedUsersProvider)
          .when(
            data: (users) {
              if (users.isEmpty) {
                return const TaxEmptyState(
                  icon: Icons.block,
                  title: 'Engellenen kullanıcı yok',
                  subtitle: 'Engellediğiniz kullanıcılar burada görünür.',
                );
              }
              return ListView.separated(
                padding: const EdgeInsets.all(16),
                itemCount: users.length,
                separatorBuilder: (_, __) => const SizedBox(height: 8),
                itemBuilder: (context, index) {
                  final user = users[index];
                  return Card(
                    child: ListTile(
                      leading: TaxAvatar(
                        name: user.visibleName,
                        avatarUrl: user.avatarUrl,
                      ),
                      title: Text(user.visibleName),
                      subtitle: Text('@${user.username}'),
                      trailing: TextButton(
                        onPressed: () async {
                          await ref
                              .read(userRepositoryProvider)
                              .unblockUser(user.id);
                          ref.invalidate(blockedUsersProvider);
                        },
                        child: const Text('Kaldır'),
                      ),
                    ),
                  );
                },
              );
            },
            error: (_, __) => const TaxEmptyState(
              icon: Icons.block,
              title: 'Liste yüklenemedi',
              subtitle: 'Tekrar deneyin.',
            ),
            loading: () => const Center(child: CircularProgressIndicator()),
          ),
    );
  }
}

class AboutSettingsPage extends StatelessWidget {
  const AboutSettingsPage({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: context.colors.sidebar,
      appBar: AppBar(title: const Text('Hakkında')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: const [
          TaxSection(
            title: 'AethroWire',
            subtitle: 'Versiyon 1.0.0',
            child: Column(
              children: [
                TaxChatMark(size: 56),
                SizedBox(height: 14),
                Text(
                  'Güvenli mesajlaşma, grup yönetimi ve moderasyon deneyimi.',
                  textAlign: TextAlign.center,
                ),
              ],
            ),
          ),
          SizedBox(height: 14),
          TaxSection(
            title: 'Güncelleme',
            child: Column(
              children: [
                TaxActionTile(
                  icon: Icons.system_update_alt,
                  title: 'Güncelleme Kontrol Et',
                  subtitle: 'İmza doğrulama destekli güncelleme akışı',
                ),
                TaxActionTile(
                  icon: Icons.public,
                  title: 'Web Sitesi',
                  subtitle: 'miyotu.com',
                ),
                TaxActionTile(
                  icon: Icons.policy_outlined,
                  title: 'Gizlilik Politikası',
                  subtitle: 'miyotu.com/privacy-policy',
                ),
                TaxActionTile(
                  icon: Icons.help_outline,
                  title: 'Yardım ve Destek',
                  subtitle: 'miyotu.com/talep',
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _SwitchSetting extends StatelessWidget {
  const _SwitchSetting({
    required this.label,
    required this.value,
    required this.onChanged,
  });

  final String label;
  final bool value;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    return SwitchListTile(
      contentPadding: EdgeInsets.zero,
      title: Text(label),
      value: value,
      onChanged: onChanged,
    );
  }
}

class _SliderSetting extends StatelessWidget {
  const _SliderSetting({
    required this.label,
    required this.value,
    required this.min,
    required this.max,
    required this.onChanged,
  });

  final String label;
  final double value;
  final double min;
  final double max;
  final ValueChanged<double> onChanged;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(child: Text(label)),
            Text(
              value.toStringAsFixed(2),
              style: TextStyle(color: colors.textMuted),
            ),
          ],
        ),
        Slider(
          value: value.clamp(min, max),
          min: min,
          max: max,
          onChanged: onChanged,
        ),
      ],
    );
  }
}

class _ChoiceRow extends StatelessWidget {
  const _ChoiceRow({
    required this.label,
    required this.value,
    required this.options,
    required this.onChanged,
  });

  final String label;
  final String value;
  final Map<String, String> options;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: DropdownButtonFormField<String>(
        value: value,
        decoration: InputDecoration(labelText: label),
        items: options.entries
            .map(
              (entry) =>
                  DropdownMenuItem(value: entry.key, child: Text(entry.value)),
            )
            .toList(),
        onChanged: (value) {
          if (value != null) onChanged(value);
        },
      ),
    );
  }
}

void _passwordAction(
  BuildContext context, {
  required String title,
  required Future<void> Function(String password) action,
}) {
  final controller = TextEditingController();
  showDialog(
    context: context,
    builder: (context) => AlertDialog(
      title: Text(title),
      content: TextField(
        controller: controller,
        obscureText: true,
        decoration: const InputDecoration(labelText: 'Şifre'),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Vazgeç'),
        ),
        FilledButton(
          onPressed: () async {
            await action(controller.text);
            if (context.mounted) Navigator.of(context).pop();
          },
          child: const Text('Onayla'),
        ),
      ],
    ),
  );
}

void _showCodes(BuildContext context, List<String> codes) {
  showDialog(
    context: context,
    builder: (context) => AlertDialog(
      title: const Text('Yedek Kodlar'),
      content: SelectableText(codes.join('\n')),
      actions: [
        FilledButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Tamam'),
        ),
      ],
    ),
  );
}
