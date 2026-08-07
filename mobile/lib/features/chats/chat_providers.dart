import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/providers.dart';
import 'chat_models.dart';
import 'message_thread_controller.dart';

final chatListProvider = FutureProvider<List<Conversation>>((ref) async {
  final repo = ref.watch(chatRepositoryProvider);
  return repo.fetchConversations();
});

final messageThreadProvider =
    StateNotifierProvider.family<
      MessageThreadController,
      MessageThreadState,
      int
    >((ref, conversationId) {
      final repo = ref.watch(chatRepositoryProvider);
      final socket = ref.watch(socketServiceProvider);
      return MessageThreadController(repo, socket, conversationId);
    });
