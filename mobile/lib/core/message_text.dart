import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../features/servers/server_sheets.dart';
import 'app_nav.dart';
import 'theme.dart';
import 'ui.dart';

const inviteBase = 'https://aethrowire.com/invite/';
final _inviteUrl = RegExp(
  r'aethrowire\.com/invite/([A-Za-z0-9]{6,16})/?$',
  caseSensitive: false,
);
final _inviteCode = RegExp(
  r'(?:aethrowire\.com/invite/|^)([A-Za-z0-9]{6,16})/?$',
);

/// Davet bağlantısından ya da çıplak koddan davet kodunu çıkarır.
String? inviteCodeFrom(String value) =>
    _inviteCode.firstMatch(value.trim())?.group(1);

/// Davet bağlantıları katılma penceresini açar, diğerleri onay sorup
/// tarayıcıda açılır.
Future<void> openLink(String url) async {
  final invite = _inviteUrl.firstMatch(url.trim())?.group(1);
  if (invite != null) {
    await showJoinServerSheet(prefill: '$inviteBase$invite');
    return;
  }
  final uri = Uri.tryParse(url.trim());
  if (uri == null || !(uri.isScheme('http') || uri.isScheme('https'))) {
    toast('Geçersiz bağlantı');
    return;
  }
  final ok = await showDialog<bool>(
    context: appContext,
    builder: (context) => AlertDialog(
      title: const Text('AethroWire’dan ayrılıyorsun'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text('Bu bağlantı tarayıcıda açılacak:'),
          const SizedBox(height: 10),
          Text(url, style: TextStyle(color: context.colors.primary)),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(false),
          child: const Text('Vazgeç'),
        ),
        FilledButton(
          onPressed: () => Navigator.of(context).pop(true),
          child: const Text('Bağlantıyı aç'),
        ),
      ],
    ),
  );
  if (ok == true) await openMedia(url);
}

/// Kendi sunucumuzdaki dosyaları (video, belge) sistem uygulamasında açar.
Future<void> openMedia(String url) async {
  try {
    final opened = await launchUrl(
      Uri.parse(url),
      mode: LaunchMode.externalApplication,
    );
    if (!opened) toast('Bağlantı açılamadı');
  } catch (_) {
    toast('Bağlantı açılamadı');
  }
}

/// Metindeki `@ad` yerine gösterilecek etiket.
class MentionTarget {
  const MentionTarget(this.label, {this.color, this.onTap});

  final String label;
  final Color? color;
  final VoidCallback? onTap;
}

/// Bağlantıları tıklanabilir yapan, `:ad:` kodlarını özel emojiye çeviren metin.
class MessageText extends StatefulWidget {
  const MessageText(
    this.text, {
    super.key,
    required this.style,
    this.emojis = const {},
    this.mentions = const {},
    this.linkColor,
    this.suffix,
  });

  final String text;
  final TextStyle style;

  /// emoji adı → görsel adresi
  final Map<String, String> emojis;

  /// kullanıcı adı, rol adı ya da "everyone" → etiket
  final Map<String, MentionTarget> mentions;
  final Color? linkColor;
  final InlineSpan? suffix;

  @override
  State<MessageText> createState() => _MessageTextState();
}

class _MessageTextState extends State<MessageText> {
  static const _base =
      r'''https?://[^\s<]+[^\s<.,:;"')\]!?]|:([a-z0-9_]{2,32}):''';
  static final _plain = RegExp(_base);

  /// Yalnızca özel emojilerden (ve normal emojilerden) oluşan mesaj büyük
  /// gösterilir.
  bool get _emojiOnly {
    var count = 0;
    final rest = widget.text.replaceAllMapped(RegExp(':([a-z0-9_]{2,32}):'), (
      match,
    ) {
      if (!widget.emojis.containsKey(match.group(1))) return match.group(0)!;
      count++;
      return '';
    });
    return count > 0 &&
        count <= 27 &&
        rest
            .replaceAll(
              RegExp(
                r'[\p{Extended_Pictographic}\p{Regional_Indicator}'
                r'\u{1F3FB}-\u{1F3FF}\u200d\ufe0f\u20e3\s]',
                unicode: true,
              ),
              '',
            )
            .isEmpty;
  }

