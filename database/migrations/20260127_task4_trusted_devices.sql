ALTER TABLE user_sessions
    ADD COLUMN IF NOT EXISTS device_id VARCHAR(64) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS approval_token_hash VARCHAR(64) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS approval_expires_at DATETIME DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS approved_at DATETIME DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_device_id ON user_sessions (device_id);
CREATE INDEX IF NOT EXISTS idx_approval_token ON user_sessions (approval_token_hash);
