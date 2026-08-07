import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:dio/dio.dart';
import 'package:file_selector/file_selector.dart';
import 'package:geolocator/geolocator.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';
import 'package:just_audio/just_audio.dart';

import '../../core/app_preferences.dart';
import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../../core/config.dart';
import 'chat_models.dart';
import 'chat_providers.dart';
import 'chat_repository.dart';
import 'group_info_screen.dart';
import 'message_thread_controller.dart';
import '../calls/call_list_screen.dart';

class ChatScreen extends ConsumerStatefulWidget {
  const ChatScreen({super.key, required this.conversation});

  final Conversation conversation;

  @override
  ConsumerState<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends ConsumerState<ChatScreen> {
  final _messageController = TextEditingController();
  final _searchController = TextEditingController();
  final _scrollController = ScrollController();
  bool _searchOpen = false;
  List<ChatMessage> _searchResults = [];
  bool _searching = false;
  bool _initialScrollDone = false;

  @override
  void initState() {
    super.initState();
    Future.microtask(() {
      ref.read(messageThreadProvider(widget.conversation.id).notifier)
        ..bindSocket()
        ..loadInitial();
    });
  }

  @override
  void dispose() {
    ref
        .read(messageThreadProvider(widget.conversation.id).notifier)
        .unbindSocket();
    ref.invalidate(chatListProvider);
    _messageController.dispose();
    _searchController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final text = _messageController.text.trim();
    if (text.isEmpty) return;
    _messageController.clear();

    if (text.startsWith('/')) {
      await _runAdminCommand(text);
      return;
    }

    await ref
        .read(messageThreadProvider(widget.conversation.id).notifier)
        .sendMessage(text);
    _scrollToBottom();
  }

  Future<void> _runAdminCommand(String text) async {
    final authState = ref.read(authControllerProvider);
    if (!authState.isAdmin) {
      _showSnack('Bu işlem için admin yetkisi gerekli');
      return;
    }

    final repo = ref.read(chatRepositoryProvider);
    try {
      final result = await repo.executeAdminCommand(
        commandText: text,
        conversationId: widget.conversation.id,
      );
      _showSnack(result.message);
    } on ReauthRequiredException catch (error) {
      final success = await _promptReauth(error.message);
      if (success) {
        final result = await repo.executeAdminCommand(
          commandText: text,
          conversationId: widget.conversation.id,
        );
        _showSnack(result.message);
      }
    } catch (_) {
      _showSnack('Komut çalıştırılamadı');
    }
  }

  Future<bool> _promptReauth(String message) async {
    final passwordController = TextEditingController();
    final codeController = TextEditingController();
    bool success = false;
    if (!mounted) return false;

    await showDialog(
      context: context,
      builder: (context) {
        return AlertDialog(
          title: const Text('Yeniden Doğrulama'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(message),
              const SizedBox(height: 12),
              TextField(
                controller: passwordController,
                obscureText: true,
                decoration: const InputDecoration(labelText: 'Şifre'),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: codeController,
                decoration: const InputDecoration(labelText: '2FA kodu'),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(context).pop(),
              child: const Text('Vazgeç'),
            ),
            FilledButton(
              onPressed: () async {
                final ok = await ref
                    .read(authControllerProvider.notifier)
                    .reauth(
                      password: passwordController.text,
                      code: codeController.text,
                    );
                success = ok;
                if (context.mounted) Navigator.of(context).pop();
              },
              child: const Text('Onayla'),
            ),
          ],
        );
      },
    );

    passwordController.dispose();
    codeController.dispose();
    return success;
  }

  Future<void> _searchMessages() async {
    final query = _searchController.text.trim();
    if (query.isEmpty) return;
    setState(() => _searching = true);
    try {
      final results = await ref
          .read(chatRepositoryProvider)
          .searchMessages(conversationId: widget.conversation.id, query: query);
      setState(() => _searchResults = results);
    } catch (_) {
      _showSnack('Mesaj araması başarısız');
    } finally {
      if (mounted) setState(() => _searching = false);
    }
  }

  void _showSnack(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  bool _isUnauthorizedMessageError(String? message) {
    return message != null && message.contains('(401)');
  }

  void _redirectToLoginAfterFrame() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      ref.read(authControllerProvider.notifier).logout();
    });
  }

  void _scrollToBottom() {
    if (!_scrollController.hasClients) return;
    _scrollController.animateTo(
      _scrollController.position.maxScrollExtent + 120,
      duration: const Duration(milliseconds: 250),
      curve: Curves.easeOut,
    );
  }

  // Sohbet ilk açıldığında en son (en yeni) mesaja anında konumlanır.
  void _jumpToBottom() {
    if (!_scrollController.hasClients) return;
    _scrollController.jumpTo(_scrollController.position.maxScrollExtent);
  }

  @override
  Widget build(BuildContext context) {
    final threadState = ref.watch(
      messageThreadProvider(widget.conversation.id),
    );
    final currentUser = ref.watch(authControllerProvider).user;
    final preferences = ref.watch(appPreferencesProvider);
    final colors = context.colors;

    ref.listen<MessageThreadState>(
      messageThreadProvider(widget.conversation.id),
      (previous, next) {
        if (next.errorMessage != null &&
            next.messages.isNotEmpty &&
            next.errorMessage != previous?.errorMessage) {
          _showSnack(next.errorMessage!);
        }

        // İlk mesaj yüklemesi tamamlandığında en alta (en yeni mesaja) kaydır.
        if (!_initialScrollDone && next.messages.isNotEmpty) {
          _initialScrollDone = true;
          WidgetsBinding.instance.addPostFrameCallback((_) => _jumpToBottom());
        }
      },
    );

    final messageAreaColor = colors.sidebar;
    Widget threadBody;
    if (threadState.loading && threadState.messages.isEmpty) {
      threadBody = Center(
        child: CircularProgressIndicator(color: colors.primary),
      );
    } else if (threadState.errorMessage != null &&
        threadState.messages.isEmpty) {
      if (_isUnauthorizedMessageError(threadState.errorMessage)) {
        _redirectToLoginAfterFrame();
      }

      threadBody = TaxEmptyState(
        icon: Icons.cloud_off_outlined,
        title: 'Mesajlar yüklenemedi',
        subtitle: _isUnauthorizedMessageError(threadState.errorMessage)
            ? 'Oturum süresi doldu. Giriş ekranına yönlendiriliyorsunuz.'
            : threadState.errorMessage ?? 'Mesajlar alınamadı',
        action: _isUnauthorizedMessageError(threadState.errorMessage)
            ? null
            : OutlinedButton.icon(
                onPressed: () => ref
                    .read(messageThreadProvider(widget.conversation.id).notifier)
                    .loadInitial(),
                icon: const Icon(Icons.refresh),
                label: const Text('Tekrar Dene'),
              ),
      );
    } else if (threadState.messages.isEmpty) {
      threadBody = TaxEmptyState(
        icon: Icons.chat_bubble_outline,
        title: 'Henüz mesaj yok',
        subtitle: 'İlk mesajı yazarak sohbeti başlatın.',
      );
    } else {
      threadBody = NotificationListener<ScrollNotification>(
        onNotification: (notification) {
          if (notification.metrics.pixels <= 80 &&
              !threadState.loading &&
              threadState.hasMore) {
            ref
                .read(messageThreadProvider(widget.conversation.id).notifier)
                .loadMore();
          }
          return false;
        },
        child: ListView.builder(
          controller: _scrollController,
          padding: const EdgeInsets.fromLTRB(14, 14, 14, 22),
          itemCount: threadState.messages.length,
          itemBuilder: (context, index) {
            final message = threadState.messages[index];
            final isMine =
                currentUser != null && message.senderId == currentUser.id;
            return _MessageBubble(
              message: message,
              isMine: isMine,
              conversation: widget.conversation,
              preferences: preferences,
              onLongPress: () => _openMessageActions(message, isMine),
              onVote: (poll, optionIds) {
                ref
                    .read(
                      messageThreadProvider(widget.conversation.id).notifier,
                    )
                    .votePoll(poll, optionIds);
              },
            );
          },
        ),
      );
    }

    return Scaffold(
      backgroundColor: colors.sidebar,
      body: SafeArea(
        child: Column(
          children: [
            _ChatHeader(
              conversation: widget.conversation,
              searchOpen: _searchOpen,
              onBack: () {
                Navigator.of(context).maybePop();
              },
              onTitleTap: widget.conversation.isGroup ? _openGroupInfo : null,
              onSearch: () => setState(() => _searchOpen = !_searchOpen),
              onAudioCall: () => _openCallSheet(video: false),
              onVideoCall: () => _openCallSheet(video: true),
              onInfo: widget.conversation.isGroup
                  ? _openGroupInfo
                  : _openConversationInfo,
            ),
            if (_searchOpen) _MessageSearchPanel(),
            Expanded(
              child: Stack(
                children: [
                  Positioned.fill(
                    child: DecoratedBox(
                      decoration: BoxDecoration(color: messageAreaColor),
                      child: threadBody,
                    ),
                  ),
                  if (preferences.wallpaperOpacity > 0)
                    Positioned.fill(
                      child: IgnorePointer(
                        child: Container(
                          color: colors.primary.withValues(
                            alpha: preferences.wallpaperOpacity.clamp(0, 0.08),
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
            if (threadState.loading && threadState.messages.isNotEmpty)
              LinearProgressIndicator(minHeight: 2, color: colors.primary),
            _MessageComposer(
              controller: _messageController,
              onSend: _send,
              onOpenTools: _openComposerTools,
              sending: threadState.sending,
            ),
          ],
        ),
      ),
    );
  }

  Widget _MessageSearchPanel() {
    final colors = context.colors;
    return Container(
      color: colors.sidebar,
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 10),
      child: Column(
        children: [
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _searchController,
                  textInputAction: TextInputAction.search,
                  onSubmitted: (_) => _searchMessages(),
                  decoration: const InputDecoration(
                    prefixIcon: Icon(Icons.search),
                    hintText: 'Mesajlarda ara...',
                  ),
                ),
              ),
              const SizedBox(width: 8),
              IconButton.filled(
                onPressed: _searching ? null : _searchMessages,
                icon: const Icon(Icons.arrow_forward),
              ),
            ],
          ),
          if (_searching) const LinearProgressIndicator(minHeight: 2),
          if (_searchResults.isNotEmpty)
            SizedBox(
              height: 96,
              child: ListView.separated(
                padding: const EdgeInsets.only(top: 8),
                scrollDirection: Axis.horizontal,
                itemCount: _searchResults.length,
                separatorBuilder: (_, __) => const SizedBox(width: 8),
                itemBuilder: (context, index) {
                  final message = _searchResults[index];
                  return Container(
                    width: 220,
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: colors.surface,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: colors.border),
                    ),
                    child: Text(
                      message.content ?? message.fileName ?? 'Mesaj',
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                    ),
                  );
                },
              ),
            ),
        ],
      ),
    );
  }

  void _openGroupInfo() {
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => GroupInfoScreen(conversation: widget.conversation),
      ),
    );
  }

  void _openConversationInfo() {
    showModalBottomSheet(
      context: context,
      showDragHandle: true,
      builder: (_) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 18),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TaxActionTile(
                icon: Icons.notifications_off_outlined,
                title: 'Sessize Al',
                subtitle: 'Bu sohbet için bildirimleri kapat',
                onTap: () async {
                  Navigator.of(context).pop();
                  await ref
                      .read(chatRepositoryProvider)
                      .muteConversation(widget.conversation.id);
                  _showSnack('Sohbet sessize alındı');
                },
              ),
              TaxActionTile(
                icon: Icons.photo_library_outlined,
                title: 'Medya, dosyalar ve linkler',
                onTap: () {
                  Navigator.of(context).pop();
                  _openMediaSheet();
                },
              ),
              TaxActionTile(
                icon: Icons.report_outlined,
                title: 'Kullanıcıyı Raporla',
                destructive: true,
                onTap: () {
                  Navigator.of(context).pop();
                  _showSnack('Rapor ekranı arkadaş profilinden açılabilir');
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _openCallSheet({required bool video}) {
    showModalBottomSheet(
      context: context,
      showDragHandle: true,
      builder: (_) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 6, 16, 18),
          child: TaxSection(
            title: video ? 'Görüntülü Arama' : 'Sesli Arama',
            subtitle: widget.conversation.name,
            child: Column(
              children: [
                Wrap(
                  alignment: WrapAlignment.center,
                  spacing: 10,
                  runSpacing: 10,
                  children: const [
                    TaxBadge(
                      label: 'Echo cancellation',
                      icon: Icons.graphic_eq,
                    ),
                    TaxBadge(
                      label: 'Noise suppression',
                      icon: Icons.noise_control_off,
                    ),
                    TaxBadge(label: 'Auto gain', icon: Icons.tune),
                    TaxBadge(label: 'Low bandwidth', icon: Icons.network_check),
                  ],
                ),
                const SizedBox(height: 16),
                Row(
                  children: [
                    Expanded(
                      child: FilledButton.icon(
                        onPressed: () => _startCall(video),
                        icon: Icon(video ? Icons.videocam : Icons.call),
                        label: const Text('Başlat'),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Future<void> _openMediaSheet() async {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) =>
          _ConversationMediaSheet(conversationId: widget.conversation.id),
    );
  }

  Future<void> _startCall(bool video) async {
    final targetUserId = widget.conversation.otherUserId;
    if (targetUserId == null) {
      _showSnack('Aranacak kullanıcı bilgisi bulunamadı');
      return;
    }
    Navigator.of(context).pop();
    final socket = ref.read(socketServiceProvider);
    await socket.connect();
    late void Function(dynamic) handler;
    handler = (data) {
      final map = data is Map ? Map<String, dynamic>.from(data) : <String, dynamic>{};
      final callId = int.tryParse(map['callId']?.toString() ?? '');
      if (callId == null || !mounted) return;
      socket.off('call:initiated', handler);
      Navigator.of(context).push(MaterialPageRoute(
        builder: (_) => CallRoomScreen(
          video: video,
          callId: callId,
          isCaller: true,
          participantName: widget.conversation.name,
        ),
      ));
    };
    socket.on('call:initiated', handler);
    socket.emit('call:initiate', {
      'targetUserId': targetUserId,
      'callType': video ? 'video' : 'voice',
      'conversationId': widget.conversation.id,
    });
  }

  void _openComposerTools() {
    showDialog(
      context: context,
      builder: (_) => Dialog(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 420),
          child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const _ModalHeading(title: 'Mesaja ekle'),
              const SizedBox(height: 14),
              _ToolGrid(
                actions: [
                  _ToolAction(
                    Icons.attach_file,
                    'Dosya',
                    _pickAndSendFile,
                  ),
                  _ToolAction(
                    Icons.image_outlined,
                    'Görsel',
                    _pickAndSendImage,
                  ),
                  _ToolAction(
                    Icons.gif_box_outlined,
                    'GIF',
                    () => _openQuickSend('gif'),
                  ),
                  _ToolAction(
                    Icons.emoji_emotions_outlined,
                    'Emoji',
                    _openEmojiSheet,
                  ),
                  _ToolAction(
                    Icons.sticky_note_2_outlined,
                    'Sticker',
                    () => _openQuickSend('sticker'),
                  ),
                  _ToolAction(
                    Icons.mic_none,
                    'Sesli Mesaj',
                    _openVoiceRecorder,
                  ),
                  _ToolAction(Icons.poll_outlined, 'Anket', _openPollSheet),
                  _ToolAction(
                    Icons.location_on_outlined,
                    'Konum',
                    _shareLocation,
                  ),
                  _ToolAction(
                    Icons.event_outlined,
                    'Hatırlatıcı',
                    _createReminder,
                  ),
                ],
              ),
            ],
          )),
        ),
      ),
    );
  }

  Future<void> _pickAndSendFile() async {
    Navigator.of(context).pop();
    final file = await openFile();
    if (file == null) return;
    await ref.read(messageThreadProvider(widget.conversation.id).notifier)
        .uploadFile(file.path, name: file.name);
  }

  Future<void> _pickAndSendImage() async {
    Navigator.of(context).pop();
    final image = await ImagePicker().pickImage(
      source: ImageSource.gallery,
      imageQuality: 92,
    );
    if (image == null) return;
    await ref.read(messageThreadProvider(widget.conversation.id).notifier)
        .uploadFile(image.path, name: image.name);
  }

  Future<void> _shareLocation() async {
    Navigator.of(context).pop();
    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
    }
    if (permission == LocationPermission.denied ||
        permission == LocationPermission.deniedForever) {
      _showSnack('Konum izni verilmedi');
      return;
    }
    final position = await Geolocator.getCurrentPosition();
    final url = 'https://maps.google.com/?q=${position.latitude},${position.longitude}';
    await ref.read(messageThreadProvider(widget.conversation.id).notifier)
        .sendTyped(content: '📍 Konumum\n$url');
  }

  Future<void> _createReminder() async {
    Navigator.of(context).pop();
    final now = DateTime.now();
    final date = await showDatePicker(
      context: context,
      firstDate: now,
      lastDate: now.add(const Duration(days: 730)),
      initialDate: now,
    );
    if (date == null || !mounted) return;
    final time = await showTimePicker(context: context, initialTime: TimeOfDay.now());
    if (time == null) return;
    final reminder = DateTime(date.year, date.month, date.day, time.hour, time.minute);
    await ref.read(messageThreadProvider(widget.conversation.id).notifier)
        .sendTyped(content: '📅 Hatırlatıcı · ${DateFormat('dd.MM.yyyy HH:mm').format(reminder)}');
  }

  void _openEmojiSheet() {
    Navigator.of(context).pop();
    showDialog(
      context: context,
      builder: (_) => Dialog(child: _EmojiSheet(
        onSelected: (emoji) {
          _messageController.text += emoji;
          _messageController.selection = TextSelection.collapsed(
            offset: _messageController.text.length,
          );
          Navigator.of(context).pop();
        },
      )),
    );
  }

  void _openQuickSend(String type) {
    Navigator.of(context).pop();
    showDialog(
      context: context,
      builder: (_) => Dialog(
        child: _AssetPickerDialog(
          type: type,
          onSelected: (asset) async {
            Navigator.of(context).pop();
            await ref.read(messageThreadProvider(widget.conversation.id).notifier)
                .sendTyped(
                  content: asset['name']?.toString(),
                  messageType: type,
                  fileUrl: asset['url']?.toString(),
                );
          },
        ),
      ),
    );
  }

  void _openVoiceRecorder() {
    Navigator.of(context).pop();
    showDialog(
      context: context,
      barrierDismissible: false,
      builder: (_) => Dialog(
        child: _VoiceRecorderDialog(
          onRecorded: (path) async {
            Navigator.of(context).pop();
            await ref.read(messageThreadProvider(widget.conversation.id).notifier)
                .uploadFile(path, name: 'sesli-mesaj.m4a');
          },
        ),
      ),
    );
  }

  void _openPollSheet() {
    Navigator.of(context).pop();
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _PollSheet(
        onCreate: (question, options, allowMultiple) {
          ref
              .read(messageThreadProvider(widget.conversation.id).notifier)
              .createPoll(
                question: question,
                options: options,
                allowMultiple: allowMultiple,
              );
        },
      ),
    );
  }

  void _openMessageActions(ChatMessage message, bool isMine) {
    showModalBottomSheet(
      context: context,
      showDragHandle: true,
      builder: (_) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 18),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (isMine && !message.isDeleted)
                TaxActionTile(
                  icon: Icons.edit_outlined,
                  title: 'Mesajı Düzenle',
                  onTap: () {
                    Navigator.of(context).pop();
                    _openEditMessage(message);
                  },
                ),
              if (!message.isDeleted)
                TaxActionTile(
                  icon: message.isPinned
                      ? Icons.push_pin
                      : Icons.push_pin_outlined,
                  title: message.isPinned
                      ? 'Sabitlemeyi Kaldır'
                      : 'Mesajı Sabitle',
                  onTap: () {
                    Navigator.of(context).pop();
                    ref
                        .read(
                          messageThreadProvider(
                            widget.conversation.id,
                          ).notifier,
                        )
                        .togglePin(message);
                  },
                ),
              if (!message.isDeleted)
                TaxActionTile(
                  icon: message.isStarred ? Icons.star : Icons.star_border,
                  title: message.isStarred ? 'Yıldızı Kaldır' : 'Yıldızla',
                  onTap: () {
                    Navigator.of(context).pop();
                    ref
                        .read(
                          messageThreadProvider(
                            widget.conversation.id,
                          ).notifier,
                        )
                        .toggleStar(message);
                  },
                ),
              if (!message.isDeleted)
                TaxActionTile(
                  icon: Icons.ios_share_outlined,
                  title: 'Mesajı İlet',
                  onTap: () {
                    Navigator.of(context).pop();
                    _showSnack(
                      'İletilecek sohbeti sohbet listesinden seçebilirsiniz',
                    );
                  },
                ),
              if (!message.isDeleted)
                TaxActionTile(
                  icon: Icons.add_reaction_outlined,
                  title: 'Reaksiyon Ekle',
                  onTap: () {
                    Navigator.of(context).pop();
                    _openReactionSheet(message);
                  },
                ),
              if (message.isDeleted)
                TaxActionTile(
                  icon: Icons.undo,
                  title: 'Silmeyi Geri Al',
                  onTap: () {
                    Navigator.of(context).pop();
                    ref
                        .read(
                          messageThreadProvider(
                            widget.conversation.id,
                          ).notifier,
                        )
                        .undoDelete(message);
                  },
                ),
              if (isMine && !message.isDeleted)
                TaxActionTile(
                  icon: Icons.delete_outline,
                  title: 'Mesajı Sil',
                  destructive: true,
                  onTap: () {
                    Navigator.of(context).pop();
                    ref
                        .read(
                          messageThreadProvider(
                            widget.conversation.id,
                          ).notifier,
                        )
                        .deleteMessage(message);
                  },
                ),
            ],
          ),
        ),
      ),
    );
  }

  void _openEditMessage(ChatMessage message) {
    final controller = TextEditingController(text: message.content ?? '');
    showDialog(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Mesajı Düzenle'),
        content: TextField(
          controller: controller,
          maxLines: 5,
          autofocus: true,
          decoration: const InputDecoration(labelText: 'Mesaj'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Vazgeç'),
          ),
          FilledButton(
            onPressed: () {
              ref
                  .read(messageThreadProvider(widget.conversation.id).notifier)
                  .editMessage(message, controller.text.trim());
              Navigator.of(context).pop();
            },
            child: const Text('Kaydet'),
          ),
        ],
      ),
    );
  }

  void _openReactionSheet(ChatMessage message) {
    showModalBottomSheet(
      context: context,
      showDragHandle: true,
      builder: (_) => _EmojiSheet(
        onSelected: (emoji) {
          Navigator.of(context).pop();
          ref
              .read(messageThreadProvider(widget.conversation.id).notifier)
              .react(message, emoji);
        },
      ),
    );
  }
}

