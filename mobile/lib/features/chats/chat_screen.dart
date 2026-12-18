import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:intl/intl.dart';

import '../../core/app_nav.dart';
import '../../core/app_preferences.dart';
import '../../core/message_text.dart';
import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import 'chat_models.dart';
import 'chat_providers.dart';
import 'chat_repository.dart';
import 'composer_widgets.dart';
import 'group_info_screen.dart';
import 'message_thread_controller.dart';
import 'share_cards.dart';
import '../calls/call_room_screen.dart';
import '../profile/full_profile_screen.dart';
import '../profile/mini_profile.dart';
import '../profile/profile_actions.dart';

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
  final _attachments = PendingAttachments();
  bool _submitting = false;
  late final MessageThreadController _thread;
  bool _searchOpen = false;
  List<ChatMessage> _searchResults = [];
  bool _searching = false;
  bool _initialScrollDone = false;

  @override
  void initState() {
    super.initState();
    _thread = ref.read(messageThreadProvider(widget.conversation.id).notifier);
    Future.microtask(() {
      _thread
        ..bindSocket()
        ..loadInitial();
    });
  }

  @override
  void dispose() {
    _thread.unbindSocket();
    // Liste yenilenirken bu ekranın ref'i artık kullanılamaz.
    Future.microtask(() => appContainer.invalidate(chatListProvider));
    _attachments.dispose();
    _messageController.dispose();
    _searchController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final text = _messageController.text.trim();
    if (_submitting || (text.isEmpty && _attachments.isEmpty)) return;

    if (text.startsWith('/') && _attachments.isEmpty) {
      _messageController.clear();
      await _runAdminCommand(text);
      return;
    }

    // Önce metin, sonra bekleyen dosyalar sırayla gider.
    setState(() => _submitting = true);
    final files = _attachments.take();
    _messageController.clear();
    if (text.isNotEmpty && !await _thread.sendMessage(text) && mounted) {
      _messageController.text = text;
    }
    final failed = <PendingAttachment>[];
    for (final file in files) {
      if (!await _thread.uploadFile(file.path, name: file.name)) {
        failed.add(file);
      }
    }
    if (!mounted) return;
    if (failed.isNotEmpty) _attachments.add(failed);
    setState(() => _submitting = false);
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

  // Yeni eklenen mesajın yüksekliği ancak sonraki karede belli olur.
  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_scrollController.hasClients) return;
      _scrollController.animateTo(
        _scrollController.position.maxScrollExtent,
        duration: const Duration(milliseconds: 250),
        curve: Curves.easeOut,
      );
    });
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
                    .read(
                      messageThreadProvider(widget.conversation.id).notifier,
                    )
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
              onTitleTap: widget.conversation.isGroup
                  ? _openGroupInfo
                  : () => showMiniProfile(widget.conversation.otherUserId ?? 0),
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
            ChatComposer(
              controller: _messageController,
              attachments: _attachments,
              onSend: _send,
              onOpenTools: _openComposerTools,
              onEmoji: _openEmojiSheet,
              sending: threadState.sending || _submitting,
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
                      messagePreview(message.content) ??
                          message.fileName ??
                          'Mesaj',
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
              if (widget.conversation.otherUserId != null)
                TaxActionTile(
                  icon: Icons.person_outline,
                  title: 'Profili görüntüle',
                  onTap: () {
                    Navigator.of(context).pop();
                    openFullProfile(widget.conversation.otherUserId!);
                  },
                ),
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
                  showReportUserSheet(
                    widget.conversation.otherUserId ?? 0,
                    widget.conversation.name,
                  );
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
    await startUserCall(
      targetUserId: targetUserId,
      conversationId: widget.conversation.id,
      name: widget.conversation.name,
      avatarUrl: widget.conversation.avatarUrl,
      video: video,
    );
  }

  void _openComposerTools() {
    showComposerTools(context, [
      ToolAction(Icons.attach_file, 'Dosya', _attachments.pickFiles),
      ToolAction(Icons.image_outlined, 'Görsel', _attachments.pickImages),
      ToolAction(Icons.photo_camera_outlined, 'Kamera', _attachments.takePhoto),
      ToolAction(Icons.gif_box_outlined, 'GIF', () => _openQuickSend('gif')),
      ToolAction(
        Icons.sticky_note_2_outlined,
        'Çıkartma',
        () => _openQuickSend('sticker'),
      ),
      ToolAction(Icons.mic_none, 'Sesli mesaj', _openVoiceRecorder),
      ToolAction(Icons.poll_outlined, 'Anket', _openPollSheet),
      ToolAction(Icons.location_on_outlined, 'Konum', _shareLocation),
      ToolAction(Icons.event_outlined, 'Hatırlatıcı', _createReminder),
    ]);
  }

  Future<void> _shareLocation() async {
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
    final url =
        'https://maps.google.com/?q=${position.latitude},${position.longitude}';
    await ref
        .read(messageThreadProvider(widget.conversation.id).notifier)
        .sendTyped(content: '📍 Konumum\n$url');
  }

  Future<void> _createReminder() async {
    final now = DateTime.now();
    final date = await showDatePicker(
      context: context,
      firstDate: now,
      lastDate: now.add(const Duration(days: 730)),
      initialDate: now,
    );
    if (date == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.now(),
    );
    if (time == null) return;
    final reminder = DateTime(
      date.year,
      date.month,
      date.day,
      time.hour,
      time.minute,
    );
    await ref
        .read(messageThreadProvider(widget.conversation.id).notifier)
        .sendTyped(
          content:
              '📅 Hatırlatıcı · ${DateFormat('dd.MM.yyyy HH:mm').format(reminder)}',
        );
  }

  Future<void> _openEmojiSheet() async {
    final emoji = await pickEmoji(context);
    if (emoji != null && mounted) insertText(_messageController, emoji);
  }

  Future<void> _openQuickSend(String type) async {
    final asset = await pickExpression(context, type);
    if (asset == null) return;
    await _thread.sendTyped(
      content: asset['name'],
      messageType: type,
      fileUrl: asset['url'],
    );
  }

  Future<void> _openVoiceRecorder() async {
    final note = await recordVoiceNote(context);
    if (note == null) return;
    await _thread.uploadFile(note.path, name: note.name);
    if (mounted) _scrollToBottom();
  }

  void _openPollSheet() {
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
              if (isMine &&
                  !message.isDeleted &&
                  parseShare(message.content) == null)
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

  Future<void> _openReactionSheet(ChatMessage message) async {
    final emoji = await pickEmoji(context);
    if (emoji != null) await _thread.react(message, emoji);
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
        : formatStatus(conversation.otherUserStatus);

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
                      status: conversation.isGroup
                          ? null
                          : conversation.otherUserStatus ?? 'offline',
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
    final share = message.isDeleted ? null : parseShare(message.content);
    // Kişi ve grup kartları balonsuz çizilir.
    final isCard = isProfileShare(share);
    final bubbleColor = isCard
        ? Colors.transparent
        : isMine
        ? colors.sent
        : colors.received;
    final textColor = isMine ? Colors.white : colors.text;
    final metaColor = isMine && !isCard ? Colors.white70 : colors.textFaint;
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
                    child: GestureDetector(
                      onTap: () => showMiniProfile(message.senderId),
                      child: Text(
                        message.senderName!,
                        style: TextStyle(
                          color: colors.primary,
                          fontSize: 12,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                  ),
                Container(
                  padding: isCard
                      ? EdgeInsets.zero
                      : EdgeInsets.symmetric(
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
                    crossAxisAlignment: isCard
                        ? CrossAxisAlignment.end
                        : CrossAxisAlignment.start,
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
                        if (isCard)
                          SharedProfileCard(share!)
                        else if (message.content?.isNotEmpty == true)
                          _MessageContent(
                            content: messageText(message.content!),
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
                                      : metaColor,
                                ),
                              ),
                              if (message.isEdited) ...[
                                const SizedBox(width: 5),
                                Text(
                                  'düzenlendi',
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: metaColor,
                                  ),
                                ),
                              ],
                              // Görüldü/iletildi göstergesi (yalnızca kendi mesajlarımız)
                              if (isMine && !message.isDeleted) ...[
                                const SizedBox(width: 5),
                                Icon(
                                  message.isRead ? Icons.done_all : Icons.done,
                                  size: 14,
                                  color: message.isRead
                                      ? const Color(0xFF7CC7FF)
                                      : metaColor,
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
      return MessageText(
        content,
        linkColor: textColor,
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

class _MediaPreview extends StatelessWidget {
  const _MediaPreview({required this.message, required this.isMine});

  final ChatMessage message;
  final bool isMine;

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final url = mediaUrl(message.fileUrl);
    final type = message.messageType;
    if (url.isNotEmpty && const ['image', 'gif', 'sticker'].contains(type)) {
      return MessageImage(url: url, sticker: type == 'sticker');
    }
    final foreground = isMine ? Colors.white : null;
    final background = isMine
        ? Colors.black.withValues(alpha: 0.18)
        : colors.surface;
    if (url.isNotEmpty && type == 'audio') {
      return AudioMessagePlayer(
        key: ValueKey(url),
        url: url,
        foreground: foreground,
        background: background,
      );
    }
    return FileMessageCard(
      name: message.fileName ?? type,
      size: message.fileSize ?? 0,
      icon: _fileIcon(type),
      foreground: foreground,
      background: background,
      onTap: () => openMedia(url),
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
