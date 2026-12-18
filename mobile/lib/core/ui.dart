import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'app_nav.dart';
import 'config.dart';
import 'theme.dart';

class TaxChatMark extends StatelessWidget {
  const TaxChatMark({super.key, this.size = 48, this.showText = true});

  final double size;
  final bool showText;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: size,
          height: size,
          decoration: BoxDecoration(
            color: colors.primary.withValues(alpha: 0.14),
            borderRadius: BorderRadius.circular(size * 0.28),
            border: Border.all(color: colors.primary.withValues(alpha: 0.4)),
          ),
          alignment: Alignment.center,
          child: Text(
            'TC',
            style: TextStyle(
              color: colors.primary,
              fontWeight: FontWeight.w900,
              fontSize: size * 0.38,
            ),
          ),
        ),
        if (showText) ...[
          const SizedBox(width: 12),
          Text(
            'AethroWire',
            style: TextStyle(
              color: colors.text,
              fontWeight: FontWeight.w900,
              fontSize: size * 0.44,
            ),
          ),
        ],
      ],
    );
  }
}

class TaxAvatar extends StatelessWidget {
  const TaxAvatar({
    super.key,
    required this.name,
    this.avatarUrl,
    this.status,
    this.radius = 22,
  });

  final String name;
  final String? avatarUrl;
  final String? status;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final provider = resolveImage(avatarUrl);
    return Stack(
      clipBehavior: Clip.none,
      children: [
        CircleAvatar(
          radius: radius,
          backgroundColor: colors.primary.withValues(alpha: 0.22),
          backgroundImage: provider,
          child: provider == null
              ? Text(
                  initials(name),
                  style: TextStyle(
                    color: colors.primary,
                    fontSize: radius * 0.72,
                    fontWeight: FontWeight.w900,
                  ),
                )
              : null,
        ),
        if (status != null)
          Positioned(
            right: 0,
            bottom: 0,
            child: Container(
              width: radius * 0.56,
              height: radius * 0.56,
              decoration: BoxDecoration(
                color: statusColor(colors, status!),
                borderRadius: BorderRadius.circular(99),
                border: Border.all(color: colors.sidebar, width: 2),
              ),
            ),
          ),
      ],
    );
  }
}

class TaxSection extends StatelessWidget {
  const TaxSection({
    super.key,
    required this.title,
    this.subtitle,
    this.trailing,
    required this.child,
  });

  final String title;
  final String? subtitle;
  final Widget? trailing;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        style: Theme.of(context).textTheme.titleMedium
                            ?.copyWith(fontWeight: FontWeight.w800),
                      ),
                      if (subtitle != null) ...[
                        const SizedBox(height: 4),
                        Text(
                          subtitle!,
                          style: TextStyle(
                            color: colors.textMuted,
                            fontSize: 13,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                if (trailing != null) trailing!,
              ],
            ),
            const SizedBox(height: 14),
            child,
          ],
        ),
      ),
    );
  }
}

class TaxEmptyState extends StatelessWidget {
  const TaxEmptyState({
    super.key,
    required this.icon,
    required this.title,
    required this.subtitle,
    this.action,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 74,
              height: 74,
              decoration: BoxDecoration(
                color: colors.surface,
                borderRadius: BorderRadius.circular(22),
                border: Border.all(color: colors.border),
              ),
              child: Icon(icon, color: colors.textFaint, size: 34),
            ),
            const SizedBox(height: 18),
            Text(
              title,
              textAlign: TextAlign.center,
              style: Theme.of(
                context,
              ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            Text(
              subtitle,
              textAlign: TextAlign.center,
              style: TextStyle(color: colors.textMuted),
            ),
            if (action != null) ...[const SizedBox(height: 18), action!],
          ],
        ),
      ),
    );
  }
}

class TaxActionTile extends StatelessWidget {
  const TaxActionTile({
    super.key,
    required this.icon,
    required this.title,
    this.subtitle,
    this.trailing,
    this.onTap,
    this.destructive = false,
  });