class _ChatHeader extends StatelessWidget {
  const _ChatHeader({
    required this.conversation,
    required this.searchOpen,
    required this.onBack,
    required this.onTitleTap,
    required this.onSearch,
    required this.onAudioCall,
    required this.onVideoCall,
    required this.onInfo,
  });

  final Conversation conversation;
  final bool searchOpen;
  final VoidCallback onBack;
  final VoidCallback? onTitleTap;
  final VoidCallback onSearch;
  final VoidCallback onAudioCall;
  final VoidCallback onVideoCall;
  final VoidCallback onInfo;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final subtitle = conversation.isGroup
        ? '${conversation.memberCount ?? 0} üye'
        : 'Çevrimiçi';

    return Container(
      padding: const EdgeInsets.fromLTRB(8, 8, 8, 10),
      decoration: BoxDecoration(
        color: colors.sidebar,
        border: Border(bottom: BorderSide(color: colors.border)),
      ),
      child: Row(
        children: [
          IconButton(
            tooltip: 'Geri',
            icon: const Icon(Icons.arrow_back),
            onPressed: onBack,
          ),
          Expanded(
            child: InkWell(
              onTap: onTitleTap,
              borderRadius: BorderRadius.circular(12),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
                child: Row(
                  children: [
                    TaxAvatar(
                      name: conversation.name,
                      avatarUrl: conversation.avatarUrl,
                      status: conversation.isGroup ? null : 'online',
                      radius: 22,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            conversation.name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            subtitle,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: colors.textMuted,
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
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
          _HeaderIconButton(
            tooltip: 'Mesajlarda ara',
            selected: searchOpen,
            icon: Icons.search,
            onPressed: onSearch,
          ),
          _HeaderIconButton(
            tooltip: 'Sesli arama',
            icon: Icons.call_outlined,
            onPressed: onAudioCall,
          ),
          _HeaderIconButton(
            tooltip: 'Görüntülü arama',
            icon: Icons.videocam_outlined,
            onPressed: onVideoCall,
          ),
          _HeaderIconButton(
            tooltip: 'Sohbet bilgisi',
            icon: Icons.info_outline,
            onPressed: onInfo,
          ),
        ],
      ),
    );
  }
}

class _HeaderIconButton extends StatelessWidget {
  const _HeaderIconButton({
    required this.tooltip,
    required this.icon,
    required this.onPressed,
    this.selected = false,
  });

  final String tooltip;
  final IconData icon;
  final VoidCallback onPressed;
  final bool selected;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return IconButton(
      tooltip: tooltip,
      visualDensity: VisualDensity.compact,
      color: selected ? colors.primary : colors.textMuted,
      icon: Icon(icon),
      onPressed: onPressed,
    );
  }
}

class _MessageBubble extends StatelessWidget {
  const _MessageBubble({
    required this.message,
    required this.isMine,
    required this.conversation,
    required this.preferences,
    required this.onLongPress,
    required this.onVote,
  });

  final ChatMessage message;
  final bool isMine;
  final Conversation conversation;
  final AppPreferences preferences;
  final VoidCallback onLongPress;
  final void Function(PollModel poll, List<int> optionIds) onVote;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final time = message.createdAt != null
        ? DateFormat(
            preferences.timeFormat == '12' ? 'h:mm a' : 'HH:mm',
          ).format(message.createdAt!.toLocal())
        : '';
    final bubbleColor = isMine ? colors.sent : colors.received;
    final textColor = isMine ? Colors.white : colors.text;
    final maxWidth =
        MediaQuery.of(context).size.width * preferences.messageMaxWidthFactor;

    return GestureDetector(
      onLongPress: onLongPress,
      child: Align(
        alignment: isMine ? Alignment.centerRight : Alignment.centerLeft,
        child: ConstrainedBox(
          constraints: BoxConstraints(maxWidth: maxWidth),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 5),
            child: Column(
              crossAxisAlignment: isMine
                  ? CrossAxisAlignment.end
                  : CrossAxisAlignment.start,
              children: [
                if (conversation.isGroup &&
                    !isMine &&
                    message.senderName != null)
                  Padding(
                    padding: const EdgeInsets.only(left: 6, bottom: 3),
                    child: Text(
                      message.senderName!,
                      style: TextStyle(
                        color: colors.primary,
                        fontSize: 12,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                Container(
                  padding: EdgeInsets.symmetric(
                    horizontal: preferences.compactMode ? 11 : 14,
                    vertical: preferences.compactMode ? 8 : 10,
                  ),
                  decoration: BoxDecoration(
                    color: message.isDeleted
                        ? colors.surfaceAlt
                        : preferences.bubbleStyle == 'flat'
                        ? Colors.transparent
                        : bubbleColor,
                    borderRadius: BorderRadius.circular(
                      preferences.bubbleRadius,
                    ),
                    border: Border.all(
                      color: preferences.bubbleStyle == 'flat'
                          ? bubbleColor
                          : Colors.transparent,
                    ),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (message.isDeleted)
                        Text(
                          'Mesaj silindi',
                          style: TextStyle(
                            color: colors.textMuted,
                            fontStyle: FontStyle.italic,
                          ),
                        )
                      else ...[
                        if (message.isPinned || message.isStarred)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 6),
                            child: Wrap(
                              spacing: 6,
                              children: [
                                if (message.isPinned)
                                  TaxBadge(
                                    label: 'Sabitlenmiş',
                                    icon: Icons.push_pin,
                                  ),
                                if (message.isStarred)
                                  TaxBadge(label: 'Yıldızlı', icon: Icons.star),
                              ],
                            ),
                          ),
                        if (message.content?.isNotEmpty == true)
                          _MessageContent(
                            content: message.content!,
                            textColor: textColor,
                            preferences: preferences,
                          ),
                        if (message.hasFile) ...[
                          if (message.content?.isNotEmpty == true)
                            const SizedBox(height: 8),
                          _MediaPreview(message: message, isMine: isMine),
                        ],
                        if (message.linkPreview != null) ...[
                          const SizedBox(height: 8),
                          _LinkPreviewCard(preview: message.linkPreview!),
                        ],
                        if (message.poll != null) ...[
                          const SizedBox(height: 8),
                          _PollCard(poll: message.poll!, onVote: onVote),
                        ],
                        if (message.reactions.isNotEmpty) ...[
                          const SizedBox(height: 8),
                          Wrap(
                            spacing: 5,
                            runSpacing: 5,
                            children: [
                              for (final reaction in message.reactions)
                                TaxBadge(
                                  label: '${reaction.emoji} ${reaction.count}',
                                ),
                            ],
                          ),
                        ],
                      ],
                      if (time.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                time,
                                style: TextStyle(
                                  fontSize: 11,
                                  color: message.isDeleted
                                      ? colors.textFaint
                                      : isMine
                                      ? Colors.white70
                                      : colors.textFaint,
                                ),
                              ),
                              if (message.isEdited) ...[
                                const SizedBox(width: 5),
                                Text(
                                  'düzenlendi',
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: isMine
                                        ? Colors.white70
                                        : colors.textFaint,
                                  ),
                                ),
                              ],
                              // Görüldü/iletildi göstergesi (yalnızca kendi mesajlarımız)
                              if (isMine && !message.isDeleted) ...[
                                const SizedBox(width: 5),
                                Icon(
                                  message.isRead
                                      ? Icons.done_all
                                      : Icons.done,
                                  size: 14,
                                  color: message.isRead
                                      ? const Color(0xFF7CC7FF)
                                      : Colors.white70,
                                ),
                              ],
                            ],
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
  }
}

class _MessageContent extends StatelessWidget {
  const _MessageContent({
    required this.content,
    required this.textColor,
    required this.preferences,
  });

  final String content;
  final Color textColor;
  final AppPreferences preferences;

  @override
  Widget build(BuildContext context) {
    final codePattern = RegExp(r'```(\w+)?\n([\s\S]*?)```');
    final matches = codePattern.allMatches(content).toList();
    if (matches.isEmpty) {
      return Text(
        content,
        style: TextStyle(
          color: textColor,
          height: preferences.lineHeight,
          fontSize: 15,
        ),
      );
    }

    final children = <Widget>[];
    var cursor = 0;
    for (final match in matches) {
      if (match.start > cursor) {
        final text = content.substring(cursor, match.start).trim();
        if (text.isNotEmpty) {
          children.add(Text(text, style: TextStyle(color: textColor)));
          children.add(const SizedBox(height: 8));
        }
      }
      children.add(
        _CodeBlock(
          language: match.group(1) ?? 'code',
          code: match.group(2) ?? '',
        ),
      );
      cursor = match.end;
    }
    if (cursor < content.length) {
      final text = content.substring(cursor).trim();
      if (text.isNotEmpty) {
        children.add(const SizedBox(height: 8));
        children.add(Text(text, style: TextStyle(color: textColor)));
      }
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: children,
    );
  }
}

class _CodeBlock extends StatelessWidget {
  const _CodeBlock({required this.language, required this.code});

  final String language;
  final String code;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Container(
      decoration: BoxDecoration(
        color: const Color(0xFF10131A),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: const Color(0xFF232837)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
            decoration: const BoxDecoration(
              color: Color(0xFF151924),
              borderRadius: BorderRadius.vertical(top: Radius.circular(10)),
            ),
            child: Text(
              language.toUpperCase(),
              style: TextStyle(
                color: _langColor(language, colors.primary),
                fontWeight: FontWeight.w900,
                fontSize: 11,
              ),
            ),
          ),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.all(10),
            child: Text(
              code,
              style: const TextStyle(
                color: Color(0xFFE6E6E6),
                fontFamily: 'monospace',
                height: 1.45,
                fontSize: 13,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

String _mediaUrl(String? value) {
  final raw = value?.trim() ?? '';
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  return raw.isEmpty ? '' : '${AppConfig.mediaBaseUrl}${raw.startsWith('/') ? raw : '/$raw'}';
}

class _MediaPreview extends StatelessWidget {
  const _MediaPreview({required this.message, required this.isMine});

  final ChatMessage message;
  final bool isMine;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final url = _mediaUrl(message.fileUrl);
    if (url.isNotEmpty && const ['image', 'gif', 'sticker'].contains(message.messageType)) {
      return ClipRRect(
        borderRadius: BorderRadius.circular(12),
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxWidth: message.messageType == 'sticker' ? 150 : 260,
            maxHeight: message.messageType == 'sticker' ? 150 : 260,
          ),
          child: Image.network(url, fit: BoxFit.contain),
        ),
      );
    }
    if (url.isNotEmpty && message.messageType == 'audio') {
      return _AudioMessagePlayer(url: url, isMine: isMine);
    }
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: colors.surface.withValues(alpha: isMine ? 0.18 : 1),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: colors.border),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(
            _fileIcon(message.messageType),
            color: isMine ? Colors.white : colors.primary,
          ),
          const SizedBox(width: 8),
          Flexible(
            child: Text(
              message.fileName ?? message.messageType,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(color: isMine ? Colors.white : colors.text),
            ),
          ),
        ],
      ),
    );
  }
}

class _AudioMessagePlayer extends StatefulWidget {
  const _AudioMessagePlayer({required this.url, required this.isMine});
  final String url;
  final bool isMine;

  @override
  State<_AudioMessagePlayer> createState() => _AudioMessagePlayerState();
}

class _AudioMessagePlayerState extends State<_AudioMessagePlayer> {
  final AudioPlayer _player = AudioPlayer();

  @override
  void initState() {
    super.initState();
    _player.setUrl(widget.url).catchError((_) => null);
  }

  @override
  void dispose() {
    _player.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Container(
      width: 230,
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(
        color: colors.surface.withValues(alpha: widget.isMine ? .18 : 1),
        border: Border.all(color: colors.border),
        borderRadius: BorderRadius.circular(14),
      ),
      child: StreamBuilder<PlayerState>(
        stream: _player.playerStateStream,
        builder: (_, snapshot) {
          final playing = snapshot.data?.playing == true;
          return Row(children: [
            IconButton.filledTonal(
              onPressed: () => playing ? _player.pause() : _player.play(),
              icon: Icon(playing ? Icons.pause : Icons.play_arrow),
            ),
            const SizedBox(width: 8),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Sesli mesaj', style: TextStyle(fontWeight: FontWeight.w800)),
              const SizedBox(height: 5),
              Row(
                children: List.generate(
                  14,
                  (i) => Expanded(
                    child: Container(
                      height: 4.0 + (i % 5) * 2.0,
                      margin: const EdgeInsets.symmetric(horizontal: 1),
                      decoration: BoxDecoration(
                        color: colors.textMuted.withValues(alpha: .55),
                        borderRadius: BorderRadius.circular(2),
                      ),
                    ),
                  ),
                ),
              ),
            ])),
          ]);
        },
      ),
    );
  }
}

class _LinkPreviewCard extends StatelessWidget {
  const _LinkPreviewCard({required this.preview});

