import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/app_nav.dart';
import '../../core/providers.dart';
import '../../core/socket_service.dart';
import '../../core/storage.dart';
import '../home/home_shell.dart';
import '../users/user_repository.dart';
import 'server_activity.dart';
import 'server_models.dart';
import 'server_repository.dart';

final serverRepositoryProvider = Provider<ServerRepository>(
  (ref) => ServerRepository(ref.watch(apiClientProvider)),
);

/// Oturum değişince baştan kurulur; önceki hesabın sunucuları kalmaz.
final serverStoreProvider = ChangeNotifierProvider<ServerStore>((ref) {
  final userId = ref.watch(
    authControllerProvider.select((state) => state.user?.id),
  );
  return ServerStore(
    ref.watch(serverRepositoryProvider),
    ref.watch(socketServiceProvider),
    ref.watch(storageProvider),
    userId ?? 0,
    onNotify: showServerActivity,
  );
});

void showServersTab() {
  appNavigatorKey.currentState!.popUntil((route) => route.isFirst);
  appContainer.read(homeTabProvider.notifier).state = HomeTab.servers;
}

/// Sunucular sekmesine geçip verilen sunucuyu açar.
void goToServer(int serverId) {
  showServersTab();
  unawaited(appContainer.read(serverStoreProvider).open(serverId));
}

class ServerStore extends ChangeNotifier {
  ServerStore(
    this.repository,
    this._socket,
    this._storage,
    this.ownUserId, {
    this.onNotify,
  }) {
    _collapsed = _storage.getStringList(_collapsedKey).toSet();
    _bindings.forEach(_socket.on);
  }

  static const _collapsedKey = 'aethrowire.serverCollapsedCategories';

  final ServerRepository repository;
  final SocketService _socket;
  final AppStorage _storage;
  final int ownUserId;

  /// Bildirim ayarlarına göre gösterilmesi gereken yeni mesaj.
  final void Function(ServerActivity activity)? onNotify;

  List<ServerSummary> servers = [];
  bool loading = false;
  String? listError;

  CommunityServer? active;
  bool opening = false;
  String? openError;
  late Set<String> _collapsed;
  int? _requestedId;
  bool _disposed = false;

  /// Açık kanal ekranları; en üstteki görünendir.
  final List<int> _viewing = [];
  final Map<int, DateTime> _slowmodeUntil = {};
  Timer? _readTimer;
  Timer? _refreshTimer;
  int _refreshRequest = 0;

  late final Map<String, SocketHandler> _bindings = {
    'connect': _onConnect,
    'status:changed': _onStatus,
    'server:member-joined': _onMemberJoined,
    'server:member-left': _onMemberLeft,
    'server:member-roles': _onMemberRoles,
    'server:removed': _onRemoved,
    'server:updated': _onUpdated,
    'srvvoice:presence': _onVoicePresence,
    'server:activity': _onActivity,
    'server:read': _onRead,
    'server:notifications': _onNotifications,
    'server:member-updated': _onMemberUpdated,
  };

  @override
  void dispose() {
    _disposed = true;
    _readTimer?.cancel();
    _refreshTimer?.cancel();
    _bindings.forEach(_socket.off);
    super.dispose();
  }

  void _changed() {
    if (!_disposed) notifyListeners();
  }

  Future<void> loadServers() async {
    loading = true;
    listError = null;
    _changed();
    try {
      servers = await repository.list();
    } catch (error) {
      listError = apiErrorMessage(error, 'Sunucular yüklenemedi');
    }
    loading = false;
    _changed();
  }

  Future<void> open(int serverId) async {
    _requestedId = serverId;
    if (active?.id != serverId) active = null;
    opening = true;
    openError = null;
    _changed();
    try {
      final server = await repository.fetch(serverId);
      if (_requestedId != serverId) return; // bu arada başkası seçildi
      _setActive(server);
    } catch (error) {
      if (_requestedId != serverId) return;
      openError = apiErrorMessage(error, 'Sunucu yüklenemedi');
    }
    opening = false;
    _changed();
  }

  /// Oluşturma/katılma yanıtı sunucunun tamamını içerir.
  void adopt(CommunityServer server) {
    _requestedId = server.id;
    opening = false;
    openError = null;
    if (!servers.any((item) => item.id == server.id)) {
      servers = [...servers, _summaryOf(server)];
    }
    _setActive(server);
    _changed();
  }

  static ServerSummary _summaryOf(CommunityServer server) => ServerSummary(
    id: server.id,
    name: server.name,
    ownerId: server.ownerId,
    iconUrl: server.iconUrl,
    verified: server.verified,
    unread: server.unread,
    mentions: server.mentions,
    notifications: server.notifications,
  );

