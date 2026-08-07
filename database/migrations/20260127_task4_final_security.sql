-- Task4 final security: refresh rotation, admin reauth, passkeys, brute-force

ALTER TABLE user_sessions
    ADD COLUMN refresh_token_hash VARCHAR(64) DEFAULT NULL,
    ADD COLUMN refresh_expires_at DATETIME DEFAULT NULL,
    ADD COLUMN refresh_rotated_at DATETIME DEFAULT NULL,
    ADD COLUMN reauthenticated_at DATETIME DEFAULT NULL;

CREATE INDEX idx_refresh_token ON user_sessions (refresh_token_hash);
CREATE INDEX idx_reauth_at ON user_sessions (reauthenticated_at);

CREATE TABLE IF NOT EXISTS auth_attempts (
    id INT PRIMARY KEY AUTO_INCREMENT,
    attempt_type ENUM('ip', 'email') NOT NULL,
    identifier VARCHAR(190) NOT NULL,
    attempts INT DEFAULT 0,
    first_attempt_at DATETIME DEFAULT NULL,
    last_attempt_at DATETIME DEFAULT NULL,
    locked_until DATETIME DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_auth_attempt (attempt_type, identifier),
    INDEX idx_auth_locked (locked_until)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS webauthn_credentials (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    credential_id VARCHAR(255) NOT NULL,
    public_key TEXT NOT NULL,
    counter INT DEFAULT 0,
    transports TEXT DEFAULT NULL,
    device_name VARCHAR(100) DEFAULT NULL,
    aaguid VARCHAR(36) DEFAULT NULL,
    device_type VARCHAR(30) DEFAULT NULL,
    backup_state BOOLEAN DEFAULT NULL,
    last_used_at DATETIME DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE KEY uniq_webauthn_credential (credential_id),
    INDEX idx_webauthn_user (user_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS webauthn_challenges (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    challenge VARCHAR(255) NOT NULL,
    challenge_type ENUM('registration', 'authentication') NOT NULL,
    expires_at DATETIME NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_webauthn_challenge_user (user_id, challenge_type),
    INDEX idx_webauthn_challenge_exp (expires_at)
) ENGINE=InnoDB;
