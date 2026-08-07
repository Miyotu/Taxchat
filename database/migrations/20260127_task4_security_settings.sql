-- Task4: Security settings + IP rules
ALTER TABLE user_settings
    ADD COLUMN location_sharing_enabled BOOLEAN DEFAULT FALSE,
    ADD COLUMN media_auto_download BOOLEAN DEFAULT FALSE,
    ADD COLUMN require_trusted_devices BOOLEAN DEFAULT FALSE,
    ADD COLUMN ip_allowlist_enabled BOOLEAN DEFAULT FALSE,
    ADD COLUMN ip_blocklist_enabled BOOLEAN DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS user_ip_rules (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    rule_type ENUM('allow', 'block') NOT NULL,
    ip_address VARCHAR(45) NOT NULL,
    label VARCHAR(100) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE KEY uniq_user_ip_rule (user_id, rule_type, ip_address),
    INDEX idx_user_ip_rule (user_id, rule_type)
) ENGINE=InnoDB;
