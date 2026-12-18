import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'chat_models.dart';
import 'chat_repository.dart';
import '../../core/socket_service.dart';
import '../users/user_repository.dart';

class MessageThreadState {
  MessageThreadState({
    required this.messages,
    required this.loading,
    required this.sending,
    required this.hasMore,
    this.errorMessage,
  });

  final List<ChatMessage> messages;
  final bool loading;
  final bool sending;
  final bool hasMore;
  final String? errorMessage;

  MessageThreadState copyWith({
    List<ChatMessage>? messages,
    bool? loading,
    bool? sending,
    bool? hasMore,
    String? errorMessage,
  }) {
    return MessageThreadState(
      messages: messages ?? this.messages,
      loading: loading ?? this.loading,
      sending: sending ?? this.sending,
      hasMore: hasMore ?? this.hasMore,
      errorMessage: errorMessage,
    );
  }

  factory MessageThreadState.initial() => MessageThreadState(
    messages: const [],
    loading: false,
    sending: false,
    hasMore: true,
  );
}

class MessageThreadController extends StateNotifier<MessageThreadState> {
  MessageThreadController(this._repository, this._socket, this.conversationId)
    : super(MessageThreadState.initial());

  final ChatRepository _repository;
  final SocketService _socket;
  final int conversationId;

  bool _isThisConversation(dynamic id) => '$id' == '$conversationId';

  ChatMessage? _messageFromPayload(dynamic payload) {
    if (payload is! Map) return null;
    return ChatMessage.fromJson(Map<String, dynamic>.from(payload));
  }

  void _appendMessage(ChatMessage message) {
    if (state.messages.any((item) => item.id == message.id)) {
      state = state.copyWith(sending: false);
      return;
    }

    final updated = List<ChatMessage>.from(state.messages)..add(message);
    state = state.copyWith(messages: updated, sending: false);
    unawaited(_markMessagesAsRead([message]));
  }

  Future<void> _markMessagesAsRead(List<ChatMessage> messages) async {
    try {
      await _repository.markAsRead(
        conversationId,
        messages.map((message) => message.id),
      );
    } catch (_) {
      // Reading state should never block the chat screen.
    }
  }

  late final void Function(dynamic) _messageNewHandler = (data) {
    if (data is! Map) return;
    if (!_isThisConversation(data['conversationId'])) return;
    final message = _messageFromPayload(data['message']);
    if (message == null) return;
    if (message.isDeleted) return;
    _appendMessage(message);
  };

  late final void Function(dynamic) _messageSentHandler = (data) {
    if (data is! Map) return;
    if (!_isThisConversation(data['conversationId'])) return;
    final message = _messageFromPayload(data['message']);
    if (message == null) return;
    _appendMessage(message);
  };

  late final void Function(dynamic) _socketErrorHandler = (data) {
    final message = data is Map && data['message'] is String
        ? data['message'] as String
        : 'Mesaj gönderilemedi';
    state = state.copyWith(sending: false, errorMessage: message);
  };

  late final void Function(dynamic) _messageEditedHandler = (data) {
    if (data is! Map) return;
    final messageId = data['messageId'];
    if (messageId == null) return;
    final updated = state.messages.map((msg) {
      if ('${msg.id}' == '$messageId') {
        return msg.copyWith(
          content: data['content']?.toString() ?? msg.content,
          updatedAt: DateTime.now(),
          isEdited: true,
        );
      }
      return msg;
    }).toList();
    state = state.copyWith(messages: updated);
  };

  late final void Function(dynamic) _messageDeletedHandler = (data) {
    if (data is! Map) return;
    if (!_isThisConversation(data['conversationId'])) return;
    final messageId = data['messageId'];
    if (messageId == null) return;
    final updated = state.messages.map((msg) {
      if ('${msg.id}' != '$messageId') return msg;
      return msg.copyWith(isDeleted: true);
    }).toList();
    state = state.copyWith(messages: updated);
  };

  // Çoklu cihaz / karşı taraf: mesajlarımız okunduğunda "görüldü" işaretle.
  late final void Function(dynamic) _messageReadHandler = (data) {
    if (data is! Map) return;
    if (!_isThisConversation(data['conversationId'])) return;
    final ids = data['messageIds'];
    if (ids is! List) return;
    final idSet = ids.map((e) => '$e').toSet();
    final updated = state.messages.map((msg) {
      if (msg.isRead || !idSet.contains('${msg.id}')) return msg;
      return msg.copyWith(isRead: true);
    }).toList();
    state = state.copyWith(messages: updated);
  };

  // Yeniden bağlanınca sohbet odasına tekrar girilir ve kaçan mesajlar alınır.
  void _connectHandler(dynamic _) {
    _socket.emit('conversation:join', conversationId);
    unawaited(loadInitial());
  }

  void bindSocket() {
    _socket.emit('conversation:join', conversationId);
    _socket.on('connect', _connectHandler);
    _socket.on('message:new', _messageNewHandler);
    _socket.on('message:sent', _messageSentHandler);
    _socket.on('message:edited', _messageEditedHandler);
    _socket.on('message:deleted', _messageDeletedHandler);
    _socket.on('message:read', _messageReadHandler);
    _socket.on('error', _socketErrorHandler);
  }

  void unbindSocket() {
    _socket.emit('conversation:leave', conversationId);
    _socket.off('connect', _connectHandler);
    _socket.off('message:new', _messageNewHandler);
    _socket.off('message:sent', _messageSentHandler);
    _socket.off('message:edited', _messageEditedHandler);
    _socket.off('message:deleted', _messageDeletedHandler);
    _socket.off('message:read', _messageReadHandler);
    _socket.off('error', _socketErrorHandler);
  }

