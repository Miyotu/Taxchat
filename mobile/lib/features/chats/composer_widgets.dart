import 'dart:async';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:file_selector/file_selector.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:just_audio/just_audio.dart';
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';

import '../../core/app_nav.dart';
import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';

// Doğrudan mesajlar ve sunucu kanalları aynı yazma alanını kullanır.

const maxPendingAttachments = 10;
const maxAttachmentBytes = 50 * 1024 * 1024;

final _imageName = RegExp(r'\.(png|jpe?g|webp|gif)$', caseSensitive: false);

String formatFileSize(int bytes) {
  if (bytes < 1024) return '$bytes B';
  if (bytes < 1024 * 1024) return '${(bytes / 1024).toStringAsFixed(1)} KB';
  return '${(bytes / 1024 / 1024).toStringAsFixed(1)} MB';
}

class PendingAttachment {
  const PendingAttachment(this.path, this.name);

  final String path;
  final String name;

  bool get isImage => _imageName.hasMatch(name);
}

/// Seçilen ya da yapıştırılan dosyalar gönder tuşuna basılana dek burada
/// bekler (en fazla 10).
class PendingAttachments extends ChangeNotifier {
  final List<PendingAttachment> _items = [];

  List<PendingAttachment> get items => List.unmodifiable(_items);
  bool get isEmpty => _items.isEmpty;

  Future<void> addFiles(Iterable<XFile> files) async {
    final accepted = <PendingAttachment>[];
    for (final file in files) {
      if (await file.length() > maxAttachmentBytes) {
        toast('${file.name} 50 MB sınırını aşıyor');
      } else {
        accepted.add(PendingAttachment(file.path, file.name));
      }
    }
    add(accepted);
  }

  /// Sığmayanları atlar; kaç dosyanın eklendiğini döndürür.
  int add(List<PendingAttachment> files) {
    final room = maxPendingAttachments - _items.length;
    final accepted = files.take(room).toList();
    if (accepted.length < files.length) {
      toast('En fazla $maxPendingAttachments dosya eklenebilir');
    }
    _items.addAll(accepted);
    notifyListeners();
    return accepted.length;
  }

  void remove(PendingAttachment item) {
    _items.remove(item);
    notifyListeners();
  }

  /// Dosyaları gönderene teslim eder ve tepsiyi boşaltır.
  List<PendingAttachment> take() {
    final files = [..._items];
    _items.clear();
    notifyListeners();
    return files;
  }

  Future<void> pickFiles() async => _pick(() => openFiles());

  Future<void> pickImages() async =>
      _pick(() => ImagePicker().pickMultiImage(imageQuality: 92));

  Future<void> takePhoto() async => _pick(() async {
    final photo = await ImagePicker().pickImage(
      source: ImageSource.camera,
      imageQuality: 92,
    );
    return [?photo];
  });

  Future<void> _pick(Future<List<XFile>> Function() picker) async {
    try {
      await addFiles(await picker());
    } on PlatformException catch (_) {
      toast('Dosya seçilemedi. Uygulama izinlerini kontrol et.');
    }
  }

  /// Klavyeden ya da panodan yapıştırılan görsel.
  Future<void> addPasted(KeyboardInsertedContent content) async {
    final bytes = content.data;
    if (bytes == null || bytes.isEmpty) return;
    final extension = content.mimeType.split('/').last;
    final name =
        'image-${DateTime.now().millisecondsSinceEpoch}.'
        '${extension == 'jpeg' ? 'jpg' : extension}';
    final directory = await getTemporaryDirectory();
    final file = File('${directory.path}/$name');
    await file.writeAsBytes(bytes);
    await addFiles([XFile(file.path, name: name)]);
  }
}

class AttachmentTray extends StatelessWidget {
  const AttachmentTray({super.key, required this.attachments});