  final LinkPreview preview;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: preview.safe
              ? colors.border
              : colors.error.withValues(alpha: 0.5),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            preview.domain ?? preview.url ?? 'Bağlantı',
            style: TextStyle(color: colors.textFaint, fontSize: 11),
          ),
          if (preview.title != null) ...[
            const SizedBox(height: 3),
            Text(
              preview.title!,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(color: colors.text, fontWeight: FontWeight.w800),
            ),
          ],
          if (!preview.safe) ...[
            const SizedBox(height: 6),
            TaxBadge(label: 'Zararlı link uyarısı', color: colors.error),
          ],
        ],
      ),
    );
  }
}

class _PollCard extends StatefulWidget {
  const _PollCard({required this.poll, required this.onVote});

  final PollModel poll;
  final void Function(PollModel poll, List<int> optionIds) onVote;

  @override
  State<_PollCard> createState() => _PollCardState();
}

class _PollCardState extends State<_PollCard> {
  final Set<int> _selected = {};

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final total = widget.poll.options.fold<int>(
      0,
      (sum, item) => sum + item.voteCount,
    );
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: colors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            widget.poll.question,
            style: TextStyle(color: colors.text, fontWeight: FontWeight.w900),
          ),
          const SizedBox(height: 10),
          for (final option in widget.poll.options)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: InkWell(
                onTap: () {
                  if (widget.poll.allowMultiple) {
                    setState(() {
                      if (_selected.contains(option.id)) {
                        _selected.remove(option.id);
                      } else {
                        _selected.add(option.id);
                      }
                    });
                  } else {
                    widget.onVote(widget.poll, [option.id]);
                  }
                },
                child: Container(
                  padding: const EdgeInsets.all(9),
                  decoration: BoxDecoration(
                    color: option.voted || _selected.contains(option.id)
                        ? colors.primary.withValues(alpha: 0.14)
                        : colors.surfaceAlt,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(
                      color: option.voted || _selected.contains(option.id)
                          ? colors.primary
                          : colors.border,
                    ),
                  ),
                  child: Row(
                    children: [
                      Expanded(child: Text(option.text)),
                      Text('${option.voteCount}'),
                    ],
                  ),
                ),
              ),
            ),
          if (widget.poll.allowMultiple)
            Align(
              alignment: Alignment.centerRight,
              child: FilledButton(
                onPressed: _selected.isEmpty
                    ? null
                    : () => widget.onVote(widget.poll, _selected.toList()),
                child: const Text('Oy Ver'),
              ),
            ),
          Text(
            '$total oy',
            style: TextStyle(color: colors.textFaint, fontSize: 11),
          ),
        ],
      ),
    );
  }
}

