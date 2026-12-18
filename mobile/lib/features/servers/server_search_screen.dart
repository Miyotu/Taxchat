import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/app_nav.dart';
import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../core/ui.dart';
import '../profile/mini_profile.dart';
import '../users/user_repository.dart';
import 'server_models.dart';
import 'server_store.dart';

/// Arama sonucu ve sabitlenen mesaj satırı.
class MessageResultTile extends StatelessWidget {
  const MessageResultTile({
    super.key,
    required this.message,
    required this.onTap,
    this.query = '',
    this.showChannel = false,
  });

  final ServerMessage message;
  final VoidCallback onTap;
  final String query;
  final bool showChannel;

  List<InlineSpan> _highlight(BuildContext context) {
    final text = message.preview;
    if (query.isEmpty) return [TextSpan(text: text)];
    final spans = <InlineSpan>[];
    var cursor = 0;
    for (final match in RegExp(
      RegExp.escape(query),
      caseSensitive: false,
    ).allMatches(text)) {
      spans
        ..add(TextSpan(text: text.substring(cursor, match.start)))
        ..add(
          TextSpan(
            text: match.group(0),
            style: TextStyle(
              backgroundColor: context.colors.primary.withValues(alpha: 0.4),
            ),
          ),
        );
      cursor = match.end;
    }
    return spans..add(TextSpan(text: text.substring(cursor)));
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    final user =
        appContainer
            .read(serverStoreProvider)
            .active
            ?.profileOf(message.user) ??
        message.user;
    final name = user?.displayName ?? 'Kullanıcı';
    return ListTile(
      leading: TaxAvatar(name: name, avatarUrl: user?.avatarUrl, radius: 18),
      title: Text(
        showChannel ? '$name · #${message.channelName}' : name,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
      ),
      subtitle: Text.rich(
        TextSpan(children: _highlight(context)),
        maxLines: 3,
        overflow: TextOverflow.ellipsis,
        style: TextStyle(color: colors.textMuted),
      ),
      trailing: Text(
        formatMessageTime(message.createdAt),
        style: TextStyle(color: colors.textFaint, fontSize: 11),
      ),
      onTap: onTap,
    );
  }
}

/// Seçilen mesajı döndürür.
Future<ServerMessage?> showPinnedMessages(int serverId, int channelId) {
  final pins = appContainer
      .read(serverRepositoryProvider)
      .pins(serverId, channelId);
  return showModalBottomSheet<ServerMessage>(
    context: appContext,
    showDragHandle: true,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (context) => ConstrainedBox(
      constraints: BoxConstraints(
        maxHeight: MediaQuery.sizeOf(context).height * 0.7,
        minHeight: 200,
      ),
      child: FutureBuilder<List<ServerMessage>>(
        future: pins,
        builder: (context, snapshot) {
          final messages = snapshot.data;
          return ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.only(bottom: 20),
            children: [
              const Padding(
                padding: EdgeInsets.symmetric(horizontal: 16),
                child: SheetTitle('Sabitlenmiş mesajlar'),
              ),
              if (snapshot.hasError)
                Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text(
                    apiErrorMessage(
                      snapshot.error!,
                      'Sabitlenmiş mesajlar yüklenemedi',
                    ),
                  ),
                )
              else if (messages == null)
                const Padding(
                  padding: EdgeInsets.all(24),
                  child: Center(child: CircularProgressIndicator()),
                )
              else if (messages.isEmpty)
                Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text(
                    'Bu kanalda henüz sabitlenmiş mesaj yok.',
                    style: TextStyle(color: context.colors.textMuted),
                  ),
                )
              else
                for (final message in messages)
                  MessageResultTile(
                    message: message,
                    onTap: () => Navigator.of(context).pop(message),
                  ),
            ],
          );
        },
      ),
    ),
  );
}

/// Sunucuda arama; seçilen mesajı döndürür.
class ServerSearchScreen extends ConsumerStatefulWidget {
  const ServerSearchScreen({super.key});

  @override
  ConsumerState<ServerSearchScreen> createState() => _ServerSearchScreenState();
}

class _ServerSearchScreenState extends ConsumerState<ServerSearchScreen> {
  static const _recentKey = 'aethrowire.recentServerSearches';
  static const _filters = <(IconData, String, String)>[
    (Icons.person_outline, 'kimden:', 'kullanıcı'),
    (Icons.tag, 'kanal:', 'kanal adı'),
    (
      Icons.calendar_today_outlined,
      'tarih:',
      'bugün, dün, hafta, ay, 05.12.2026',
    ),
    (Icons.attach_file, 'has:', 'dosya, resim, link'),
    (Icons.push_pin_outlined, 'sabit:', 'evet'),
  ];

