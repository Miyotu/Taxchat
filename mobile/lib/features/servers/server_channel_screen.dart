import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/app_nav.dart';
import '../../core/message_text.dart';
import '../../core/providers.dart';
import '../../core/socket_service.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../chats/composer_widgets.dart';
import '../profile/badge_icon.dart';
import '../profile/mini_profile.dart';
import '../profile/profile_actions.dart';
import '../users/user_repository.dart';
import 'server_feature_sheets.dart';
import 'server_message_extras.dart';
import 'server_models.dart';
import 'server_repository.dart';
import 'server_search_screen.dart';
import 'server_store.dart';
import 'servers_screen.dart';

const _groupWindow = Duration(minutes: 5);

/// Ardışık mesajlar aynı kişiden ve 5 dakika içindeyse tek başlık altında
/// toplanır; yanıtlar her zaman kendi başlığını gösterir.
bool isGrouped(ServerMessage message, ServerMessage? previous) =>
    previous != null &&
    message.replyTo == null &&
    previous.user?.id == message.user?.id &&
    message.createdAt != null &&
    previous.createdAt != null &&
    message.createdAt!.difference(previous.createdAt!).abs() < _groupWindow;

/// Bir metin kanalının sohbeti.
class ServerChannelScreen extends ConsumerStatefulWidget {
  const ServerChannelScreen({
    super.key,
    required this.channelId,
    this.jumpToMessageId,
  });

  final int channelId;
  final int? jumpToMessageId;

  @override
  ConsumerState<ServerChannelScreen> createState() =>
      _ServerChannelScreenState();
}