class _MessageComposer extends StatelessWidget {
  const _MessageComposer({
    required this.controller,
    required this.onSend,
    required this.onOpenTools,
    required this.sending,
  });

  final TextEditingController controller;
  final VoidCallback onSend;
  final VoidCallback onOpenTools;
  final bool sending;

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
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            IconButton(
              tooltip: 'Ekle',
              icon: const Icon(Icons.add_circle_outline),
              color: colors.textMuted,
              onPressed: onOpenTools,
            ),
            Expanded(
              child: Container(
                constraints: const BoxConstraints(minHeight: 46),
                decoration: BoxDecoration(
                  color: colors.surfaceAlt,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: colors.border),
                ),
                child: TextField(
                  controller: controller,
                  minLines: 1,
                  maxLines: 5,
                  textInputAction: TextInputAction.newline,
                  decoration: InputDecoration(
                    hintText: 'Mesaj yaz...',
                    isDense: true,
                    filled: false,
                    border: InputBorder.none,
                    enabledBorder: InputBorder.none,
                    focusedBorder: InputBorder.none,
                    contentPadding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 13,
                    ),
                    hintStyle: TextStyle(color: colors.textFaint),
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
                onPressed: sending ? null : onSend,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ModalHeading extends StatelessWidget {
  const _ModalHeading({required this.title, this.subtitle});
  final String title;
  final String? subtitle;

  @override
  Widget build(BuildContext context) => Row(
    children: [
      Expanded(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900)),
            if (subtitle != null) Text(subtitle!, style: TextStyle(color: context.colors.textMuted, fontSize: 12)),
          ],
        ),
      ),
      IconButton(onPressed: () => Navigator.of(context).pop(), icon: const Icon(Icons.close)),
    ],
  );
}

