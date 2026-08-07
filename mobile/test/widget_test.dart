import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:taxchat_mobile/core/theme.dart';
import 'package:taxchat_mobile/core/ui.dart';

void main() {
  testWidgets('renders AethroWire mark', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.themed(AppTheme.darkPalette),
        home: const Scaffold(body: Center(child: TaxChatMark())),
      ),
    );

    expect(find.text('AethroWire'), findsOneWidget);
    expect(find.text('TC'), findsOneWidget);
  });
}