class _ServerChannelScreenState extends ConsumerState<ServerChannelScreen>
    with WidgetsBindingObserver {
  final _input = TextEditingController();
  final _focus = FocusNode();
  final _scroll = ScrollController();
  final _attachments = PendingAttachments();
  late final SocketService _socket;
  late final ServerRepository _repository;
  late final ServerStore _store;
  late final int _serverId;

  /// Bu kimlikten sonraki mesajlar kanal açıldığında okunmamıştı.
  int? _newAfterId;
  Timer? _clock;

  /// Eskiden yeniye.
  List<ServerMessage> _messages = [];
  bool _loading = true;
  bool _sending = false;
  String? _error;
  ServerMessage? _replyTo;
  ServerMessage? _editing;
  int? _flashId;
  bool _leaving = false;

  late final Map<String, SocketHandler> _bindings = {
    'connect': (_) {
      _socket.emit('server:join', {'channelId': widget.channelId});
      _load();
    },
    'server:message': _onMessage,
    'server:message-updated': _onUpdated,
    'server:message-pinned': _onPinned,
    'server:message-deleted': _onDeleted,
    'server:message-reactions': _onReactions,
  };

  @override
  void initState() {
    super.initState();
    _socket = ref.read(socketServiceProvider);
    _repository = ref.read(serverRepositoryProvider);
    _store = ref.read(serverStoreProvider)..startViewing(widget.channelId);
    _serverId = _store.active?.id ?? 0;
    final hadUnread =
        (_store.active?.channel(widget.channelId)?.unread ?? 0) > 0;
    WidgetsBinding.instance.addObserver(this);
    // Yavaş mod ve zaman aşımı geri sayımı.
    _clock = Timer.periodic(const Duration(seconds: 1), (_) {
      final member = _store.active?.member(_store.ownUserId);
      if (_store.slowmodeWait(widget.channelId) > 0 ||
          member?.timeoutUntil != null) {
        setState(() {});
      }
    });
    _bindings.forEach(_socket.on);
    _socket.emit('server:join', {'channelId': widget.channelId});
    _load(markNew: hadUnread).then((_) {
      final target = widget.jumpToMessageId;
      if (target != null && mounted) _jumpTo(target);
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _store.scheduleMarkRead(widget.channelId);
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _clock?.cancel();
    _store.stopViewing(widget.channelId);
    _bindings.forEach(_socket.off);
    _socket.emit('server:leave', {'channelId': widget.channelId});
    _attachments.dispose();
    _input.dispose();
    _focus.dispose();
    _scroll.dispose();
    super.dispose();
  }

  // ---- Veri ----

  Future<void> _load({bool markNew = false}) async {
    try {
      final page = await _repository.messages(_serverId, widget.channelId);
      final messages = page.messages;
      if (!mounted) return;
      _store.scheduleMarkRead(widget.channelId);
      setState(() {
        if (markNew) _newAfterId = page.lastReadId;
        // İstek sürerken soketten gelen daha yeni mesajlar korunur.
        final newest = messages.isEmpty ? 0 : messages.last.id;
        _messages = [...messages, ..._messages.where((m) => m.id > newest)];
        _loading = false;
        _error = null;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = apiErrorMessage(error, 'Mesajlar yüklenemedi');
      });
    }
  }

  ServerMessage? _parse(dynamic data) {
    if (data is! Map || '${data['channelId']}' != '${widget.channelId}') {
      return null;
    }
    return ServerMessage.fromJson(Map<String, dynamic>.from(data));
  }

  void _append(ServerMessage message) {
    if (!mounted || _messages.any((item) => item.id == message.id)) return;
    setState(() => _messages = [..._messages, message]);
  }

  void _onMessage(dynamic data) {
    final message = _parse(data);
    if (message != null) _append(message);
  }

  void _onUpdated(dynamic data) {
    final message = _parse(data);
    if (message == null || !mounted) return;
    setState(() {
      _messages = [
        for (final item in _messages) item.id == message.id ? message : item,
      ];
    });
  }

  // Sabitleme olayı yanıt önizlemesini taşımaz; yalnızca işareti alınır.
  void _onPinned(dynamic data) {
    final message = _parse(data);
    if (message == null || !mounted) return;
    setState(() {
      for (final item in _messages) {
        if (item.id == message.id) item.isPinned = message.isPinned;
      }
    });
  }

  void _onDeleted(dynamic data) {
    if (data is Map && '${data['channelId']}' == '${widget.channelId}') {
      _remove(int.tryParse('${data['id']}') ?? 0);
    }
  }

  void _onReactions(dynamic data) {
    if (data is! Map || !mounted) return;
    final id = int.tryParse('${data['messageId']}');
    setState(() {
      for (final item in _messages) {
        if (item.id == id) {
          item.reactions = ServerReaction.list(data['reactions']);
        }
      }
    });
  }

  Future<void> _react(ServerMessage message, String? emoji) async {
    final chosen =
        emoji ??
        await pickEmoji(context, custom: _store.active?.emojiMap ?? const {});
    if (chosen == null) return;
    try {
      final reactions = await _repository.toggleReaction(
        _serverId,
        message,
        chosen,
      );
      if (mounted) setState(() => message.reactions = reactions);
    } catch (error) {
      toast(apiErrorMessage(error, 'Tepki eklenemedi'));
    }
  }

  void _remove(int id) {
    if (!mounted) return;
    setState(() {
      _messages = _messages.where((item) => item.id != id).toList();
      for (final item in _messages) {
        if (item.replyTo?.id == id) {
          item.replyTo = ServerReply(id: id, deleted: true);
        }
      }
      if (_replyTo?.id == id) _replyTo = null;
      if (_editing?.id == id) _cancelEdit();
    });
  }

  // ---- Gönderme ----

  // Bir gönderimdeki metin ve dosyalar aynı batchId'yi taşır; yavaş modda tek
  // mesaj sayılırlar.
  String _newBatch() =>
      '${_store.ownUserId}-${DateTime.now().microsecondsSinceEpoch}';

  Future<void> _post(Map<String, dynamic> payload, String batchId) async {
    final reply = _replyTo;
    try {
      final message = await _repository.send(_serverId, widget.channelId, {
        ...payload,
        'batchId': batchId,
        if (reply != null) 'replyToId': reply.id,
      });
      _store.noteSend(widget.channelId);
      if (mounted) {
        setState(() {
          _newAfterId = null;
          if (reply != null) _replyTo = null;
        });
      }
      _append(message);
    } catch (error) {
      final wait = retryAfterOf(error);
      if (wait != null) _store.noteSend(widget.channelId, retryAfter: wait);
      rethrow;
    }
  }

  Future<bool> _sendFile(PendingAttachment file, String batchId) async {
    try {
      final uploaded = await _repository.upload(
        _serverId,
        file.path,
        file.name,
      );
      await _post({'content': '', ...uploaded}, batchId);
      return true;
    } catch (error) {
      toast(apiErrorMessage(error, '${file.name} gönderilemedi'));
      return false;
    }
  }

  // Kalan süre zaten yazma alanının üstünde sayılır.
  bool _blockedBySlowmode() => _store.slowmodeWait(widget.channelId) > 0;

  Future<void> _submit() async {
    if (_editing != null) return _saveEdit();
    final text = _input.text.trim();
    if (_sending || (text.isEmpty && _attachments.isEmpty)) return;
    if (_blockedBySlowmode()) return;

    // Önce metin, sonra bekleyen dosyalar sırayla gider.
    setState(() => _sending = true);
    final batchId = _newBatch();
    final files = _attachments.take();
    var failed = <PendingAttachment>[];
    _input.clear();
    if (text.isNotEmpty) {
      try {
        await _post({'content': text}, batchId);
      } catch (error) {
        // Metin gitmediyse dosyalar da onunla birlikte bekler.
        toast(apiErrorMessage(error, 'Mesaj gönderilemedi'));
        if (mounted && _input.text.isEmpty) _input.text = text;
        failed = files;
      }
    }
    if (failed.isEmpty) {
      for (final file in files) {
        if (!await _sendFile(file, batchId)) failed.add(file);
      }
    }
    if (!mounted) return;
    if (failed.isNotEmpty) _attachments.add(failed);
    setState(() => _sending = false);
    _scrollToNewest();
  }

  void _scrollToNewest() {
    if (_scroll.hasClients) {
      _scroll.animateTo(
        0,
        duration: const Duration(milliseconds: 200),
        curve: Curves.easeOut,
      );
    }
  }

  Future<void> _sendExpression(String type) async {
    if (_blockedBySlowmode()) return;
    final item = await pickExpression(context, type);
    if (item == null) return;
    try {
      await _post({
        'content': '',
        'messageType': type,
        'fileUrl': item['url'],
        if (type == 'gif') 'fileName': item['name'],
      }, _newBatch());
      _scrollToNewest();
    } catch (error) {
      toast(apiErrorMessage(error, 'Mesaj gönderilemedi'));
    }
  }

  Future<void> _sendVoiceNote() async {
    if (_blockedBySlowmode()) return;
    final note = await recordVoiceNote(context);
    if (note == null || !mounted) return;
    setState(() => _sending = true);
    await _sendFile(note, _newBatch());
    if (mounted) setState(() => _sending = false);
    _scrollToNewest();
  }

  void _openTools() => showComposerTools(context, [
    ToolAction(Icons.attach_file, 'Dosya', _attachments.pickFiles),
    ToolAction(Icons.image_outlined, 'Görsel', _attachments.pickImages),
    ToolAction(Icons.photo_camera_outlined, 'Kamera', _attachments.takePhoto),
    ToolAction(Icons.gif_box_outlined, 'GIF', () => _sendExpression('gif')),
    ToolAction(
      Icons.sticky_note_2_outlined,
      'Çıkartma',
      () => _sendExpression('sticker'),
    ),
    ToolAction(Icons.mic_none, 'Sesli mesaj', _sendVoiceNote),
    if (_store.active case final server? when server.can('manageRoles'))
      ToolAction(
        Icons.how_to_reg_outlined,
        'Rol seçme',
        () => showRolePickerSheet(server, widget.channelId, _append),
      ),
  ]);

  // ---- Mesaj işlemleri ----

  String? _nameOf(ServerMessage message) =>
      (_store.active?.profileOf(message.user) ?? message.user)?.displayName;

  void _startEdit(ServerMessage message) {
    setState(() {
      _editing = message;
      _replyTo = null;
    });
    _input.text = message.content;
    _focus.requestFocus();
  }

  void _cancelEdit() {
    _editing = null;
    _input.clear();
  }

  Future<void> _saveEdit() async {
    final message = _editing!;
    final text = _input.text.trim();
    if (text == message.content) {
      setState(_cancelEdit);
      return;
    }
    if (text.isEmpty) {
      setState(_cancelEdit);
      await _delete(message);
      return;
    }
    setState(() => _sending = true);
    try {
      final updated = await _repository.editMessage(_serverId, message, text);
      if (!mounted) return;
      setState(() {
        _messages = [
          for (final item in _messages) item.id == updated.id ? updated : item,
        ];
        _cancelEdit();
      });
    } catch (error) {
      toast(apiErrorMessage(error, 'Mesaj düzenlenemedi'));
    }
    if (mounted) setState(() => _sending = false);
  }

  Future<void> _delete(ServerMessage message) async {
    final own = message.user?.id == ref.read(serverStoreProvider).ownUserId;
    final ok = await confirmAction(
      context,
      title: 'Mesajı sil',
      message: own
          ? 'Bu mesajı silmek istediğine emin misin? Bu işlem geri alınamaz.'
          : '${_nameOf(message) ?? 'Bu kullanıcı'} adlı üyenin mesajı '
                'herkes için silinecek ve denetim kaydına yazılacak.',
      confirmLabel: 'Sil',
    );
    if (!ok) return;
    try {
      await _repository.deleteMessage(_serverId, message);
      _remove(message.id);
    } catch (error) {
      toast(apiErrorMessage(error, 'Mesaj silinemedi'));
    }
  }

  Future<void> _togglePin(ServerMessage message) async {
    final pinned = !message.isPinned;
    try {
      await _repository.setPinned(_serverId, message, pinned);
      if (mounted) setState(() => message.isPinned = pinned);
      toast(pinned ? 'Mesaj sabitlendi' : 'Sabitleme kaldırıldı');
    } catch (error) {
      toast(apiErrorMessage(error, 'Mesaj sabitlenemedi'));
    }
  }

  void _showMenu(ServerMessage message) {
    final store = ref.read(serverStoreProvider);
    final own = message.user?.id == store.ownUserId;
    final manage = store.active?.can('manageMessages') ?? false;
    showMenuSheet(context, [
      QuickReactionBar(onPick: (emoji) => _react(message, emoji)),
      MenuRow(
        icon: Icons.reply,
        label: 'Yanıtla',
        onTap: () {
          setState(() {
            if (_editing != null) _cancelEdit();
            _replyTo = message;
          });
          _focus.requestFocus();
        },
      ),
      if (own && message.messageType == 'text')
        MenuRow(
          icon: Icons.edit_outlined,
          label: 'Mesajı düzenle',
          onTap: () => _startEdit(message),
        ),
      if (manage)
        MenuRow(
          icon: message.isPinned ? Icons.push_pin : Icons.push_pin_outlined,
          label: message.isPinned ? 'Sabitlemeyi kaldır' : 'Mesajı sabitle',
          onTap: () => _togglePin(message),
        ),
      const Divider(height: 12),
      if (message.content.isNotEmpty)
        MenuRow(
          icon: Icons.copy,
          label: 'Metni kopyala',
          onTap: () => copyText(message.content, 'Metin'),
        ),
      MenuRow(
        icon: Icons.numbers,
        label: 'Mesaj kimliğini kopyala',
        onTap: () => copyText(message.id, 'Mesaj kimliği'),
      ),
      if (!own || manage) const Divider(height: 12),
      if (!own)
        MenuRow(
          icon: Icons.flag_outlined,
          label: 'Mesajı bildir',
          danger: true,
          onTap: () => showReportSheet(
            title: 'Mesajı bildir',
            subtitle:
                '${_nameOf(message) ?? 'Kullanıcı'}: '
                '${message.preview}',
            reasons: const {
              'Spam': 'Spam',
              'Taciz veya zorbalık': 'Taciz',
              'Nefret söylemi': 'Nefret söylemi',
              'Uygunsuz içerik': 'Uygunsuz içerik',
              'Diğer': 'Diğer',
            },
            onSubmit: (reason, details) =>
                _repository.reportMessage(_serverId, message, reason, details),
          ),
        ),
      if (own || manage)
        MenuRow(
          icon: Icons.delete_outline,
          label: 'Mesajı sil',
          danger: true,
          onTap: () => _delete(message),
        ),
    ]);
  }

  // ---- Mesaja gitme ----

  GlobalObjectKey _keyOf(int id) => GlobalObjectKey('srv-msg-$this-$id');

  /// Liste tembel kurulduğu için hedef görünene dek sayfa sayfa yukarı çıkar.
  Future<void> _jumpTo(int id) async {
    if (!_messages.any((message) => message.id == id)) {
      toast('Mesaj bu görünümde değil');
      return;
    }
    await WidgetsBinding.instance.endOfFrame;
    if (!mounted || !_scroll.hasClients) return;
    if (_keyOf(id).currentContext == null) _scroll.jumpTo(0);
    await WidgetsBinding.instance.endOfFrame;
    while (mounted && _keyOf(id).currentContext == null) {
      final position = _scroll.position;
      if (position.pixels >= position.maxScrollExtent) break;
      _scroll.jumpTo(
        (position.pixels + position.viewportDimension * 0.8).clamp(
          0,
          position.maxScrollExtent,
        ),
      );
      await WidgetsBinding.instance.endOfFrame;
    }
    final target = _keyOf(id).currentContext;
    if (!mounted || target == null || !target.mounted) return;
    setState(() => _flashId = id);
    await Scrollable.ensureVisible(
      target,
      alignment: 0.5,
      duration: const Duration(milliseconds: 200),
    );
    await Future<void>.delayed(const Duration(milliseconds: 1200));
    if (mounted && _flashId == id) setState(() => _flashId = null);
  }

  Future<void> _openResult(Future<ServerMessage?> picked) async {
    final message = await picked;
    if (message == null || !mounted) return;
    if (message.channelId == widget.channelId) {
      await _jumpTo(message.id);
    } else {
      await pushPage(
        ServerChannelScreen(
          channelId: message.channelId,
          jumpToMessageId: message.id,
        ),
      );
    }
  }

  // ---- Görünüm ----

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final server = ref.watch(serverStoreProvider).active;
    final channel = server?.id == _serverId
        ? server?.channel(widget.channelId)
        : null;
    if (server == null || channel == null) {
      // Sunucudan çıkarıldık ya da kanal silindi.
      if (!_leaving) {
        _leaving = true;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          appNavigatorKey.currentState?.popUntil((route) => route.isFirst);
        });
      }
      return const Scaffold();
    }
    final timeout = server.member(_store.ownUserId)?.timeoutUntil;
    final timeoutLeft = timeout == null
        ? 0
        : timeout.difference(DateTime.now()).inSeconds;
    final locked = timeoutLeft > 0 || !channel.canSend;

    return Scaffold(
      backgroundColor: colors.background,
      appBar: AppBar(
        titleSpacing: 0,
        title: Row(
          children: [
            Icon(Icons.tag, color: colors.textMuted, size: 22),
            const SizedBox(width: 6),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(channel.name, overflow: TextOverflow.ellipsis),
                  Text(
                    server.name,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: colors.textMuted, fontSize: 12),
                  ),
                ],
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Sunucuda ara',
            onPressed: () => _openResult(
              pushPage<ServerMessage>(const ServerSearchScreen()),
            ),
            icon: const Icon(Icons.search),
          ),
          IconButton(
            tooltip: 'Sabitlenmiş mesajlar',
            onPressed: () =>
                _openResult(showPinnedMessages(_serverId, channel.id)),
            icon: const Icon(Icons.push_pin_outlined),
          ),
          IconButton(
            tooltip: 'Üyeler',
            onPressed: () => pushPage(const ServerMembersScreen()),
            icon: const Icon(Icons.people_outline),
          ),
        ],
      ),
      body: Column(
        children: [
          Expanded(child: _messageList(server, channel)),
          ChatComposer(
            controller: _input,
            focusNode: _focus,
            attachments: _attachments,
            onSend: _submit,
            onOpenTools: _openTools,
            onEmoji: locked
                ? null
                : () async {
                    final emoji = await pickEmoji(
                      context,
                      custom: server.emojiMap,
                    );
                    if (emoji != null && mounted) insertText(_input, emoji);
                  },
            sending: _sending,
            enabled: !locked,
            hint: timeoutLeft > 0
                ? 'Zaman aşımındasın, ${formatDuration(timeoutLeft)} sonra '
                      'yazabilirsin'
                : !channel.canSend
                ? server.frozenText ?? 'Bu kanala yazma yetkin yok'
                : '#${channel.name} kanalına mesaj gönder',
            header: locked
                ? null
                : Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      MentionSuggestions(controller: _input, server: server),
                      ?_composerHeader(),
                      if (channel.slowmodeSeconds > 0)
                        _SlowmodeNote(
                          seconds: channel.slowmodeSeconds,
                          wait: _store.slowmodeWait(channel.id),
                          exempt: _store.slowmodeExempt,
                        ),
                    ],
                  ),
          ),
        ],
      ),
    );
  }

  Widget? _composerHeader() {
    final target = _editing ?? _replyTo;
    if (target == null) return null;
    final colors = context.colors;
    final editing = _editing != null;
    return Padding(
      padding: const EdgeInsets.only(left: 8, bottom: 6),
      child: Row(
        children: [
          Icon(
            editing ? Icons.edit_outlined : Icons.reply,
            size: 18,
            color: colors.primary,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  editing
                      ? 'Mesajı düzenliyorsun'
                      : '${_nameOf(target) ?? 'Kullanıcı'} adlı '
                            'kişiye yanıt',
                  style: TextStyle(
                    color: colors.primary,
                    fontSize: 12.5,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                Text(
                  target.preview,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: colors.textMuted, fontSize: 12.5),
                ),
              ],
            ),
          ),
          IconButton(
            tooltip: 'Vazgeç',
            visualDensity: VisualDensity.compact,
            onPressed: () => setState(() {
              if (editing) {
                _cancelEdit();
              } else {
                _replyTo = null;
              }
            }),
            icon: const Icon(Icons.close, size: 18),
          ),
        ],
      ),
    );
  }

  Widget _messageList(CommunityServer server, ServerChannel channel) {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null && _messages.isEmpty) {
      return TaxEmptyState(
        icon: Icons.cloud_off_outlined,
        title: 'Mesajlar yüklenemedi',
        subtitle: _error!,
        action: OutlinedButton.icon(
          onPressed: _load,
          icon: const Icon(Icons.refresh),
          label: const Text('Tekrar dene'),
        ),
      );
    }
    final count = _messages.length;
    final newAfter = _newAfterId;
    final firstNew = newAfter == null
        ? null
        : _messages
              .where((m) => m.id > newAfter && m.user?.id != _store.ownUserId)
              .firstOrNull
              ?.id;
    return ListView.builder(
      controller: _scroll,
      reverse: true,
      padding: const EdgeInsets.only(bottom: 10),
      itemCount: count + 1,
      itemBuilder: (context, index) {
        if (index == count) return _Welcome(name: channel.name);
        final position = count - 1 - index;
        final message = _messages[position];
        final row = ServerMessageRow(
          key: _keyOf(message.id),
          message: message,
          server: server,
          ownUserId: _store.ownUserId,
          grouped:
              message.id != firstNew &&
              isGrouped(
                message,
                position == 0 ? null : _messages[position - 1],
              ),
          flash: _flashId == message.id,
          onLongPress: () => _showMenu(message),
          onReplyTap: _jumpTo,
          onReact: (emoji) => _react(message, emoji),
        );
        return message.id != firstNew
            ? row
            : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [const NewMessagesDivider(), row],
              );
      },
    );
  }
}

