import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Kapanan bir sayfa/menüden sonra da gezinebilmek için ortak anahtarlar.
final appNavigatorKey = GlobalKey<NavigatorState>();
final appMessengerKey = GlobalKey<ScaffoldMessengerState>();

BuildContext get appContext => appNavigatorKey.currentContext!;

ProviderContainer get appContainer =>
    ProviderScope.containerOf(appContext, listen: false);

Future<T?> pushPage<T>(Widget page) => appNavigatorKey.currentState!.push<T>(
  MaterialPageRoute(builder: (_) => page),
);

void toast(String message) {
  appMessengerKey.currentState
    ?..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(message)));
}