  int get totalMentions =>
      servers.fold(0, (sum, server) => sum + server.mentions);

  ServerSummary? _summary(int id) =>
      servers.where((server) => server.id == id).firstOrNull;

  void _syncTotals() {
    final server = active;
    if (server == null) return;
    _summary(server.id)
      ?..unread = server.unread
      ..mentions = server.mentions
      ..notifications = server.notifications;
  }

  // ---- Okunma durumu ----

  void startViewing(int channelId) => _viewing.add(channelId);

  void stopViewing(int channelId) {
    final index = _viewing.lastIndexOf(channelId);
    if (index >= 0) _viewing.removeAt(index);
  }

  bool _isViewing(int channelId) {
    final state = WidgetsBinding.instance.lifecycleState;
    return _viewing.lastOrNull == channelId &&
        (state == null || state == AppLifecycleState.resumed);
  }

  Future<void> markRead(int channelId) async {
    final server = active;
    final channel = server?.channel(channelId);
    if (server == null || channel == null || channel.isVoice) return;
    channel
      ..unread = 0
      ..mentions = 0;
    _syncTotals();
    _changed();
    try {
      await repository.markRead(server.id, channelId);
    } catch (_) {
      // Sonraki açılışta yeniden denenir.
    }
  }

  /// Ekrandaki kanala art arda gelen mesajlar tek istekle okunur.
  void scheduleMarkRead(int channelId) {
    _readTimer?.cancel();
    _readTimer = Timer(const Duration(milliseconds: 400), () {
      if (_isViewing(channelId)) unawaited(markRead(channelId));
    });
  }

  // ---- Yavaş mod ----

  bool get slowmodeExempt =>
      (active?.can('manageMessages') ?? false) ||
      (active?.can('manageChannels') ?? false);

  /// Yazabilmek için kalan saniye.
  int slowmodeWait(int channelId) {
    final until = _slowmodeUntil[channelId];
    if (until == null || slowmodeExempt) return 0;
    final left = until.difference(DateTime.now()).inMilliseconds;
    return left <= 0 ? 0 : (left / 1000).ceil();
  }

  void noteSend(int channelId, {int? retryAfter}) {
    final seconds =
        retryAfter ?? active?.channel(channelId)?.slowmodeSeconds ?? 0;
    if (seconds <= 0) return;
    _slowmodeUntil[channelId] = DateTime.now().add(Duration(seconds: seconds));
    _changed();
  }

  void applyNotifications(int serverId, ServerNotifications value) {
    _summary(serverId)?.notifications = value;
    if (active?.id == serverId) active!.notifications = value;
    _syncTotals();
    _changed();
  }

  void _setActive(CommunityServer server) {
    active = server;
    // Yüklenirken görülen kanal yeniden "okunmamış" görünmesin.
    final viewing = server.channel(_viewing.lastOrNull);
    if (viewing != null && _isViewing(viewing.id) && viewing.unread > 0) {
      scheduleMarkRead(viewing.id);
    }
    servers = [
      for (final item in servers)
        item.id == server.id ? _summaryOf(server) : item,
    ];
    _socket.emit('srvvoice:presence-request', {'serverId': server.id});
  }

  /// Açık sunucuyu ekranı boşaltmadan yeniden yükler.
  Future<void> refresh() async {
    final id = active?.id;
    if (id == null) return;
    final request = ++_refreshRequest;
    try {
      final server = await repository.fetch(id);
      // Geç dönen eski yanıt yenisinin üstüne yazmaz.
      if (active?.id != id || request != _refreshRequest) return;
      _setActive(server);
      _changed();
    } catch (_) {
      // Eldeki veri geçerli kalır; sonraki olay ya da yenileme düzeltir.
    }
  }

  void removeLocally(int serverId) {
    servers = servers.where((item) => item.id != serverId).toList();
    if (active?.id == serverId || _requestedId == serverId) {
      active = null;
      _requestedId = null;
      opening = false;
      openError = null;
    }
    _changed();
  }

  bool isCollapsed(String key) => _collapsed.contains('${active?.id}:$key');

  void toggleCollapsed(String key) {
    final full = '${active?.id}:$key';
    if (!_collapsed.remove(full)) _collapsed.add(full);
    _storage.setStringList(_collapsedKey, _collapsed.toList());
    _changed();
  }

