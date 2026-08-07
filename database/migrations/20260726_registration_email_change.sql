ALTER TABLE users
    ADD COLUMN IF NOT EXISTS date_of_birth DATE NULL AFTER email,
    ADD COLUMN IF NOT EXISTS email_changed_at DATETIME NULL AFTER email_verified_at;

CREATE TABLE IF NOT EXISTS email_change_requests (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    current_code_hash VARCHAR(64) DEFAULT NULL,
    current_code_expires_at DATETIME DEFAULT NULL,
    current_verified_at DATETIME DEFAULT NULL,
    recovery_verified_at DATETIME DEFAULT NULL,
    new_email VARCHAR(100) DEFAULT NULL,
    new_code_hash VARCHAR(64) DEFAULT NULL,
    new_code_expires_at DATETIME DEFAULT NULL,
    attempt_count INT NOT NULL DEFAULT 0,
    expires_at DATETIME NOT NULL,
    completed_at DATETIME DEFAULT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_email_change_user_active (user_id, completed_at),
    INDEX idx_email_change_expires (expires_at),
    CONSTRAINT fk_email_change_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