  final IconData icon;
  final String title;
  final String? subtitle;
  final Widget? trailing;
  final VoidCallback? onTap;
  final bool destructive;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final color = destructive ? colors.error : colors.primary;
    return ListTile(
      contentPadding: EdgeInsets.zero,
      leading: Container(
        width: 40,
        height: 40,
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.13),
          borderRadius: BorderRadius.circular(12),
        ),
        child: Icon(icon, color: color, size: 20),
      ),
      title: Text(
        title,
        style: TextStyle(
          color: destructive ? colors.error : colors.text,
          fontWeight: FontWeight.w700,
        ),
      ),
      subtitle: subtitle == null
          ? null
          : Text(subtitle!, style: TextStyle(color: colors.textMuted)),
      trailing:
          trailing ?? (onTap == null ? null : const Icon(Icons.chevron_right)),
      onTap: onTap,
    );
  }
}

class TaxBadge extends StatelessWidget {
  const TaxBadge({super.key, required this.label, this.color, this.icon});

  final String label;
  final Color? color;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final base = color ?? colors.primary;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
      decoration: BoxDecoration(
        color: base.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: base.withValues(alpha: 0.35)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, color: base, size: 13),
            const SizedBox(width: 5),
          ],
          Text(
            label,
            style: TextStyle(
              color: colors.text,
              fontSize: 12,
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      ),
    );
  }
}

class TaxSearchField extends StatelessWidget {
  const TaxSearchField({
    super.key,
    required this.controller,
    required this.hint,
    this.onChanged,
    this.onSubmitted,
  });

  final TextEditingController controller;
  final String hint;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;

  @override
  Widget build(BuildContext context) {
    return TextField(
      controller: controller,
      textInputAction: TextInputAction.search,
      onChanged: onChanged,
      onSubmitted: onSubmitted,
      decoration: InputDecoration(
        prefixIcon: const Icon(Icons.search),
        hintText: hint,
      ),
    );
  }
}

final _serverImageFilePattern = RegExp(
  r'\.(png|jpe?g|webp|gif|svg)$',
  caseSensitive: false,
);
final _serverAssetPathPattern = RegExp(
  r'(?:^|/)(?:api/+)?(avatars|media|uploads|files|banners|badges|stickers|emojis)/+([^?#\s]+)',
  caseSensitive: false,
);

String _normalizeServerAssetPath(String value, {String fallbackDir = ''}) {
  final slashed = value.trim().replaceAll('\\', '/');
  final matches = _serverAssetPathPattern.allMatches(slashed).toList();
  var normalized = matches.isEmpty
      ? slashed
      : '${matches.last.group(1)}/${matches.last.group(2)}';

  normalized = normalized
      .replaceFirst(
        RegExp(r'^https?:/+\.?aethrowire\.com/?', caseSensitive: false),
        '',
      )
      .replaceFirst(
        RegExp(r'^https?:/+api\.aethrowire\.com/?', caseSensitive: false),
        '',
      )
      .replaceFirst(RegExp(r'^\.?aethrowire\.com/?', caseSensitive: false), '')
      .replaceFirst(
        RegExp(r'^api\.aethrowire\.com/?', caseSensitive: false),
        '',
      )
      .replaceFirst(RegExp(r'^/+'), '');
  normalized = normalized.replaceFirst(
    RegExp(r'^api/+', caseSensitive: false),
    '',
  );

  final cleanFallbackDir = fallbackDir.replaceAll(RegExp(r'^/+|/+$'), '');
  if (cleanFallbackDir.isNotEmpty &&
      !normalized.contains('/') &&
      _serverImageFilePattern.hasMatch(normalized)) {
    normalized = '$cleanFallbackDir/$normalized';
  }

  return normalized.isEmpty ? '' : '/$normalized';
}

bool _shouldRewriteAssetHost(String? hostname) {
  final host = (hostname ?? '').toLowerCase();
  return host.isEmpty ||
      host.startsWith('.') ||
      host == 'aethrowire.com' ||
      host == 'api.aethrowire.com' ||
      host.endsWith('.aethrowire.com');
}