  Future<void> loadInitial() async {
    if (state.loading) return;
    state = state.copyWith(loading: true, errorMessage: null);
    try {
      final messages = await _repository.fetchMessages(conversationId);
      state = state.copyWith(
        messages: messages,
        loading: false,
        hasMore: messages.length >= 50,
      );
      unawaited(_markMessagesAsRead(messages));
    } catch (error) {
      state = state.copyWith(loading: false, errorMessage: error.toString());
    }
  }

  Future<void> loadMore() async {
    if (state.loading || !state.hasMore || state.messages.isEmpty) return;
    state = state.copyWith(loading: true, errorMessage: null);
    try {
      final oldestId = state.messages.first.id;
      final older = await _repository.fetchMessages(
        conversationId,
        before: oldestId,
      );
      state = state.copyWith(
        messages: [...older, ...state.messages],
        loading: false,
        hasMore: older.length >= 50,
      );
    } catch (error) {
      state = state.copyWith(loading: false, errorMessage: error.toString());
    }
  }

  Future<bool> sendMessage(String content) async {
    final text = content.trim();
    if (state.sending || text.isEmpty) return false;

    state = state.copyWith(sending: true, errorMessage: null);
    try {
      if (_socket.isConnected) {
        _socket.emit('message:send', {
          'conversationId': conversationId,
          'content': text,
          'messageType': 'text',
        });
        state = state.copyWith(sending: false);
        return true;
      }

      final message = await _repository.sendMessage(conversationId, text);
      if (message != null) {
        _appendMessage(message);
      } else {
        state = state.copyWith(sending: false);
      }
      return true;
    } catch (_) {
      state = state.copyWith(
        sending: false,
        errorMessage: 'Mesaj gönderilemedi',
      );
      return false;
    }
  }

  Future<void> sendTyped({
    String? content,
    String messageType = 'text',
    String? fileUrl,
    String? fileName,
  }) async {
    if (state.sending) return;
    state = state.copyWith(sending: true, errorMessage: null);
    try {
      final message = await _repository.sendTypedMessage(
        conversationId,
        content: content,
        messageType: messageType,
        fileUrl: fileUrl,
        fileName: fileName,
      );
      if (message != null) {
        _appendMessage(message);
      } else {
        state = state.copyWith(sending: false);
      }
    } catch (_) {
      state = state.copyWith(
        sending: false,
        errorMessage: 'Mesaj gönderilemedi',
      );
    }
  }

  Future<bool> uploadFile(String path, {String? name}) async {
    if (state.sending) return false;
    state = state.copyWith(sending: true, errorMessage: null);
    try {
      final message = await _repository.uploadMessageFile(
        conversationId,
        path: path,
        name: name,
      );
      if (message != null) {
        _appendMessage(message);
      } else {
        state = state.copyWith(sending: false);
      }
      return true;
    } catch (error) {
      state = state.copyWith(
        sending: false,
        errorMessage: apiErrorMessage(error, 'Dosya gönderilemedi'),
      );
      return false;
    }
  }

  Future<void> editMessage(ChatMessage message, String content) async {
    try {
      await _repository.editMessage(
        conversationId: conversationId,
        messageId: message.id,
        content: content,
      );
      await loadInitial();
    } catch (_) {
      state = state.copyWith(errorMessage: 'Mesaj düzenlenemedi');
    }
  }

  Future<void> deleteMessage(ChatMessage message) async {
    try {
      await _repository.deleteMessage(
        conversationId: conversationId,
        messageId: message.id,
      );
      await loadInitial();
    } catch (_) {
      state = state.copyWith(errorMessage: 'Mesaj silinemedi');
    }
  }

  Future<void> undoDelete(ChatMessage message) async {
    try {
      await _repository.undoDeleteMessage(
        conversationId: conversationId,
        messageId: message.id,
      );
      await loadInitial();
    } catch (_) {
      state = state.copyWith(errorMessage: 'Mesaj geri alınamadı');
    }
  }

  Future<void> togglePin(ChatMessage message) async {
    try {
      await _repository.pinMessage(
        conversationId: conversationId,
        messageId: message.id,
        pinned: !message.isPinned,
      );
      await loadInitial();
    } catch (_) {
      state = state.copyWith(errorMessage: 'Sabitlenemedi');
    }
  }

  Future<void> toggleStar(ChatMessage message) async {
    try {
      await _repository.starMessage(
        conversationId: conversationId,
        messageId: message.id,
        starred: !message.isStarred,
      );
      await loadInitial();
    } catch (_) {
      state = state.copyWith(errorMessage: 'Yıldızlanamadı');
    }
  }

  Future<void> react(ChatMessage message, String emoji) async {
    try {
      await _repository.addReaction(
        conversationId: conversationId,
        messageId: message.id,
        emoji: emoji,
      );
      await loadInitial();
    } catch (_) {
      state = state.copyWith(errorMessage: 'Reaksiyon eklenemedi');
    }
  }

  Future<void> createPoll({
    required String question,
    required List<String> options,
    bool allowMultiple = false,
    DateTime? expiresAt,
  }) async {
    try {
      await _repository.createPoll(
        conversationId: conversationId,
        question: question,
        options: options,
        allowMultiple: allowMultiple,
        expiresAt: expiresAt,
      );
      await loadInitial();
    } catch (_) {
      state = state.copyWith(errorMessage: 'Anket oluşturulamadı');
    }
  }

  Future<void> votePoll(PollModel poll, List<int> optionIds) async {
    try {
      await _repository.votePoll(
        conversationId: conversationId,
        pollId: poll.id,
        optionIds: optionIds,
      );
      await loadInitial();
    } catch (_) {
      state = state.copyWith(errorMessage: 'Oy gönderilemedi');
    }
  }
}
