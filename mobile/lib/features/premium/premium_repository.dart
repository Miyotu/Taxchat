import '../../core/api_client.dart';

class PremiumPlan {
  const PremiumPlan({
    required this.id,
    required this.name,
    required this.slug,
    this.monthlyPrice,
    this.annualPrice,
    this.features = const [],
  });

  final int id;
  final String name;
  final String slug;
  final double? monthlyPrice;
  final double? annualPrice;
  final List<String> features;

  factory PremiumPlan.fromJson(Map<String, dynamic> json) {
    return PremiumPlan(
      id: _int(json['id']),
      name: _string(json['name'], 'Plan'),
      slug: _string(
        json['slug'] ?? json['code'],
        _string(json['name'], 'plan').toLowerCase(),
      ),
      monthlyPrice: _double(
        json['monthlyPrice'] ?? json['monthly_price'] ?? json['price'],
      ),
      annualPrice: _double(json['annualPrice'] ?? json['annual_price']),
      features: ((json['features'] as List<dynamic>?) ?? const [])
          .map((value) => value.toString())
          .toList(),
    );
  }
}

class SubscriptionInfo {
  const SubscriptionInfo({
    this.planName = 'Free',
    this.status = 'inactive',
    this.expiresAt,
    this.isActive = false,
  });

  final String planName;
  final String status;
  final DateTime? expiresAt;
  final bool isActive;

  factory SubscriptionInfo.fromJson(Map<String, dynamic> json) {
    final plan = json['plan'] as Map<String, dynamic>?;
    return SubscriptionInfo(
      planName:
          plan?['name'] as String? ??
          json['planName'] as String? ??
          json['plan_name'] as String? ??
          'Free',
      status: _string(json['status'], 'inactive'),
      expiresAt: _date(json['expiresAt'] ?? json['expires_at']),
      isActive:
          json['isActive'] == true ||
          json['is_active'] == true ||
          json['status'] == 'active',
    );
  }
}

class PremiumRepository {
  PremiumRepository(this._api);

  final ApiClient _api;

  Future<List<PremiumPlan>> fetchPlans() async {
    final response = await _api.dio.get('/premium/plans');
    final plans = _list(response.data).map(PremiumPlan.fromJson).toList();
    if (plans.isNotEmpty) return plans;
    return const [
      PremiumPlan(
        id: 1,
        name: 'Basic',
        slug: 'basic',
        monthlyPrice: 29.99,
        annualPrice: 23.99,
        features: ['50 üyeye kadar grup', '100MB dosya yükleme', 'Tüm temalar'],
      ),
      PremiumPlan(
        id: 2,
        name: 'Pro',
        slug: 'pro',
        monthlyPrice: 59.99,
        annualPrice: 47.99,
        features: ['100 üyeye kadar grup', '500MB dosya', 'Özel rozetler'],
      ),
      PremiumPlan(
        id: 3,
        name: 'Ultimate',
        slug: 'ultimate',
        monthlyPrice: 99.99,
        annualPrice: 79.99,
        features: ['Sınırsız grup üyesi', '2GB dosya', 'VIP destek'],
      ),
    ];
  }

  Future<SubscriptionInfo> fetchSubscription() async {
    final response = await _api.dio.get('/premium/subscription');
    return SubscriptionInfo.fromJson(_payload(response.data));
  }

  Future<void> subscribe(int planId, {String paymentMethod = 'mobile'}) async {
    await _api.dio.post(
      '/premium/subscribe',
      data: {'planId': planId, 'paymentMethod': paymentMethod},
    );
  }

  Future<void> redeemCode(String code) async {
    await _api.dio.post('/premium/redeem-code', data: {'code': code});
  }

  Future<void> cancel() async {
    await _api.dio.post('/premium/cancel');
  }
}

List<Map<String, dynamic>> _list(dynamic responseData) {
  if (responseData is Map<String, dynamic>) {
    final data = responseData['data'];
    if (data is List<dynamic>) {
      return data.whereType<Map<String, dynamic>>().toList();
    }
    if (data is Map<String, dynamic>) {
      for (final key in ['plans', 'items', 'rows']) {
        final nested = data[key];
        if (nested is List<dynamic>) {
          return nested.whereType<Map<String, dynamic>>().toList();
        }
      }
    }
  }
  return const [];
}

Map<String, dynamic> _payload(dynamic responseData) {
  if (responseData is Map<String, dynamic>) {
    final data = responseData['data'];
    if (data is Map<String, dynamic>) return data;
    return responseData;
  }
  return const {};
}

int _int(dynamic value) {
  if (value is int) return value;
  if (value is num) return value.toInt();
  if (value is String) return int.tryParse(value) ?? 0;
  return 0;
}

double? _double(dynamic value) {
  if (value is num) return value.toDouble();
  if (value is String) return double.tryParse(value);
  return null;
}

String _string(dynamic value, String fallback) {
  if (value is String && value.isNotEmpty) return value;
  return fallback;
}

DateTime? _date(dynamic value) {
  if (value is String) return DateTime.tryParse(value);
  return null;
}