  final _input = TextEditingController();
  final _focus = FocusNode();
  Timer? _debounce;
  late List<String> _recent;
  List<ServerMessage>? _results;
  String _highlight = '';
  String? _error;
  bool _loading = false;

  /// Yalnızca en son aramanın yanıtı gösterilir.
  int _request = 0;

  @override
  void initState() {
    super.initState();
    _recent = ref.read(storageProvider).getStringList(_recentKey);
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _input.dispose();
    _focus.dispose();
    super.dispose();
  }

  void _schedule() {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), _run);
  }

  Future<void> _run() async {
    final server = ref.read(serverStoreProvider).active;
    if (server == null) return;
    final query = ServerSearchQuery.parse(_input.text, server.channels);
    final request = ++_request;
    if (!query.isRunnable) {
      setState(() {
        _results = null;
        _loading = false;
        _error = null;
      });
      return;
    }
    setState(() => _loading = true);
    try {
      final results = await ref
          .read(serverRepositoryProvider)
          .search(server.id, query.params);
      if (!mounted || request != _request) return;
      setState(() {
        _results = results;
        _highlight = query.text;
        _error = null;
        _loading = false;
      });
    } catch (error) {
      if (!mounted || request != _request) return;
      setState(() {
        _error = apiErrorMessage(error, 'Arama yapılamadı');
        _loading = false;
      });
    }
  }

  void _remember() {
    final text = _input.text.trim();
    if (text.length < 2) return;
    _recent = [text, ..._recent.where((item) => item != text)].take(6).toList();
    ref.read(storageProvider).setStringList(_recentKey, _recent);
  }

  void _use(String text, {bool run = true}) {
    _input.value = TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
    _focus.requestFocus();
    if (run) _run();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: context.colors.sidebar,
    appBar: AppBar(
      titleSpacing: 0,
      title: Padding(
        padding: const EdgeInsets.only(right: 12),
        child: TextField(
          controller: _input,
          focusNode: _focus,
          autofocus: true,
          autocorrect: false,
          textInputAction: TextInputAction.search,
          decoration: const InputDecoration(
            hintText: 'Sunucuda ara',
            isDense: true,
            prefixIcon: Icon(Icons.search),
          ),
          onChanged: (_) => _schedule(),
          onSubmitted: (_) {
            _debounce?.cancel();
            _remember();
            _run();
          },
        ),
      ),
      bottom: _loading
          ? const PreferredSize(
              preferredSize: Size.fromHeight(2),
              child: LinearProgressIndicator(minHeight: 2),
            )
          : null,
    ),
    body: _error != null
        ? TaxEmptyState(
            icon: Icons.cloud_off_outlined,
            title: 'Arama yapılamadı',
            subtitle: _error!,
          )
        : _results == null
        ? _home()
        : _resultList(_results!),
  );

  Widget _resultList(List<ServerMessage> results) => results.isEmpty
      ? const TaxEmptyState(
          icon: Icons.search_off,
          title: 'Sonuç bulunamadı',
          subtitle: 'Başka kelimeler ya da daha az filtre dene.',
        )
      : ListView.builder(
          itemCount: results.length + 1,
          itemBuilder: (context, index) {
            if (index == 0) {
              return Padding(
                padding: const EdgeInsets.fromLTRB(16, 14, 16, 6),
                child: Kicker('${results.length} SONUÇ'),
              );
            }
            final message = results[index - 1];
            return MessageResultTile(
              message: message,
              query: _highlight,
              showChannel: true,
              onTap: () {
                _remember();
                Navigator.of(context).pop(message);
              },
            );
          },
        );

  Widget _home() {
    final colors = context.colors;
    return ListView(
      children: [
        const Padding(
          padding: EdgeInsets.fromLTRB(16, 16, 16, 4),
          child: Kicker('FİLTRELER'),
        ),
        for (final (icon, filter, hint) in _filters)
          ListTile(
            dense: true,
            leading: Icon(icon, size: 20, color: colors.textMuted),
            title: Text(
              filter,
              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
            ),
            subtitle: Text(hint, style: TextStyle(color: colors.textFaint)),
            onTap: () {
              final text = _input.text.trim();
              _use(text.isEmpty ? filter : '$text $filter', run: false);
            },
          ),
        if (_recent.isNotEmpty) ...[
          const Padding(
            padding: EdgeInsets.fromLTRB(16, 16, 16, 4),
            child: Kicker('SON ARAMALAR'),
          ),
          for (final item in _recent)
            ListTile(
              dense: true,
              leading: Icon(Icons.history, size: 20, color: colors.textMuted),
              title: Text(item, style: const TextStyle(fontSize: 15)),
              onTap: () => _use(item),
            ),
        ],
      ],
    );
  }
}