class _SlowmodeNote extends StatelessWidget {
  const _SlowmodeNote({
    required this.seconds,
    required this.wait,
    required this.exempt,
  });

  final int seconds;
  final int wait;
  final bool exempt;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(8, 0, 8, 6),
    child: Text(
      wait > 0
          ? 'Yavaş mod: ${formatDuration(wait)} sonra yazabilirsin'
          : 'Yavaş mod açık: ${formatDuration(seconds)} arayla'
                '${exempt ? ' (seni etkilemez)' : ''}',
      style: TextStyle(
        color: wait > 0 ? const Color(0xFFF0B232) : context.colors.textFaint,
        fontSize: 12,
      ),
    ),
  );
}

class _Welcome extends StatelessWidget {
  const _Welcome({required this.name});

  final String name;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Container(
      padding: const EdgeInsets.fromLTRB(20, 28, 20, 18),
      margin: const EdgeInsets.only(bottom: 6),
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: colors.hairline)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          CircleAvatar(
            radius: 30,
            backgroundColor: colors.card,
            child: Icon(Icons.tag, size: 32, color: colors.text),
          ),
          const SizedBox(height: 12),
          Text(
            '#$name kanalına hoş geldin!',
            style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 4),
          Text(
            'Bu, #$name kanalının başlangıcı.',
            style: TextStyle(color: colors.textMuted),
          ),
        ],
      ),
    );
  }
}