  final PendingAttachments attachments;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: attachments,
    builder: (context, _) {
      if (attachments.isEmpty) return const SizedBox.shrink();
      return SizedBox(
        height: 124,
        child: ListView.separated(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.fromLTRB(2, 0, 2, 8),
          itemCount: attachments.items.length,
          separatorBuilder: (_, _) => const SizedBox(width: 8),
          itemBuilder: (context, index) {
            final item = attachments.items[index];
            return _AttachmentCard(
              item: item,
              onRemove: () => attachments.remove(item),
            );
          },
        ),
      );
    },
  );
}

class _AttachmentCard extends StatelessWidget {
  const _AttachmentCard({required this.item, required this.onRemove});

  final PendingAttachment item;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final placeholder = Icon(
      Icons.insert_drive_file_outlined,
      color: colors.textMuted,
      size: 32,
    );
    return Container(
      width: 112,
      decoration: BoxDecoration(
        color: colors.card,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: colors.hairline),
      ),
      child: Stack(
        children: [
          Column(
            children: [
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(6, 6, 6, 2),
                  child: item.isImage
                      ? GestureDetector(
                          onTap: () =>
                              openImageViewer(FileImage(File(item.path))),
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(6),
                            child: Image.file(
                              File(item.path),
                              width: double.infinity,
                              fit: BoxFit.cover,
                              cacheWidth: 300,
                              errorBuilder: (_, _, _) => placeholder,
                            ),
                          ),
                        )
                      : placeholder,
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(8, 0, 8, 6),
                child: Text(
                  item.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: colors.textMuted, fontSize: 11),
                ),
              ),
            ],
          ),
          Positioned(
            top: 0,
            right: 0,
            child: IconButton(
              tooltip: 'Eki kaldır',
              visualDensity: VisualDensity.compact,
              style: IconButton.styleFrom(
                backgroundColor: Colors.black.withValues(alpha: 0.65),
              ),
              onPressed: onRemove,
              icon: Icon(Icons.delete, size: 16, color: colors.error),
            ),
          ),
        ],
      ),
    );
  }
}

Future<void> openImageViewer(ImageProvider image) =>
    pushPage(_ImageViewer(image: image));

class _ImageViewer extends StatelessWidget {
  const _ImageViewer({required this.image});

  final ImageProvider image;

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Colors.black,
    appBar: AppBar(
      backgroundColor: Colors.black,
      foregroundColor: Colors.white,
    ),
    body: InteractiveViewer(
      maxScale: 5,
      child: Center(
        child: Image(
          image: image,
          errorBuilder: (_, _, _) => const Icon(
            Icons.broken_image_outlined,
            color: Colors.white54,
            size: 48,
          ),
        ),
      ),
    ),
  );
}

/// Mesaj içindeki görsel; dokununca tam ekran açılır.
class MessageImage extends StatelessWidget {
  const MessageImage({super.key, required this.url, this.sticker = false});

  final String url;
  final bool sticker;

  @override
  Widget build(BuildContext context) {
    final size = sticker ? 150.0 : 260.0;
    final image = Image.network(
      url,
      fit: BoxFit.contain,
      errorBuilder: (context, _, _) => Container(
        width: 120,
        height: 90,
        color: context.colors.surfaceAlt,
        child: Icon(
          Icons.broken_image_outlined,
          color: context.colors.textFaint,
        ),
      ),
    );
    return ConstrainedBox(
      constraints: BoxConstraints(maxWidth: size, maxHeight: size),
      child: sticker
          ? image
          : GestureDetector(
              onTap: () => openImageViewer(NetworkImage(url)),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(12),
                child: image,
              ),
            ),
    );
  }
}

/// Ek tepsisi, yanıt çubuğu (varsa) ve metin alanı.
class ChatComposer extends StatelessWidget {
  const ChatComposer({
    super.key,
    required this.controller,
    required this.attachments,
    required this.onSend,
    required this.onOpenTools,
    required this.sending,
    this.enabled = true,
    this.hint = 'Mesaj yaz...',
    this.header,
    this.onEmoji,
    this.focusNode,
  });

