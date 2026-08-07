-- Task 1: Account + Sessions updates

ALTER TABLE users
    ADD COLUMN badge_label VARCHAR(50) DEFAULT NULL,
    ADD COLUMN badge_color VARCHAR(20) DEFAULT NULL;

ALTER TABLE user_settings
    ADD COLUMN session_timeout_minutes INT DEFAULT 10080;

ALTER TABLE user_sessions
    ADD COLUMN session_id VARCHAR(64) DEFAULT NULL,
    ADD COLUMN device_name VARCHAR(100) DEFAULT NULL,
    ADD COLUMN app_name VARCHAR(100) DEFAULT NULL,
    ADD COLUMN is_trusted BOOLEAN DEFAULT FALSE;

UPDATE user_sessions SET session_id = UUID() WHERE session_id IS NULL;

ALTER TABLE user_sessions
    MODIFY session_id VARCHAR(64) NOT NULL,
    ADD UNIQUE KEY uniq_session_id (session_id);

CREATE INDEX idx_session_id ON user_sessions (session_id);
