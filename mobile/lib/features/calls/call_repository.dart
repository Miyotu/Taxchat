import '../../core/api_client.dart';

class CallRecord {
  CallRecord({
    required this.id,
    required this.callType,
    required this.status,
    this.conversationName,
    this.callerName,
    this.createdAt,
    this.duration,
  });

  final int id;
  final String callType;
  final String status;
  final String? conversationName;
  final String? callerName;
  final DateTime? createdAt;
  final int? duration;

  factory CallRecord.fromJson(Map<String, dynamic> json) {
    final caller = json['caller'] as Map<String, dynamic>?;
    final callerName =
        caller?['displayName'] as String? ??
        caller?['display_name'] as String? ??
        caller?['username'] as String?;
    return CallRecord(
      id: json['id'] as int,
      callType: json['callType'] as String? ?? 'voice',
      status: json['status'] as String? ?? 'ended',
      conversationName: json['conversationName'] as String?,
      callerName: callerName,
      createdAt: json['createdAt'] != null
          ? DateTime.tryParse(json['createdAt'] as String)
          : null,
      duration: json['duration'] as int?,
    );
  }
}

class CallRepository {
  CallRepository(this._api);

  final ApiClient _api;

  Future<List<CallRecord>> fetchHistory() async {
    final response = await _api.dio.get('/calls/history');
    final data = response.data as Map<String, dynamic>;
    final list = data['data'] as List<dynamic>? ?? [];
    return list
        .map((e) => CallRecord.fromJson(e as Map<String, dynamic>))
        .toList();
  }
}