class _AssetPickerDialog extends ConsumerStatefulWidget {
  const _AssetPickerDialog({required this.type, required this.onSelected});
  final String type;
  final ValueChanged<Map<String, dynamic>> onSelected;

  @override
  ConsumerState<_AssetPickerDialog> createState() => _AssetPickerDialogState();
}

class _AssetPickerDialogState extends ConsumerState<_AssetPickerDialog> {
  final _search = TextEditingController();
  List<Map<String, dynamic>> _items = [];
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

  Future<void> _load([String query = '']) async {
    setState(() => _loading = true);
    try {
      if (widget.type == 'gif') {
        final path = query.trim().isEmpty ? 'trending' : 'search';
        final response = await Dio().get(
          'https://api.giphy.com/v1/gifs/$path',
          queryParameters: {
            'api_key': 'GlVGYHkr3WSBnllca54iNt0yFbjz7L65',
            'limit': 30,
            'rating': 'pg-13',
            if (query.trim().isNotEmpty) 'q': query.trim(),
          },
        );
        final data = (response.data['data'] as List? ?? const []);
        _items = data.whereType<Map>().map((raw) {
          final item = Map<String, dynamic>.from(raw);
          final images = item['images'] as Map? ?? const {};
          final preview = images['fixed_width_small'] as Map? ?? images['fixed_width'] as Map? ?? const {};
          final original = images['original'] as Map? ?? preview;
          return {
            'name': item['title']?.toString() ?? 'GIF',
            'preview': preview['url']?.toString() ?? '',
            'url': original['url']?.toString() ?? preview['url']?.toString() ?? '',
          };
        }).where((item) => item['url'].toString().isNotEmpty).toList();
      } else {
        final assets = await ref.read(chatRepositoryProvider).fetchInteractionAssets();
        final stickers = assets['stickers'] as List? ?? const [];
        _items = stickers.whereType<Map>().map((raw) {
          final item = Map<String, dynamic>.from(raw);
          return {
            'name': item['name']?.toString() ?? 'Sticker',
            'preview': item['imageUrl']?.toString() ?? '',
            'url': item['imageUrl']?.toString() ?? '',
          };
        }).where((item) => item['url'].toString().isNotEmpty).toList();
      }
    } catch (_) {
      _items = [];
    }
    if (mounted) setState(() => _loading = false);
  }

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 420,
      height: 520,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          children: [
            _ModalHeading(title: widget.type == 'gif' ? 'GIF seç' : 'Sticker seç'),
            if (widget.type == 'gif') ...[
              const SizedBox(height: 8),
              TextField(
                controller: _search,
                decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'GIF ara...'),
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
                          gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                            crossAxisCount: 3,
                            mainAxisSpacing: 8,
                            crossAxisSpacing: 8,
                          ),
                          itemCount: _items.length,
                          itemBuilder: (_, index) {
                            final item = _items[index];
                            return InkWell(
                              onTap: () => widget.onSelected(item),
                              borderRadius: BorderRadius.circular(12),
                              child: DecoratedBox(
                                decoration: BoxDecoration(
                                  color: context.colors.surfaceAlt,
                                  border: Border.all(color: context.colors.border),
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: ClipRRect(
                                  borderRadius: BorderRadius.circular(11),
                                  child: Image.network(_mediaUrl(item['preview']?.toString()), fit: BoxFit.cover),
                                ),
                              ),
                            );
                          },
                        ),
            ),
          ],
        ),
      ),
    );
  }
}