  RegExp get _token {
    if (widget.mentions.isEmpty) return _plain;
    // Uzun ad önce: "@ali" "@aliveli"nin içinde eşleşmesin.
    final names = widget.mentions.keys.toList()
      ..sort((a, b) => b.length.compareTo(a.length));
    return RegExp(
      '$_base|@(${names.map(RegExp.escape).join('|')})(?![\\p{L}\\p{N}_])',
      unicode: true,
      caseSensitive: false,
    );
  }

  final List<TapGestureRecognizer> _recognizers = [];
  late List<InlineSpan> _spans;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _build();
  }

  @override
  void didUpdateWidget(MessageText oldWidget) {
    super.didUpdateWidget(oldWidget);
    _build();
  }

  @override
  void dispose() {
    _clear();
    super.dispose();
  }

  void _clear() {
    for (final recognizer in _recognizers) {
      recognizer.dispose();
    }
    _recognizers.clear();
  }

  void _build() {
    _clear();
    final spans = <InlineSpan>[];
    var cursor = 0;
    final emojiSize = _emojiOnly ? 52.0 : 30.0;
    final mentions = {
      for (final entry in widget.mentions.entries)
        entry.key.toLowerCase(): entry.value,
    };
    for (final match in _token.allMatches(widget.text)) {
      final name = match.groupCount > 1 ? match.group(2) : null;
      final mention = name == null ? null : mentions[name.toLowerCase()];
      if (name != null && mention == null) continue;
      final emojiName = match.group(1);
      final emojiUrl = emojiName == null ? null : widget.emojis[emojiName];
      if (emojiName != null && emojiUrl == null) continue;
      if (match.start > cursor) {
        spans.add(TextSpan(text: widget.text.substring(cursor, match.start)));
      }
      if (mention != null) {
        final base = mention.color ?? context.colors.primary;
        TapGestureRecognizer? recognizer;
        if (mention.onTap != null) {
          recognizer = TapGestureRecognizer()..onTap = mention.onTap;
          _recognizers.add(recognizer);
        }
        spans.add(
          TextSpan(
            text: '@${mention.label}',
            recognizer: recognizer,
            style: TextStyle(
              color: Color.lerp(context.colors.text, base, 0.75),
              backgroundColor: base.withValues(alpha: 0.2),
              fontWeight: FontWeight.w600,
            ),
          ),
        );
      } else if (emojiUrl != null) {
        spans.add(
          WidgetSpan(
            alignment: PlaceholderAlignment.middle,
            child: Image.network(
              mediaUrl(emojiUrl),
              width: emojiSize,
              height: emojiSize,
              semanticLabel: match.group(0),
              errorBuilder: (_, _, _) => Text(match.group(0)!),
            ),
          ),
        );
      } else {
        final url = match.group(0)!;
        final recognizer = TapGestureRecognizer()..onTap = () => openLink(url);
        _recognizers.add(recognizer);
        spans.add(
          TextSpan(
            text: url,
            recognizer: recognizer,
            style: TextStyle(
              color: widget.linkColor ?? context.colors.primary,
              decoration: TextDecoration.underline,
              decorationColor: widget.linkColor ?? context.colors.primary,
            ),
          ),
        );
      }
      cursor = match.end;
    }
    if (cursor < widget.text.length) {
      spans.add(TextSpan(text: widget.text.substring(cursor)));
    }
    if (widget.suffix != null) spans.add(widget.suffix!);
    _spans = spans;
  }

  @override
  Widget build(BuildContext context) =>
      Text.rich(TextSpan(style: widget.style, children: _spans));
}