  final TextEditingController controller;
  final PendingAttachments attachments;
  final VoidCallback onSend;
  final VoidCallback onOpenTools;
  final bool sending;

  /// Yazma yetkisi yokken ya da zaman aşımında kapalıdır.
  final bool enabled;
  final String hint;
  final Widget? header;
  final VoidCallback? onEmoji;
  final FocusNode? focusNode;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return SafeArea(
      top: false,
      child: Container(
        padding: const EdgeInsets.fromLTRB(10, 8, 10, 10),
        decoration: BoxDecoration(
          color: colors.sidebar,
          border: Border(top: BorderSide(color: colors.border)),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ?header,
            AttachmentTray(attachments: attachments),
            Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                IconButton(
                  tooltip: 'Ekle',
                  icon: const Icon(Icons.add_circle_outline),
                  color: colors.textMuted,
                  onPressed: enabled ? onOpenTools : null,
                ),
                Expanded(
                  child: TextField(
                    controller: controller,
                    focusNode: focusNode,
                    enabled: enabled,
                    minLines: 1,
                    maxLines: 5,
                    textInputAction: TextInputAction.newline,
                    contentInsertionConfiguration:
                        ContentInsertionConfiguration(
                          allowedMimeTypes: const [
                            'image/png',
                            'image/jpeg',
                            'image/gif',
                            'image/webp',
                          ],
                          onContentInserted: attachments.addPasted,
                        ),
                    decoration: InputDecoration(
                      hintText: hint,
                      hintMaxLines: 1,
                      isDense: true,
                      suffixIcon: onEmoji == null
                          ? null
                          : IconButton(
                              tooltip: 'Emoji',
                              icon: const Icon(Icons.emoji_emotions_outlined),
                              color: colors.textMuted,
                              onPressed: onEmoji,
                            ),
                    ),
                  ),
                ),
                const SizedBox(width: 6),
                SizedBox(
                  width: 46,
                  height: 46,
                  child: IconButton.filled(
                    tooltip: 'Gönder',
                    style: IconButton.styleFrom(
                      backgroundColor: colors.accentSolid,
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                      ),
                    ),
                    icon: sending
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.send),
                    onPressed: sending || !enabled ? null : onSend,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

/// İmlecin olduğu yere metin ekler.
void insertText(TextEditingController controller, String value) {
  final selection = controller.selection;
  final text = controller.text;
  final start = selection.isValid ? selection.start : text.length;
  final end = selection.isValid ? selection.end : text.length;
  controller.value = TextEditingValue(
    text: text.replaceRange(start, end, value),
    selection: TextSelection.collapsed(offset: start + value.length),
  );
}

class ModalHeading extends StatelessWidget {
  const ModalHeading({super.key, required this.title});

  final String title;

  @override
  Widget build(BuildContext context) => Row(
    children: [
      Expanded(
        child: Text(
          title,
          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900),
        ),
      ),
      IconButton(
        tooltip: 'Kapat',
        onPressed: () => Navigator.of(context).pop(),
        icon: const Icon(Icons.close),
      ),
    ],
  );
}

class ToolAction {
  const ToolAction(this.icon, this.label, this.onTap);

  final IconData icon;
  final String label;
  final VoidCallback onTap;
}

/// "Mesaja ekle" penceresi. Seçim yapılınca önce pencere kapanır.
Future<void> showComposerTools(
  BuildContext context,
  List<ToolAction> actions,
) => showDialog<void>(
  context: context,
  builder: (context) {
    final colors = context.colors;
    return Dialog(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 420),
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const ModalHeading(title: 'Mesaja ekle'),
              const SizedBox(height: 14),
              GridView.count(
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                crossAxisCount: 3,
                mainAxisSpacing: 10,
                crossAxisSpacing: 10,
                childAspectRatio: 1.12,
                children: [
                  for (final action in actions)
                    InkWell(
                      onTap: () {
                        Navigator.of(context).pop();
                        action.onTap();
                      },
                      borderRadius: BorderRadius.circular(14),
                      child: Container(
                        decoration: BoxDecoration(
                          color: colors.surface,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: colors.border),
                        ),
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Icon(action.icon, color: colors.primary),
                            const SizedBox(height: 8),
                            Text(
                              action.label,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                                fontSize: 13,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  },
);

/// GIF (`gif`) ya da çıkartma (`sticker`) seçer: `{name, preview, url}`.
Future<Map<String, String>?> pickExpression(
  BuildContext context,
  String type,
) => showDialog<Map<String, String>>(
  context: context,
  builder: (_) => Dialog(child: _ExpressionPicker(type: type)),
);

class _ExpressionPicker extends ConsumerStatefulWidget {
  const _ExpressionPicker({required this.type});

  final String type;

  @override
  ConsumerState<_ExpressionPicker> createState() => _ExpressionPickerState();
}

class _ExpressionPickerState extends ConsumerState<_ExpressionPicker> {
  final _search = TextEditingController();
  List<Map<String, String>> _items = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<List<Map<String, String>>> _gifs(String query) async {
    final response = await Dio().get(
      'https://api.giphy.com/v1/gifs/${query.isEmpty ? 'trending' : 'search'}',
      queryParameters: {
        'api_key': 'GlVGYHkr3WSBnllca54iNt0yFbjz7L65',
        'limit': 30,
        'rating': 'pg-13',
        if (query.isNotEmpty) 'q': query,
      },
    );
    return [
      for (final raw
          in (response.data['data'] as List? ?? const []).whereType<Map>())
        if (raw['images'] case final Map images)
          {
            'name': raw['title']?.toString() ?? 'GIF',
            'preview':
                ((images['fixed_width_small'] ?? images['fixed_width'])
                        as Map?)?['url']
                    ?.toString() ??
                '',
            'url': (images['original'] as Map?)?['url']?.toString() ?? '',
          },
    ];
  }

  Future<List<Map<String, String>>> _stickers() async {
    final assets = await ref
        .read(chatRepositoryProvider)
        .fetchInteractionAssets();
    return [
      for (final raw
          in (assets['stickers'] as List? ?? const []).whereType<Map>())
        {
          'name': raw['name']?.toString() ?? 'Sticker',
          'preview': raw['imageUrl']?.toString() ?? '',
          'url': raw['imageUrl']?.toString() ?? '',
        },
    ];
  }

  Future<void> _load([String query = '']) async {
    setState(() => _loading = true);
    var items = <Map<String, String>>[];
    try {
      items = widget.type == 'gif'
          ? await _gifs(query.trim())
          : await _stickers();
    } catch (_) {
      // Boş liste "İçerik bulunamadı" olarak görünür.
    }
    if (!mounted) return;
    setState(() {
      _items = items.where((item) => item['url']!.isNotEmpty).toList();
      _loading = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return SizedBox(
      width: 420,
      height: 520,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          children: [
            ModalHeading(
              title: widget.type == 'gif' ? 'GIF seç' : 'Çıkartma seç',
            ),
            if (widget.type == 'gif') ...[
              const SizedBox(height: 8),
              TaxSearchField(
                controller: _search,
                hint: 'GIF ara...',
                onSubmitted: _load,
              ),
            ],
            const SizedBox(height: 10),
            Expanded(
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : _items.isEmpty
                  ? const Center(child: Text('İçerik bulunamadı'))
                  : GridView.builder(
                      gridDelegate:
                          const SliverGridDelegateWithFixedCrossAxisCount(
                            crossAxisCount: 3,
                            mainAxisSpacing: 8,
                            crossAxisSpacing: 8,
                          ),
                      itemCount: _items.length,
                      itemBuilder: (_, index) => InkWell(
                        onTap: () => Navigator.of(context).pop(_items[index]),
                        borderRadius: BorderRadius.circular(12),
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(12),
                          child: ColoredBox(
                            color: colors.surfaceAlt,
                            child: Image.network(
                              mediaUrl(_items[index]['preview']),
                              fit: BoxFit.cover,
                              errorBuilder: (_, _, _) => Icon(
                                Icons.broken_image_outlined,
                                color: colors.textFaint,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Ses kaydı alır ve dosya yolunu döndürür; vazgeçilirse null.
Future<PendingAttachment?> recordVoiceNote(BuildContext context) =>
    showDialog<PendingAttachment>(
      context: context,
      barrierDismissible: false,
      builder: (_) => const Dialog(child: _VoiceRecorder()),
    );

class _VoiceRecorder extends StatefulWidget {
  const _VoiceRecorder();

  @override
  State<_VoiceRecorder> createState() => _VoiceRecorderState();
}

class _VoiceRecorderState extends State<_VoiceRecorder> {
  final _recorder = AudioRecorder();
  final _elapsed = Stopwatch();
  Timer? _ticker;
  String _name = '';
  String? _error;

  @override
  void initState() {
    super.initState();
    _start();
  }

  Future<void> _start() async {
    try {
      if (!await _recorder.hasPermission()) {
        if (mounted) setState(() => _error = 'Mikrofon izni verilmedi.');
        return;
      }
      final directory = await getTemporaryDirectory();
      // `voice-note-` ön eki masaüstünde "Sesli mesaj" olarak gösterilir.
      // WAV: sunucunun kabul ettiği ve her cihazda çalan ortak tür.
      _name = 'voice-note-${DateTime.now().millisecondsSinceEpoch}.wav';
      await _recorder.start(
        const RecordConfig(
          encoder: AudioEncoder.wav,
          sampleRate: 16000,
          numChannels: 1,
        ),
        path: '${directory.path}/$_name',
      );
      if (!mounted) return;
      _elapsed.start();
      _ticker = Timer.periodic(
        const Duration(milliseconds: 500),
        (_) => setState(() {}),
      );
      setState(() {});
    } catch (_) {
      if (mounted) setState(() => _error = 'Ses kaydı başlatılamadı.');
    }
  }

  Future<void> _finish() async {
    final path = await _recorder.stop();
    if (!mounted) return;
    Navigator.of(
      context,
    ).pop(path == null ? null : PendingAttachment(path, _name));
  }

  Future<void> _cancel() async {
    if (_elapsed.isRunning) await _recorder.cancel();
    if (mounted) Navigator.of(context).pop();
  }

  @override
  void dispose() {
    _ticker?.cancel();
    _recorder.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Padding(
      padding: const EdgeInsets.all(20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(
            _elapsed.isRunning ? Icons.graphic_eq : Icons.mic_none,
            size: 54,
            color: _elapsed.isRunning ? colors.error : colors.primary,
          ),
          const SizedBox(height: 12),
          Text(
            _error ?? _clock(_elapsed.elapsed),
            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 18),
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  onPressed: _cancel,
                  child: const Text('Vazgeç'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: FilledButton.icon(
                  onPressed: _elapsed.isRunning ? _finish : null,
                  icon: const Icon(Icons.send, size: 18),
                  label: const Text('Gönder'),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

String _clock(Duration value) =>
    '${'${value.inMinutes}'.padLeft(2, '0')}:'
    '${'${value.inSeconds % 60}'.padLeft(2, '0')}';

class AudioMessagePlayer extends StatefulWidget {
  const AudioMessagePlayer({
    super.key,
    required this.url,
    this.title = 'Sesli mesaj',
    this.background,
    this.foreground,
  });

  final String url;
  final String title;
  final Color? background;
  final Color? foreground;

  @override
  State<AudioMessagePlayer> createState() => _AudioMessagePlayerState();
}

class _AudioMessagePlayerState extends State<AudioMessagePlayer> {
  final _player = AudioPlayer();
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      await _player.setUrl(widget.url);
    } catch (_) {
      if (mounted) setState(() => _failed = true);
    }
  }

  @override
  void dispose() {
    _player.dispose();
    super.dispose();
  }

  Future<void> _toggle() async {
    if (_player.playing &&
        _player.processingState != ProcessingState.completed) {
      await _player.pause();
      return;
    }
    if (_player.processingState == ProcessingState.completed) {
      await _player.seek(Duration.zero);
    }
    await _player.play();
  }

  void _cycleSpeed() {
    const speeds = [1.0, 1.5, 2.0];
    final next = (speeds.indexOf(_player.speed) + 1) % speeds.length;
    _player.setSpeed(speeds[next]);
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final foreground = widget.foreground ?? colors.text;
    final small = TextStyle(
      color: foreground.withValues(alpha: 0.7),
      fontSize: 11,
    );
    return Container(
      width: 260,
      padding: const EdgeInsets.fromLTRB(8, 8, 10, 8),
      decoration: BoxDecoration(
        color: widget.background ?? colors.card,
        border: Border.all(color: colors.hairline),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Row(
        children: [
          StreamBuilder<PlayerState>(
            stream: _player.playerStateStream,
            builder: (_, snapshot) {
              final state = snapshot.data;
              final playing =
                  state?.playing == true &&
                  state?.processingState != ProcessingState.completed;
              return IconButton.filled(
                tooltip: playing ? 'Duraklat' : 'Oynat',
                style: IconButton.styleFrom(
                  backgroundColor: colors.accentSolid,
                  foregroundColor: Colors.white,
                ),
                onPressed: _failed ? null : _toggle,
                icon: Icon(playing ? Icons.pause : Icons.play_arrow),
              );
            },
          ),
          const SizedBox(width: 8),
          Expanded(
            child: StreamBuilder<Duration>(
              stream: _player.positionStream,
              builder: (_, snapshot) {
                final total = _player.duration ?? Duration.zero;
                final position = snapshot.data ?? Duration.zero;
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      widget.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: foreground,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    SliderTheme(
                      data: SliderTheme.of(context).copyWith(
                        trackHeight: 3,
                        overlayShape: SliderComponentShape.noOverlay,
                        thumbShape: const RoundSliderThumbShape(
                          enabledThumbRadius: 5,
                        ),
                      ),
                      child: Slider(
                        value: position.inMilliseconds
                            .clamp(0, total.inMilliseconds)
                            .toDouble(),
                        max: total.inMilliseconds.toDouble().clamp(
                          1,
                          double.infinity,
                        ),
                        onChanged: total == Duration.zero
                            ? null
                            : (value) => _player.seek(
                                Duration(milliseconds: value.round()),
                              ),
                      ),
                    ),
                    Text(
                      _failed
                          ? 'Ses yüklenemedi'
                          : '${_clock(position)} / ${_clock(total)}',
                      style: small,
                    ),
                  ],
                );
              },
            ),
          ),
          StreamBuilder<double>(
            stream: _player.speedStream,
            builder: (_, snapshot) {
              final speed = snapshot.data ?? 1;
              return InkWell(
                onTap: _cycleSpeed,
                borderRadius: BorderRadius.circular(6),
                child: Padding(
                  padding: const EdgeInsets.all(8),
                  child: Text(
                    '${speed == speed.roundToDouble() ? speed.round() : speed}x',
                    style: small.copyWith(fontWeight: FontWeight.w700),
                  ),
                ),
              );
            },
          ),
        ],
      ),
    );
  }
}

/// İndirilebilir dosya satırı.
class FileMessageCard extends StatelessWidget {
  const FileMessageCard({
    super.key,
    required this.name,
    required this.onTap,
    this.size = 0,
    this.icon = Icons.insert_drive_file_outlined,
    this.foreground,
    this.background,
  });

  final String name;
  final int size;
  final IconData icon;
  final VoidCallback onTap;
  final Color? foreground;
  final Color? background;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final color = foreground ?? colors.text;
    return Material(
      color: background ?? colors.card,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(color: colors.hairline),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(10),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, color: foreground ?? colors.primary),
              const SizedBox(width: 10),
              Flexible(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: color,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (size > 0)
                      Text(
                        formatFileSize(size),
                        style: TextStyle(
                          color: color.withValues(alpha: 0.7),
                          fontSize: 11.5,
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(width: 10),
              Icon(
                Icons.download_outlined,
                size: 18,
                color: color.withValues(alpha: 0.7),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

const _emojis = [
  '😀', '😃', '😄', '😁', '😅', '😂', '🤣', '😊', '😇', '🙂', '🙃', '😉', //
  '😍', '🥰', '😘', '😋', '😜', '🤪', '🤗', '🤭', '🤫', '🤔', '😐', '🙄', //
  '😬', '😔', '😴', '🤒', '🥳', '😎', '🤓', '🧐', '😕', '😮', '😳', '🥺', //
  '😢', '😭', '😱', '😤', '😡', '🤬', '😈', '💀', '🤡', '👻', '👽', '🤖', //
  '👋', '✋', '👌', '✌️', '🤞', '🤟', '🤘', '🤙', '👉', '👈', '👍', '👎', //
  '✊', '👊', '👏', '🙌', '🙏', '💪', '👀', '🧠', '🫶', '🐶', '🐱', '🐭', //
  '🐰', '🦊', '🐻', '🐼', '🐨', '🐯', '🦁', '🐸', '🐵', '🐧', '🐦', '🦄', //
  '🐝', '🦋', '🐢', '🐙', '🐬', '🦈', '🍎', '🍋', '🍉', '🍇', '🍓', '🍒', //
  '🍑', '🥑', '🍕', '🍔', '🍟', '🌮', '🍣', '🍰', '🎂', '🍪', '☕', '🍺', //
  '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '💔', '💕', '💯', '✅', //
  '❌', '⚠️', '❓', '‼️', '🔥', '✨', '⭐', '🎉', '🎯', '🚀', '⚡', '💬', //
  '🔔', '🇹🇷', '🏳️‍🌈',
];

/// Emoji seçici. Sunucu emojileri `:ad:` olarak döner.
Future<String?> pickEmoji(
  BuildContext context, {
  Map<String, String> custom = const {},
}) => showDialog<String>(
  context: context,
  builder: (context) => Dialog(
    child: SizedBox(
      width: 420,
      height: 520,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          children: [
            const ModalHeading(title: 'Emoji seç'),
            const SizedBox(height: 8),
            Expanded(
              child: CustomScrollView(
                slivers: [
                  if (custom.isNotEmpty) ...[
                    const SliverToBoxAdapter(
                      child: Padding(
                        padding: EdgeInsets.symmetric(vertical: 6),
                        child: Kicker('SUNUCU EMOJİLERİ'),
                      ),
                    ),
                    SliverGrid.count(
                      crossAxisCount: 7,
                      children: [
                        for (final entry in custom.entries)
                          InkWell(
                            onTap: () =>
                                Navigator.of(context).pop(':${entry.key}:'),
                            child: Padding(
                              padding: const EdgeInsets.all(8),
                              child: Image.network(
                                mediaUrl(entry.value),
                                semanticLabel: entry.key,
                                errorBuilder: (_, _, _) =>
                                    const Icon(Icons.broken_image_outlined),
                              ),
                            ),
                          ),
                      ],
                    ),
                    const SliverToBoxAdapter(
                      child: Padding(
                        padding: EdgeInsets.symmetric(vertical: 6),
                        child: Kicker('EMOJİLER'),
                      ),
                    ),
                  ],
                  SliverGrid.builder(
                    gridDelegate:
                        const SliverGridDelegateWithFixedCrossAxisCount(
                          crossAxisCount: 7,
                        ),
                    itemCount: _emojis.length,
                    itemBuilder: (_, index) => InkWell(
                      onTap: () => Navigator.of(context).pop(_emojis[index]),
                      borderRadius: BorderRadius.circular(10),
                      child: Center(
                        child: Text(
                          _emojis[index],
                          style: const TextStyle(fontSize: 26),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    ),
  ),
);
