import 'package:flutter/material.dart';

import '../../core/ui.dart';
import '../users/user_repository.dart';

/// Profil rozeti simgesi: yüklenmiş görsel, uygulamayla gelen beta rozeti
/// ya da kalkan (masaüstündeki BUILTIN_BADGE_ICONS / DEFAULT_BADGE_ICON).
class BadgeIcon extends StatelessWidget {
  const BadgeIcon(this.badge, {super.key, this.size = 24});

  final ProfileBadge badge;
  final double size;

  @override
  Widget build(BuildContext context) {
    final icon = badge.iconUrl ?? '';
    final shield = CustomPaint(
      size: Size.square(size),
      painter: _ShieldPainter(
        parseHexColor(badge.color) ?? const Color(0xFF5865F2),
      ),
    );
    return Tooltip(
      message: badge.tooltip,
      triggerMode: TooltipTriggerMode.tap,
      child: Semantics(
        label: badge.name,
        child: SizedBox.square(
          dimension: size,
          child: icon == 'builtin:beta'
              ? Image.asset(
                  'assets/images/badge-beta.png',
                  fit: BoxFit.contain,
                  filterQuality: FilterQuality.medium,
                )
              : icon.isEmpty || icon.startsWith('builtin:')
              ? shield
              : Image.network(
                  mediaUrl(icon),
                  fit: BoxFit.contain,
                  errorBuilder: (_, _, _) => shield,
                ),
        ),
      ),
    );
  }
}

/// Resmî botun adının yanındaki mavi onay rozeti.
class BotBadge extends StatelessWidget {
  const BotBadge({super.key, this.size = 16});

  final double size;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(left: 5),
    child: Tooltip(
      message: 'Onaylanmış bot',
      triggerMode: TooltipTriggerMode.tap,
      child: Image.asset(
        'assets/images/badge-verified-bot.png',
        width: size,
        height: size,
        filterQuality: FilterQuality.medium,
        semanticLabel: 'Onaylanmış bot',
      ),
    ),
  );
}

class _ShieldPainter extends CustomPainter {
  const _ShieldPainter(this.color);

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 24, size.height / 24);
    canvas.drawPath(
      Path()
        ..moveTo(12, 2)
        ..lineTo(4, 5)
        ..lineTo(4, 11)
        ..cubicTo(4, 16, 7.4, 20.4, 12, 22)
        ..cubicTo(16.6, 20.4, 20, 16, 20, 11)
        ..lineTo(20, 5)
        ..close(),
      Paint()..color = color,
    );
    final stroke = Paint()
      ..color = Colors.white
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    final mark = Path()
      ..moveTo(8.5, 12)
      ..lineTo(11, 14.5)
      ..lineTo(15.5, 9.5);
    canvas.drawPath(mark, stroke);
  }

  @override
  bool shouldRepaint(_ShieldPainter oldDelegate) => oldDelegate.color != color;
}
