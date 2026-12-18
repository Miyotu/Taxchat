import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/app_nav.dart';
import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import 'admin_badges_screen.dart';
import 'admin_manage_screens.dart';
import 'admin_repository.dart';

final adminMetricsProvider = FutureProvider<List<AdminMetric>>((ref) async {
  return ref.watch(adminRepositoryProvider).fetchDashboardMetrics();
});

final adminUsersProvider = FutureProvider<List<AdminUser>>((ref) async {
  return ref.watch(adminRepositoryProvider).fetchUsers();
});

final adminCommandsProvider = FutureProvider<List<AdminCommand>>((ref) async {
  return ref.watch(adminRepositoryProvider).fetchCommands();
});

class AdminScreen extends ConsumerStatefulWidget {
  const AdminScreen({super.key});

  @override
  ConsumerState<AdminScreen> createState() => _AdminScreenState();
}

class _AdminScreenState extends ConsumerState<AdminScreen> {
  int _tab = 0;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Admin Paneli'),
        actions: [
          IconButton(
            tooltip: 'Yenile',
            icon: const Icon(Icons.refresh),
            onPressed: () {
              ref.invalidate(adminMetricsProvider);
              ref.invalidate(adminUsersProvider);
              ref.invalidate(adminCommandsProvider);
            },
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        children: [
          TaxSection(
            title: 'Kontrol Merkezi',
            subtitle: 'İstatistik, moderasyon, premium ve sistem yönetimi.',
            child: SegmentedButton<int>(
              selected: {_tab},
              onSelectionChanged: (value) => setState(() => _tab = value.first),
              segments: const [
                ButtonSegment(
                  value: 0,
                  icon: Icon(Icons.dashboard_outlined),
                  label: Text('Özet'),
                ),
                ButtonSegment(
                  value: 1,
                  icon: Icon(Icons.people_outline),
                  label: Text('Kullanıcı'),
                ),
                ButtonSegment(
                  value: 2,
                  icon: Icon(Icons.terminal),
                  label: Text('Komut'),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          if (_tab == 0) ...[
            ref
                .watch(adminMetricsProvider)
                .when(
                  data: (metrics) => _MetricsGrid(metrics: metrics),
                  error: (_, __) => const TaxEmptyState(
                    icon: Icons.shield_outlined,
                    title: 'Dashboard yüklenemedi',
                    subtitle: 'Admin yetkisini veya bağlantıyı kontrol edin.',
                  ),
                  loading: () => Center(
                    child: Padding(
                      padding: const EdgeInsets.all(28),
                      child: CircularProgressIndicator(color: colors.primary),
                    ),
                  ),
                ),
            const SizedBox(height: 14),
            TaxSection(
              title: 'Topluluk',
              child: Column(
                children: [
                  TaxActionTile(
                    icon: Icons.dns_outlined,
                    title: 'Sunucular',
                    subtitle: 'Kurallar, üyeler, kanallar ve işlemler',
                    onTap: () =>
                        pushPage(const AdminThingsScreen(kind: 'servers')),
                  ),
                  TaxActionTile(
                    icon: Icons.groups_outlined,
                    title: 'Gruplar',
                    subtitle: 'Kurallar, üyeler ve roller',
                    onTap: () =>
                        pushPage(const AdminThingsScreen(kind: 'groups')),
                  ),
                  TaxActionTile(
                    icon: Icons.verified_outlined,
                    title: 'Rozetler',
                    subtitle: 'Rozet oluştur, düzenle ve ver',
                    onTap: () => pushPage(const AdminBadgesScreen()),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            TaxSection(
              title: 'Moderasyon',
              child: Column(
                children: [
                  TaxActionTile(
                    icon: Icons.report_outlined,
                    title: 'Raporlar',
                    subtitle: 'Kullanıcı ve mesaj raporları',
                    onTap: () => _openJsonList(
                      title: 'Raporlar',
                      loader: ref.read(adminRepositoryProvider).fetchReports,
                    ),
                  ),
                  TaxActionTile(
                    icon: Icons.history,
                    title: 'Audit Log',
                    subtitle: 'Kullanıcı ve admin işlemleri',
                    onTap: () => _openJsonList(
                      title: 'Audit Log',
                      loader: ref.read(adminRepositoryProvider).fetchAuditLogs,
                    ),
                  ),
                  TaxActionTile(
                    icon: Icons.flag_outlined,
                    title: 'Feature Flags',
                    subtitle: 'Özellik aç/kapat',
                    onTap: () => _openJsonList(
                      title: 'Feature Flags',
                      loader: ref
                          .read(adminRepositoryProvider)
                          .fetchFeatureFlags,
                    ),
                  ),
                  TaxActionTile(
                    icon: Icons.tune,
                    title: 'Sistem Ayarları',
                    subtitle: 'Global ayarlar',
                    onTap: () => _openJsonList(
                      title: 'Sistem Ayarları',
                      loader: ref
                          .read(adminRepositoryProvider)
                          .fetchSystemSettings,
                    ),
                  ),
                  TaxActionTile(
                    icon: Icons.notifications_active_outlined,
                    title: 'Sistem Bildirimi Gönder',
                    onTap: _openNotificationDialog,
                  ),
                ],
              ),
            ),
          ],
          if (_tab == 1)
            ref
                .watch(adminUsersProvider)
                .when(
                  data: (users) => TaxSection(
                    title: 'Kullanıcılar',
                    subtitle: '${users.length} kayıt',
                    child: Column(
                      children: [
                        for (final user in users.take(50))
                          ListTile(
                            contentPadding: EdgeInsets.zero,
                            leading: TaxAvatar(
                              name: user.visibleName,
                              radius: 21,
                            ),
                            title: Text(user.visibleName),
                            subtitle: Text(
                              '@${user.username} • ${user.role ?? 'user'}',
                            ),
                            trailing: PopupMenuButton<String>(
                              onSelected: (value) =>
                                  _handleUserAction(user, value),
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
                                  value: 'support',
                                  child: Text('Support yap'),
                                ),
                                PopupMenuDivider(),
                                PopupMenuItem(
                                  value: 'ban',
                                  child: Text('Banla'),
                                ),
                                PopupMenuItem(
                                  value: 'unban',
                                  child: Text('Ban kaldır'),
                                ),
                              ],
                            ),
                          ),
                      ],
                    ),
                  ),
                  error: (_, __) => const TaxEmptyState(
                    icon: Icons.people_outline,
                    title: 'Kullanıcılar yüklenemedi',
                    subtitle: 'Tekrar deneyin.',
                  ),
                  loading: () =>
                      const Center(child: CircularProgressIndicator()),
                ),
          if (_tab == 2)
            ref
                .watch(adminCommandsProvider)
                .when(
                  data: (commands) => TaxSection(
                    title: 'Admin Komutları',
                    subtitle: 'Sohbet içinde / ile çalışır.',
                    child: Column(
                      children: [
                        for (final command in commands)
                          ListTile(
                            contentPadding: EdgeInsets.zero,
                            leading: const Icon(Icons.terminal),
                            title: Text(command.name),
                            subtitle: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(command.description),
                                const SizedBox(height: 4),
                                Text(
                                  command.usage,
                                  style: TextStyle(
                                    color: colors.primary,
                                    fontFamily: 'monospace',
                                    fontSize: 12,
                                  ),
                                ),
                              ],
                            ),
                          ),
                      ],
                    ),
                  ),
                  error: (_, __) => const TaxEmptyState(
                    icon: Icons.terminal,
                    title: 'Komutlar yüklenemedi',
                    subtitle: 'Tekrar deneyin.',
                  ),
                  loading: () =>
                      const Center(child: CircularProgressIndicator()),
                ),
        ],
      ),
    );
  }

  void _handleUserAction(AdminUser user, String value) async {
    final repo = ref.read(adminRepositoryProvider);
    try {
      if (value == 'ban') {
        await repo.banUser(user.id, reason: 'Mobil admin panel');
      } else if (value == 'unban') {
        await repo.unbanUser(user.id);
      } else {
        await repo.setUserRole(user.id, value);
      }
      ref.invalidate(adminUsersProvider);
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(const SnackBar(content: Text('İşlem tamamlandı')));
      }
    } catch (_) {
      if (mounted) _openReauthDialog();
    }
  }

  void _openReauthDialog() {
    final password = TextEditingController();
    final code = TextEditingController();
    showDialog(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Yeniden Doğrulama'),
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
              decoration: const InputDecoration(labelText: '2FA kodu'),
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
              await ref
                  .read(adminRepositoryProvider)
                  .reauth(password: password.text, code: code.text);
              if (context.mounted) Navigator.of(context).pop();
            },
            child: const Text('Doğrula'),
          ),
        ],
      ),
    );
  }

  void _openNotificationDialog() {
    final title = TextEditingController();
    final message = TextEditingController();
    showDialog(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Sistem Bildirimi'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: title,
              decoration: const InputDecoration(labelText: 'Başlık'),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: message,
              maxLines: 3,
              decoration: const InputDecoration(labelText: 'Mesaj'),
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
              await ref
                  .read(adminRepositoryProvider)
                  .sendNotification(title: title.text, message: message.text);
              if (context.mounted) Navigator.of(context).pop();
            },
            child: const Text('Gönder'),
          ),
        ],
      ),
    );
  }

  void _openJsonList({
    required String title,
    required Future<List<Map<String, dynamic>>> Function() loader,
  }) {
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => _JsonListScreen(title: title, loader: loader),
      ),
    );
  }
}