  /// [ownStatus]: kullanıcının kendi seçtiği durum; kendi satırında
  /// sunucudaki kayıt yerine bu geçerlidir.
  bool isOnline(ServerMember member, String? ownStatus) {
    if (member.user.id == ownUserId) {
      return ownStatus != 'offline' && ownStatus != 'invisible';
    }
    return member.isOnline &&
        member.user.status != 'offline' &&
        member.user.status != 'invisible';
  }

  // ---- Canlı olaylar ----

  static int _id(dynamic value) => int.tryParse('$value') ?? 0;

  CommunityServer? _activeFor(dynamic data) =>
      data is Map && active != null && _id(data['serverId']) == active!.id
      ? active
      : null;

  // Kopukken kaçırılan üyelik/rol/durum olayları yeniden yüklenerek telafi
  // edilir.
  void _onConnect(dynamic _) {
    unawaited(loadServers());
    unawaited(refresh());
  }

  void _scheduleRefresh() {
    _refreshTimer?.cancel();
    _refreshTimer = Timer(const Duration(milliseconds: 250), refresh);
  }

  void _onActivity(dynamic data) {
    if (data is! Map) return;
    final activity = ServerActivity.fromJson(data);
    if (_isViewing(activity.channelId)) {
      scheduleMarkRead(activity.channelId);
      return;
    }
    final server = _activeFor(data);
    if (server != null) {
      final channel = server.channel(activity.channelId);
      if (channel != null) {
        channel.unread += 1;
        if (activity.mentioned) channel.mentions += 1;
      }
      _syncTotals();
    } else {
      final summary = _summary(activity.serverId);
      if (summary != null) {
        if (!summary.notifications.isChannelOff(activity.channelId)) {
          summary.unread += 1;
        }
        if (activity.mentioned) summary.mentions += 1;
      }
    }
    _changed();
    if (activity.notify) onNotify?.call(activity);
  }

  // Kanal başka bir cihazda okundu.
  void _onRead(dynamic data) {
    final server = _activeFor(data);
    if (server == null) {
      unawaited(loadServers());
      return;
    }
    server.channel(_id(data['channelId']))
      ?..unread = 0
      ..mentions = 0;
    _syncTotals();
    _changed();
  }

  void _onNotifications(dynamic data) {
    if (data is! Map) return;
    applyNotifications(
      _id(data['serverId']),
      ServerNotifications.fromJson(data['notifications']),
    );
  }

  void _onMemberUpdated(dynamic data) {
    final server = _activeFor(data);
    final member = server == null
        ? null
        : ServerMember.fromJson(data['member']);
    if (member == null) return;
    server!.members = [
      for (final item in server.members)
        item.user.id == member.user.id ? member : item,
    ];
    _changed();
  }

  void _onStatus(dynamic data) {
    if (data is! Map || data['status'] == null) return;
    final member = active?.member(_id(data['userId']));
    if (member == null) return;
    member.user.status = '${data['status']}';
    member.isOnline =
        member.user.status != 'offline' && member.user.status != 'invisible';
    _changed();
  }

  void _onMemberJoined(dynamic data) {
    final server = _activeFor(data);
    final member = server == null
        ? null
        : ServerMember.fromJson(data['member']);
    if (member == null) return;
    server!.members = [
      ...server.members.where((item) => item.user.id != member.user.id),
      member,
    ];
    _changed();
  }

  void _onMemberLeft(dynamic data) {
    final server = _activeFor(data);
    if (server == null) return;
    final userId = _id(data['userId']);
    server.members = server.members
        .where((item) => item.user.id != userId)
        .toList();
    _changed();
  }

  void _onMemberRoles(dynamic data) {
    final server = _activeFor(data);
    final member = server?.member(_id(data['userId']));
    if (member == null) return;
    member.roleIds = [
      for (final id in (data['roleIds'] as List? ?? const [])) _id(id),
    ];
    _changed();
    // Kendi rollerimiz değiştiyse yetkilerimiz de değişmiştir.
    if (member.user.id == ownUserId) _scheduleRefresh();
  }

  void _onRemoved(dynamic data) {
    if (data is! Map) return;
    final serverId = _id(data['serverId']);
    final wasActive = active?.id == serverId;
    removeLocally(serverId);
    if (wasActive) toast('Bu sunucudan çıkarıldın');
  }

  void _onUpdated(dynamic data) {
    if (_activeFor(data) != null) _scheduleRefresh();
  }

  void _onVoicePresence(dynamic data) {
    final server = _activeFor(data);
    if (server == null) return;
    server.voicePresence[_id(data['channelId'])] = VoicePerson.list(
      data['participants'],
    );
    _changed();
  }
}
