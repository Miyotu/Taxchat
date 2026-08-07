-- Task 9: Admin panel core tables & moderation fields
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS is_banned BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS banned_until DATETIME DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS ban_reason TEXT DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS restricted_until DATETIME DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS force_password_reset BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS risk_score INT DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_suspicious_at DATETIME DEFAULT NULL;

CREATE TABLE IF NOT EXISTS feature_flags (
    id INT PRIMARY KEY AUTO_INCREMENT,
    flag_key VARCHAR(100) NOT NULL UNIQUE,
    enabled BOOLEAN DEFAULT FALSE,
    description VARCHAR(255) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_feature_flags_key (flag_key)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS system_settings (
    id INT PRIMARY KEY AUTO_INCREMENT,
    setting_key VARCHAR(100) NOT NULL UNIQUE,
    setting_value TEXT DEFAULT NULL,
    value_type ENUM('string', 'number', 'boolean', 'json') DEFAULT 'string',
    description VARCHAR(255) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_system_settings_key (setting_key)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS user_warnings (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    title VARCHAR(120) NOT NULL,
    message TEXT NOT NULL,
    severity ENUM('info', 'warning', 'critical') DEFAULT 'warning',
    is_active BOOLEAN DEFAULT TRUE,
    expires_at DATETIME DEFAULT NULL,
    created_by INT DEFAULT NULL,
    dismissed_at DATETIME DEFAULT NULL,
    dismissed_by INT DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (dismissed_by) REFERENCES users(id) ON DELETE SET NULL,
    INDEX idx_user_warnings_user (user_id, is_active)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS content_filters (
    id INT PRIMARY KEY AUTO_INCREMENT,
    pattern VARCHAR(255) NOT NULL,
    filter_type ENUM('keyword', 'regex') DEFAULT 'keyword',
    action_type ENUM('flag', 'block') DEFAULT 'flag',
    case_sensitive BOOLEAN DEFAULT FALSE,
    created_by INT DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;