class _MetricsGrid extends StatelessWidget {
  const _MetricsGrid({required this.metrics});

  final List<AdminMetric> metrics;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    if (metrics.isEmpty) {
      return const TaxEmptyState(
        icon: Icons.dashboard_outlined,
        title: 'Metrik yok',
        subtitle: 'Dashboard verisi boş döndü.',
      );
    }
    return GridView.builder(
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: 2,
        crossAxisSpacing: 10,
        mainAxisSpacing: 10,
        childAspectRatio: 1.45,
      ),
      itemCount: metrics.length,
      itemBuilder: (context, index) {
        final metric = metrics[index];
        return Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: colors.surface,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: colors.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Text(
                metric.value,
                style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                  fontWeight: FontWeight.w900,
                  color: colors.primary,
                ),
              ),
              const SizedBox(height: 5),
              Text(metric.label, style: TextStyle(color: colors.textMuted)),
            ],
          ),
        );
      },
    );
  }
}

class _JsonListScreen extends StatelessWidget {
  const _JsonListScreen({required this.title, required this.loader});

  final String title;
  final Future<List<Map<String, dynamic>>> Function() loader;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Scaffold(
      appBar: AppBar(title: Text(title)),
      body: FutureBuilder<List<Map<String, dynamic>>>(
        future: loader(),
        builder: (context, snapshot) {
          if (snapshot.connectionState == ConnectionState.waiting) {
            return const Center(child: CircularProgressIndicator());
          }
          final items = snapshot.data ?? const [];
          if (items.isEmpty) {
            return TaxEmptyState(
              icon: Icons.inbox_outlined,
              title: '$title boş',
              subtitle: 'Gösterilecek kayıt bulunamadı.',
            );
          }
          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: items.length,
            separatorBuilder: (_, __) => const SizedBox(height: 10),
            itemBuilder: (context, index) {
              final item = items[index];
              final primary =
                  item['title'] ??
                  item['action'] ??
                  item['key'] ??
                  item['username'] ??
                  item['id'] ??
                  'Kayıt';
              return Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: colors.surface,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: colors.border),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      primary.toString(),
                      style: const TextStyle(fontWeight: FontWeight.w900),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      item.entries
                          .take(6)
                          .map((e) => '${e.key}: ${e.value}')
                          .join('\n'),
                      style: TextStyle(color: colors.textMuted, fontSize: 12),
                    ),
                  ],
                ),
              );
            },
          );
        },
      ),
    );
  }
}