String _resolveServerImageUrl(String value, {String fallbackDir = ''}) {
  final trimmed = value.trim();
  if (trimmed.isEmpty) return '';

  if (trimmed.startsWith('//')) {
    final protocolRelativePath = trimmed.replaceFirst(RegExp(r'^/+'), '');
    if (!protocolRelativePath.contains('/') ||
        protocolRelativePath.toLowerCase().startsWith('api/') ||
        protocolRelativePath.toLowerCase().startsWith('avatars/')) {
      final assetPath = _normalizeServerAssetPath(
        protocolRelativePath,
        fallbackDir: fallbackDir,
      );
      return assetPath.isEmpty ? '' : '${AppConfig.mediaBaseUrl}$assetPath';
    }

    final parsed = Uri.tryParse('https:$trimmed');
    if (parsed != null && _shouldRewriteAssetHost(parsed.host)) {
      final assetPath = _normalizeServerAssetPath(
        parsed.path,
        fallbackDir: fallbackDir,
      );
      final query = parsed.query.isEmpty ? '' : '?${parsed.query}';
      return assetPath.isEmpty
          ? AppConfig.mediaBaseUrl
          : '${AppConfig.mediaBaseUrl}$assetPath$query';
    }
    return 'https:$trimmed';
  }

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    final parsed = Uri.tryParse(trimmed);
    if (parsed != null && _shouldRewriteAssetHost(parsed.host)) {
      final assetPath = _normalizeServerAssetPath(
        parsed.path,
        fallbackDir: fallbackDir,
      );
      final query = parsed.query.isEmpty ? '' : '?${parsed.query}';
      return assetPath.isEmpty
          ? AppConfig.mediaBaseUrl
          : '${AppConfig.mediaBaseUrl}$assetPath$query';
    }

    if (parsed == null) {
      final fallbackPath = trimmed.replaceFirst(
        RegExp(r'^https?://\.?[^/]*/?', caseSensitive: false),
        '',
      );
      final assetPath = _normalizeServerAssetPath(
        fallbackPath,
        fallbackDir: fallbackDir,
      );
      return assetPath.isEmpty ? '' : '${AppConfig.mediaBaseUrl}$assetPath';
    }

    return trimmed;
  }

  final assetPath = _normalizeServerAssetPath(
    trimmed,
    fallbackDir: fallbackDir,
  );
  return assetPath.isEmpty ? '' : '${AppConfig.mediaBaseUrl}$assetPath';
}

ImageProvider? resolveImage(String? url) {
  if (url == null || url.trim().isEmpty) return null;
  // Bot resmi uygulamayla gelir; sunucudan indirilmez.
  if (url.trim() == '/assets/images/bot-taxperia.png') {
    return const AssetImage('assets/images/bot-taxperia.png');
  }
  final resolved = _resolveServerImageUrl(url, fallbackDir: 'avatars');
  return resolved.isEmpty ? null : NetworkImage(resolved);
}

String initials(String value) {
  final trimmed = value.trim();
  if (trimmed.isEmpty) return '?';
  final parts = trimmed.split(RegExp(r'\s+'));
  if (parts.length == 1) {
    return parts.first.characters.first.toUpperCase();
  }
  return '${parts.first.characters.first}${parts.last.characters.first}'
      .toUpperCase();
}

Color statusColor(TaxChatPalette colors, String status) {
  switch (status) {
    case 'online':
      return const Color(0xFF23A55A);
    case 'away':
      return const Color(0xFFF0B232);
    case 'busy':
      return const Color(0xFFF23F43);
    default:
      return const Color(0xFF80848E);
  }
}

/// Başka bir kullanıcının durumu. Görünmez olanlar çevrimdışı görünür.
String formatStatus(String? status) {
  switch (status) {
    case 'online':
      return 'Çevrimiçi';
    case 'away':
      return 'Boşta';
    case 'busy':
      return 'Rahatsız etmeyin';
    default:
      return 'Çevrimdışı';
  }
}

/// Kullanıcının kendi seçtiği durum.
String formatOwnStatus(String? status) {
  switch (status) {
    case 'away':
      return 'Uzakta';
    case 'busy':
      return 'Rahatsız Etmeyin';
    case 'offline':
    case 'invisible':
      return 'Görünmez';
    default:
      return 'Çevrimiçi';
  }
}

