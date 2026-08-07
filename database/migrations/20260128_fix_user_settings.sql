-- Fix: missing user_settings columns (Task4/Task6)
ALTER TABLE user_settings
    ADD COLUMN IF NOT EXISTS session_timeout_minutes INT DEFAULT 10080,
    ADD COLUMN IF NOT EXISTS location_sharing_enabled BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS media_auto_download BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS require_trusted_devices BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS ip_allowlist_enabled BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS ip_blocklist_enabled BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS voice_push_to_talk BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS voice_activation_threshold INT DEFAULT 35,
    ADD COLUMN IF NOT EXISTS voice_bitrate INT DEFAULT 64000,
    ADD COLUMN IF NOT EXISTS voice_echo_cancellation BOOLEAN DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS voice_noise_suppression BOOLEAN DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS voice_auto_gain BOOLEAN DEFAULT TRUE;
