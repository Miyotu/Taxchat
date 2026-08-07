class UserProfile {
  UserProfile({
    required this.id,
    required this.username,
    required this.displayName,
    required this.email,
    this.avatarUrl,
    this.status,
  });

  final int id;
  final String username;
  final String? displayName;
  final String? email;
  final String? avatarUrl;
  final String? status;

  factory UserProfile.fromJson(Map<String, dynamic> json) {
    return UserProfile(
      id: _int(json['id']),
      username: json['username'] as String? ?? '',
      displayName:
          json['displayName'] as String? ?? json['display_name'] as String?,
      email: json['email'] as String?,
      avatarUrl: json['avatarUrl'] as String? ?? json['avatar_url'] as String?,
      status: json['status'] as String?,
    );
  }

  UserProfile copyWith({
    int? id,
    String? username,
    String? displayName,
    String? email,
    String? avatarUrl,
    String? status,
  }) {
    return UserProfile(
      id: id ?? this.id,
      username: username ?? this.username,
      displayName: displayName ?? this.displayName,
      email: email ?? this.email,
      avatarUrl: avatarUrl ?? this.avatarUrl,
      status: status ?? this.status,
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'username': username,
    'displayName': displayName,
    'email': email,
    'avatarUrl': avatarUrl,
    'status': status,
  };
}

int _int(dynamic value) {
  if (value is int) return value;
  if (value is num) return value.toInt();
  if (value is String) return int.tryParse(value) ?? 0;
  return 0;
}