/// Sunucudaki bir dosya yolunu (/media/…, /files/…) tam adrese çevirir.
String mediaUrl(String? value) {
  final raw = value?.trim() ?? '';
  if (raw.isEmpty || raw.startsWith('http://') || raw.startsWith('https://')) {
    return raw;
  }
  return '${AppConfig.mediaBaseUrl}${raw.startsWith('/') ? raw : '/$raw'}';
}

/// "#RRGGBB" → Color; geçersizse null.
Color? parseHexColor(String? value) {
  final match = RegExp(r'^#([0-9a-fA-F]{6})$').firstMatch(value?.trim() ?? '');
  return match == null
      ? null
      : Color(int.parse('FF${match.group(1)}', radix: 16));
}

String hexOf(Color color) =>
    '#${(color.toARGB32() & 0xFFFFFF).toRadixString(16).padLeft(6, '0')}';

Future<void> copyText(Object value, String label) async {
  await Clipboard.setData(ClipboardData(text: '$value'));
  toast('$label kopyalandı');
}

/// Masaüstündeki appConfirm karşılığı.
Future<bool> confirmAction(
  BuildContext context, {
  required String title,
  required String message,
  required String confirmLabel,
}) async {
  final result = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: Text(title),
      content: Text(message),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(false),
          child: const Text('Vazgeç'),
        ),
        FilledButton(
          style: FilledButton.styleFrom(
            backgroundColor: Color.lerp(Colors.black, context.colors.error, .8),
          ),
          onPressed: () => Navigator.of(context).pop(true),
          child: Text(confirmLabel),
        ),
      ],
    ),
  );
  return result ?? false;
}

/// Alt sayfa menüsünde tek satır; dokununca önce menüyü kapatır.
class MenuRow extends StatelessWidget {
  const MenuRow({
    super.key,
    required this.icon,
    required this.label,
    required this.onTap,
    this.danger = false,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final bool danger;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final color = danger ? const Color(0xFFF23F43) : colors.text;
    return ListTile(
      dense: true,
      leading: Icon(icon, size: 20, color: danger ? color : colors.textMuted),
      title: Text(
        label,
        style: TextStyle(
          color: color,
          fontSize: 15,
          fontWeight: FontWeight.w600,
        ),
      ),
      onTap: () {
        Navigator.of(context).pop();
        onTap();
      },
    );
  }
}

Future<void> showMenuSheet(BuildContext context, List<Widget> items) {
  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (context) => SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.only(bottom: 10),
        child: Column(mainAxisSize: MainAxisSize.min, children: items),
      ),
    ),
  );
}

/// Klavyenin üstünde kalan form sayfası.
Future<T?> showFormSheet<T>(BuildContext context, WidgetBuilder builder) {
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    useSafeArea: true,
    builder: (context) => Padding(
      padding: EdgeInsets.fromLTRB(
        18,
        0,
        18,
        MediaQuery.viewInsetsOf(context).bottom + 20,
      ),
      child: SingleChildScrollView(child: builder(context)),
    ),
  );
}

class SheetTitle extends StatelessWidget {
  const SheetTitle(this.title, {super.key, this.subtitle});

  final String title;
  final String? subtitle;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 14),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          title,
          style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800),
        ),
        if (subtitle != null)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(
              subtitle!,
              style: TextStyle(color: context.colors.textMuted, fontSize: 13),
            ),
          ),
      ],
    ),
  );
}

class FormError extends StatelessWidget {
  const FormError(this.message, {super.key});

  final String? message;

  @override
  Widget build(BuildContext context) => message == null
      ? const SizedBox.shrink()
      : Padding(
          padding: const EdgeInsets.only(top: 10),
          child: Text(message!, style: TextStyle(color: context.colors.error)),
        );
}

/// Küçük, büyük harfli bölüm başlığı (masaüstündeki kicker stili).
class Kicker extends StatelessWidget {
  const Kicker(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) => Text(
    text,
    style: TextStyle(
      color: context.colors.textMuted,
      fontSize: 11.5,
      fontWeight: FontWeight.w800,
      letterSpacing: 0.6,
    ),
  );
}