class _VoiceRecorderDialog extends StatefulWidget {
  const _VoiceRecorderDialog({required this.onRecorded});
  final ValueChanged<String> onRecorded;

  @override
  State<_VoiceRecorderDialog> createState() => _VoiceRecorderDialogState();
}

class _VoiceRecorderDialogState extends State<_VoiceRecorderDialog> {
  final AudioRecorder _recorder = AudioRecorder();
  bool _recording = false;

  Future<void> _toggle() async {
    if (_recording) {
      final path = await _recorder.stop();
      if (path != null) widget.onRecorded(path);
      return;
    }
    if (!await _recorder.hasPermission()) return;
    final directory = await getTemporaryDirectory();
    final path = '${directory.path}/voice-${DateTime.now().millisecondsSinceEpoch}.m4a';
    await _recorder.start(const RecordConfig(encoder: AudioEncoder.aacLc), path: path);
    if (mounted) setState(() => _recording = true);
  }

  @override
  void dispose() {
    _recorder.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.all(20),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        const _ModalHeading(title: 'Sesli mesaj'),
        const SizedBox(height: 22),
        Icon(_recording ? Icons.graphic_eq : Icons.mic_none, size: 54, color: _recording ? context.colors.error : context.colors.primary),
        const SizedBox(height: 12),
        Text(_recording ? 'Kayıt devam ediyor' : 'Kaydı başlatmaya hazır'),
        const SizedBox(height: 18),
        FilledButton.icon(
          onPressed: _toggle,
          icon: Icon(_recording ? Icons.stop : Icons.mic),
          label: Text(_recording ? 'Durdur ve Gönder' : 'Kaydı Başlat'),
        ),
      ],
    ),
  );
}

