import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_nav.dart';
import '../../core/app_preferences.dart';
import '../../core/providers.dart';
import 'server_channel_screen.dart';
import 'server_models.dart';
import 'server_store.dart';

/// `server:activity`: üyesi olduğun bir sunucuda yeni mesaj.
class ServerActivity {
  const ServerActivity({
    required this.serverId,
    required this.channelId,
    this.serverName = '',
    this.channelName = '',
    this.authorName = '',
    this.messageType = 'text',
    this.preview = '',
    this.mentioned = false,
    this.notify = false,
  });

  final int serverId;
  final int channelId;
  final String serverName;
  final String channelName;
  final String authorName;
  final String messageType;
  final String preview;
  final bool mentioned;

  /// Sunucu, üyenin bildirim seviyesine göre karar verir.
  final bool notify;

  factory ServerActivity.fromJson(Map<dynamic, dynamic> json) => ServerActivity(
    serverId: int.tryParse('${json['serverId']}') ?? 0,
    channelId: int.tryParse('${json['channelId']}') ?? 0,
    serverName: json['serverName']?.toString() ?? '',
    channelName: json['channelName']?.toString() ?? '',
    authorName: json['authorName']?.toString() ?? '',
    messageType: json['messageType']?.toString() ?? 'text',
    preview: json['preview']?.toString() ?? '',
    mentioned: json['mentioned'] == true,
    notify: json['notify'] == true,
  );
}

/// Uygulamanın kendi bildirim tercihleri: genel sessiz, rahatsız etme saatleri,
/// açılır bildirim ve "Rahatsız Etmeyin" durumu.
bool allowsPopup(AppPreferences preferences, String? status, DateTime now) {
  if (status == 'busy' || preferences.globalMute || !preferences.popups) {
    return false;
  }
  if (!preferences.dndEnabled) return true;
  int minutes(String value) {
    final parts = value.split(':');
    return (int.tryParse(parts.first) ?? 0) * 60 +
        (int.tryParse(parts.last) ?? 0);
  }

  final start = minutes(preferences.dndStart);
  final end = minutes(preferences.dndEnd);
  final current = now.hour * 60 + now.minute;
  final quiet = start <= end
      ? current >= start && current < end
      : current >= start || current < end;
  return !quiet;
}

void showServerActivity(ServerActivity activity) {
  final preferences = appContainer.read(appPreferencesProvider);
  final status = appContainer.read(authControllerProvider).user?.status;
  if (!allowsPopup(preferences, status, DateTime.now())) return;
  if (preferences.vibration) unawaited(HapticFeedback.mediumImpact());
  final label = attachmentLabel(activity.messageType);
  appMessengerKey.currentState
    ?..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '${activity.authorName} (#${activity.channelName}, '
              '${activity.serverName})',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
            Text(
              activity.preview.isNotEmpty
                  ? activity.preview
                  : label.isEmpty
                  ? 'Yeni mesaj'
                  : label,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
            ),
          ],
        ),
        action: SnackBarAction(
          label: 'Aç',
          onPressed: () =>
              openServerLocation(activity.serverId, activity.channelId),
        ),
      ),
    );
}

Future<void> openServerLocation(int serverId, int channelId) async {
  final store = appContainer.read(serverStoreProvider);
  showServersTab();
  if (store.active?.id != serverId) await store.open(serverId);
  if (store.active?.id != serverId) return;
  if (store.active!.channel(channelId) == null) {
    toast('Kanal bulunamadı');
    return;
  }
  await pushPage(ServerChannelScreen(channelId: channelId));
}
