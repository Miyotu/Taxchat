import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import 'call_repository.dart';

class CallListScreen extends ConsumerWidget {
  const CallListScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = context.colors;
    return Scaffold(
      appBar: AppBar(title: const Text('Aramalar')),
      body: RefreshIndicator(
        onRefresh: () async => ref.invalidate(callHistoryProvider),
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
          children: [
            TaxSection(
              title: 'Arama Kontrolü',
              subtitle: 'Ses, görüntü, ekran paylaşımı ve kalite ayarları.',
              child: Column(
                children: [
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      TaxBadge(label: 'Push-to-talk', color: colors.primary),
                      TaxBadge(label: 'Deafen', color: colors.error),
                      TaxBadge(label: 'Speaker view', color: colors.info),
                      TaxBadge(label: 'Lobby', color: colors.warning),
                      TaxBadge(label: 'Low bandwidth', color: colors.success),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            TaxSection(
              title: 'Planlı Arama',
              subtitle: 'Takvim bağlantısı ve hatırlatıcı.',
              child: Column(
                children: [
                  TaxActionTile(
                    icon: Icons.event_available_outlined,
                    title: 'Toplantı Planla',
                    subtitle: 'Google Calendar bağlantısı',
                    onTap: () => _toast(context, 'Planlı arama kaydedildi'),
                  ),
                  TaxActionTile(
                    icon: Icons.settings_voice_outlined,
                    title: 'Cihaz Test Sihirbazı',
                    subtitle: 'Mikrofon, kamera ve hoparlör',
                    onTap: () => _openDeviceTest(context),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            ref
                .watch(callHistoryProvider)
                .when(
                  data: (calls) {
                    if (calls.isEmpty) {
                      return const TaxEmptyState(
                        icon: Icons.call_outlined,
                        title: 'Arama geçmişi boş',
                        subtitle: 'Yeni aramalar burada görünecek.',
                      );
                    }
                    return TaxSection(
                      title: 'Geçmiş',
                      subtitle: '${calls.length} arama',
                      child: Column(
                        children: [
                          for (final call in calls) _CallTile(call: call),
                        ],
                      ),
                    );
                  },
                  error: (_, __) => const TaxEmptyState(
                    icon: Icons.cloud_off_outlined,
                    title: 'Arama geçmişi yüklenemedi',
                    subtitle: 'Lütfen tekrar deneyin.',
                  ),
                  loading: () => const Center(
                    child: Padding(
                      padding: EdgeInsets.all(26),
                      child: CircularProgressIndicator(),
                    ),
                  ),
                ),
          ],
        ),
      ),
    );
  }

  void _openDeviceTest(BuildContext context) {
    showModalBottomSheet(
      context: context,
      showDragHandle: true,
      builder: (_) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 18),
          child: TaxSection(
            title: 'Cihaz Testi',
            child: Column(
              children: const [
                TaxActionTile(
                  icon: Icons.mic_outlined,
                  title: 'Mikrofon',
                  subtitle: 'Hazır',
                ),
                TaxActionTile(
                  icon: Icons.videocam_outlined,
                  title: 'Kamera',
                  subtitle: 'Hazır',
                ),
                TaxActionTile(
                  icon: Icons.volume_up_outlined,
                  title: 'Hoparlör',
                  subtitle: 'Hazır',
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  void _toast(BuildContext context, String message) {
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }
}

final callHistoryProvider = FutureProvider<List<CallRecord>>((ref) async {
  return ref.watch(callRepositoryProvider).fetchHistory();
});

class _CallTile extends StatelessWidget {
  const _CallTile({required this.call});

  final CallRecord call;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final time = call.createdAt != null
        ? DateFormat('dd MMM HH:mm').format(call.createdAt!.toLocal())
        : '';
    return ListTile(
      contentPadding: EdgeInsets.zero,
      leading: Container(
        width: 42,
        height: 42,
        decoration: BoxDecoration(
          color: colors.primary.withValues(alpha: 0.13),
          borderRadius: BorderRadius.circular(13),
        ),
        child: Icon(
          call.callType == 'video'
              ? Icons.videocam_outlined
              : Icons.call_outlined,
          color: colors.primary,
        ),
      ),
      title: Text(call.conversationName ?? call.callerName ?? 'Arama'),
      subtitle: Text(time),
      trailing: TaxBadge(label: call.status),
    );
  }
}