class _ToolAction {
  const _ToolAction(this.icon, this.label, this.onTap);
  final IconData icon;
  final String label;
  final VoidCallback onTap;
}

class _ToolGrid extends StatelessWidget {
  const _ToolGrid({required this.actions});

  final List<_ToolAction> actions;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return GridView.count(
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      crossAxisCount: 3,
      mainAxisSpacing: 10,
      crossAxisSpacing: 10,
      childAspectRatio: 1.12,
      children: [
        for (final action in actions)
          InkWell(
            onTap: action.onTap,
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
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

class _EmojiSheet extends StatelessWidget {
  const _EmojiSheet({required this.onSelected});

  final ValueChanged<String> onSelected;

  @override
  Widget build(BuildContext context) {
    const emojis = [
      '😀','😃','😄','😁','😅','😂','🤣','😊','😇','🙂','🙃','😉','😍','🥰','😘','😋','😜','🤪','🤗','🤭','🤫','🤔','😐','🙄','😬','😔','😴','🤒','🥳','😎','🤓','🧐','😕','😮','😳','🥺','😢','😭','😱','😤','😡','🤬','😈','💀','🤡','👻','👽','🤖','👋','✋','👌','✌️','🤞','🤟','🤘','🤙','👉','👈','👍','👎','✊','👊','👏','🙌','🙏','💪','👀','🧠','🫶','🐶','🐱','🐭','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐸','🐵','🐧','🐦','🦄','🐝','🦋','🐢','🐙','🐬','🦈','🍎','🍋','🍉','🍇','🍓','🍒','🍑','🥑','🍕','🍔','🍟','🌮','🍣','🍰','🎂','🍪','☕','🍺','❤️','🧡','💛','💚','💙','💜','🖤','🤍','💔','💕','💯','✅','❌','⚠️','❓','‼️','🔥','✨','⭐','🎉','🎯','🚀','⚡','💬','🔔','🇹🇷','🏳️‍🌈',
    ];
    return SizedBox(
      width: 420,
      height: 520,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(children: [
          const _ModalHeading(title: 'Emoji seç'),
          const SizedBox(height: 8),
          Expanded(child: GridView.builder(
            gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 7),
            itemCount: emojis.length,
            itemBuilder: (_, index) => InkWell(
              onTap: () => onSelected(emojis[index]),
              borderRadius: BorderRadius.circular(10),
              child: Center(child: Text(emojis[index], style: const TextStyle(fontSize: 27))),
            ),
          )),
        ]),
      ),
    );
  }
}

class _PollSheet extends StatefulWidget {
  const _PollSheet({required this.onCreate});

  final void Function(String question, List<String> options, bool allowMultiple)
  onCreate;

  @override
  State<_PollSheet> createState() => _PollSheetState();
}

class _PollSheetState extends State<_PollSheet> {
  final _questionController = TextEditingController();
  final _options = [TextEditingController(), TextEditingController()];
  bool _allowMultiple = false;

  @override
  void dispose() {
    _questionController.dispose();
    for (final controller in _options) {
      controller.dispose();
    }
    super.dispose();
  }

  void _create() {
    final question = _questionController.text.trim();
    final options = _options
        .map((controller) => controller.text.trim())
        .where((value) => value.isNotEmpty)
        .toList();
    if (question.isEmpty || options.length < 2) return;
    widget.onCreate(question, options, _allowMultiple);
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(
        left: 16,
        right: 16,
        top: 4,
        bottom: MediaQuery.of(context).viewInsets.bottom + 18,
      ),
      child: SingleChildScrollView(
        child: TaxSection(
          title: 'Anket Oluştur',
          subtitle: 'Seçenek ekle ve çoklu seçim ayarını belirle.',
          child: Column(
            children: [
              TextField(
                controller: _questionController,
                decoration: const InputDecoration(labelText: 'Soru'),
              ),
              const SizedBox(height: 12),
              for (var index = 0; index < _options.length; index++) ...[
                TextField(
                  controller: _options[index],
                  decoration: InputDecoration(
                    labelText: 'Seçenek ${index + 1}',
                  ),
                ),
                const SizedBox(height: 10),
              ],
              OutlinedButton.icon(
                onPressed: () =>
                    setState(() => _options.add(TextEditingController())),
                icon: const Icon(Icons.add),
                label: const Text('Seçenek Ekle'),
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Çoklu seçim'),
                value: _allowMultiple,
                onChanged: (value) => setState(() => _allowMultiple = value),
              ),
              FilledButton(onPressed: _create, child: const Text('Oluştur')),
            ],
          ),
        ),
      ),
    );
  }
}

class _ConversationMediaSheet extends ConsumerWidget {
  const _ConversationMediaSheet({required this.conversationId});

