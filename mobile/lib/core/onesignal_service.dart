import 'package:onesignal_flutter/onesignal_flutter.dart';

import 'config.dart';

class OneSignalService {
  static Future<void> initialize() async {
    try {
      if (AppConfig.oneSignalAppId.isEmpty) {
        return;
      }

      OneSignal.initialize(AppConfig.oneSignalAppId);
      await OneSignal.Notifications.requestPermission(true);
    } catch (e) {
      // Silently ignore OneSignal initialization errors
      // This prevents app crashes if OneSignal is not configured
      print('OneSignal initialization failed: $e');
    }
  }
}