class ServerMessageRow extends StatelessWidget {
  const ServerMessageRow({
    super.key,
    required this.message,
    required this.server,
    required this.grouped,
    required this.ownUserId,
    this.flash = false,
    this.onLongPress,
    this.onReplyTap,
    this.onReact,
  });

  final ServerMessage message;
  final CommunityServer server;
  final bool grouped;
  final bool flash;
  final VoidCallback? onLongPress;
  final ValueChanged<int>? onReplyTap;
  final int ownUserId;
  final void Function(String? emoji)? onReact;

  static const _mentionColor = Color(0xFFF0B232);

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final user = server.profileOf(message.user);
    final mentioned =
        message.user?.id != ownUserId &&
        message.mentions.includes(server.member(ownUserId));
    final edge = mentioned
        ? _mentionColor
        : message.isPinned
        ? colors.primary
        : null;
    final nameColor = parseHexColor(server.colorOf(server.member(user?.id)));
    final name = user?.displayName ?? 'Kullanıcı';

    return Semantics(
      container: true,
      child: InkWell(
        onLongPress: onLongPress,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 300),
          padding: EdgeInsets.fromLTRB(
            edge == null ? 14 : 12,
            grouped ? 2 : 12,
            14,
            2,
          ),
          decoration: BoxDecoration(
            color: flash
                ? colors.primary.withValues(alpha: 0.18)
                : mentioned
                ? _mentionColor.withValues(alpha: 0.1)
                : null,
            border: edge == null
                ? null
                : Border(left: BorderSide(color: edge, width: 2)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (message.replyTo != null)
                _ReplyReference(
                  reply: message.replyTo!,
                  user: server.profileOf(message.replyTo!.user),
                  onTap: onReplyTap,
                ),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(
                    width: 40,
                    child: grouped
                        ? null
                        : GestureDetector(
                            onTap: () =>
                                showMiniProfile(user?.id ?? 0, inServer: true),
                            child: TaxAvatar(
                              name: name,
                              avatarUrl: user?.avatarUrl,
                              radius: 20,
                            ),
                          ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (!grouped)
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.baseline,
                            textBaseline: TextBaseline.alphabetic,
                            children: [
                              Flexible(
                                child: GestureDetector(
                                  onTap: () => showMiniProfile(
                                    user?.id ?? 0,
                                    inServer: true,
                                  ),
                                  child: Text(
                                    name,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(
                                      color: nameColor ?? colors.text,
                                      fontSize: 15,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
                              ),
                              if (user?.isBot ?? false) const BotBadge(),
                              const SizedBox(width: 8),
                              Text(
                                formatMessageTime(message.createdAt),
                                style: TextStyle(
                                  color: colors.textFaint,
                                  fontSize: 11,
                                ),
                              ),
                            ],
                          ),
                        _MessageBody(message: message, server: server),
                        if (message.messageType == 'role_picker')
                          RolePickerButtons(
                            message: message,
                            server: server,
                            ownUserId: ownUserId,
                          ),
                        if (previewUrlOf(message) case final url?)
                          ServerLinkPreview(key: ValueKey(url), url: url),
                        if (message.reactions.isNotEmpty && onReact != null)
                          ReactionRow(
                            message: message,
                            server: server,
                            ownUserId: ownUserId,
                            onToggle: onReact!,
                          ),
                      ],
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ReplyReference extends StatelessWidget {
  const _ReplyReference({required this.reply, this.user, this.onTap});

  final ServerReply reply;
  final ServerUser? user;
  final ValueChanged<int>? onTap;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final muted = TextStyle(color: colors.textMuted, fontSize: 12.5);
    return InkWell(
      onTap: reply.deleted ? null : () => onTap?.call(reply.id),
      child: Padding(
        padding: const EdgeInsets.only(left: 20, bottom: 4),
        child: Row(
          children: [
            Container(
              width: 26,
              height: 12,
              margin: const EdgeInsets.only(top: 8, right: 6),
              decoration: BoxDecoration(
                border: Border(
                  left: BorderSide(color: colors.hairline, width: 2),
                  top: BorderSide(color: colors.hairline, width: 2),
                ),
              ),
            ),
            if (reply.deleted)
              Text(
                'Orijinal mesaj silindi',
                style: muted.copyWith(fontStyle: FontStyle.italic),
              )
            else ...[
              TaxAvatar(
                name: user!.displayName,
                avatarUrl: user!.avatarUrl,
                radius: 8,
              ),
              const SizedBox(width: 5),
              Text(
                user!.displayName,
                style: muted.copyWith(fontWeight: FontWeight.w700),
              ),
              const SizedBox(width: 5),
              Expanded(
                child: Text(
                  reply.preview,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: muted,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _MessageBody extends StatelessWidget {
  const _MessageBody({required this.message, required this.server});

  final ServerMessage message;
  final CommunityServer server;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final url = mediaUrl(message.fileUrl);
    final attachment = switch (message.messageType) {
      'image' || 'gif' when url.isNotEmpty => MessageImage(url: url),
      'sticker' =>
        url.isEmpty
            ? Text(message.content, style: const TextStyle(fontSize: 56))
            : MessageImage(url: url, sticker: true),
      'audio' when url.isNotEmpty => AudioMessagePlayer(
        key: ValueKey(url),
        url: url,
        title:
            message.fileName == null ||
                message.fileName!.startsWith('voice-note-')
            ? 'Sesli mesaj'
            : message.fileName!,
      ),
      'video' || 'file' when url.isNotEmpty => FileMessageCard(
        name: message.fileName ?? attachmentLabel(message.messageType),
        size: message.fileSize,
        icon: message.messageType == 'video'
            ? Icons.play_circle_outline
            : Icons.insert_drive_file_outlined,
        onTap: () => openMedia(url),
      ),
      _ => null,
    };
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (message.content.isNotEmpty && message.messageType != 'sticker')
          MessageText(
            message.content,
            emojis: server.emojiMap,
            mentions: mentionTargets(server, message.mentions),
            style: TextStyle(color: colors.text, fontSize: 15, height: 1.45),
            suffix: message.editedAt == null
                ? null
                : TextSpan(
                    text: ' (düzenlendi)',
                    style: TextStyle(color: colors.textFaint, fontSize: 11),
                  ),
          ),
        if (attachment != null)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: attachment,
          ),
      ],
    );
  }
}