  final int conversationId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return FutureBuilder<List<Map<String, dynamic>>>(
      future: ref
          .read(chatRepositoryProvider)
          .fetchConversationMedia(conversationId),
      builder: (context, snapshot) {
        final items = snapshot.data ?? const [];
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 18),
            child: TaxSection(
              title: 'Medya, Dosyalar ve Linkler',
              subtitle: '${items.length} öğe',
              child: snapshot.connectionState == ConnectionState.waiting
                  ? const Center(child: CircularProgressIndicator())
                  : items.isEmpty
                  ? const Text('Henüz medya yok')
                  : Column(
                      children: [
                        for (final item in items.take(20))
                          ListTile(
                            contentPadding: EdgeInsets.zero,
                            leading: const Icon(
                              Icons.insert_drive_file_outlined,
                            ),
                            title: Text(
                              (item['fileName'] ??
                                      item['file_name'] ??
                                      item['url'] ??
                                      'Öğe')
                                  .toString(),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                      ],
                    ),
            ),
          ),
        );
      },
    );
  }
}

IconData _fileIcon(String type) {
  switch (type) {
    case 'image':
      return Icons.image_outlined;
    case 'video':
      return Icons.videocam_outlined;
    case 'audio':
      return Icons.audiotrack_outlined;
    default:
      return Icons.insert_drive_file_outlined;
  }
}

Color _langColor(String language, Color fallback) {
  switch (language.toLowerCase()) {
    case 'js':
    case 'javascript':
      return const Color(0xFFF1E05A);
    case 'ts':
    case 'typescript':
      return const Color(0xFF2B7489);
    case 'py':
    case 'python':
      return const Color(0xFF3572A5);
    case 'html':
      return const Color(0xFFE34C26);
    case 'css':
      return const Color(0xFF563D7C);
    case 'json':
      return const Color(0xFF6CC644);
    case 'sql':
      return const Color(0xFF336791);
    case 'bash':
    case 'sh':
      return const Color(0xFF89E051);
    default:
      return fallback;
  }
}
