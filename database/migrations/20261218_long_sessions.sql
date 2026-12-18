-- Sessions stay open until the user signs out, unless they pick a limit
-- (session_timeout_minutes, 0 = never closes by itself).
-- The server also makes these changes on start; run this only once.
ALTER TABLE user_sessions
    ADD COLUMN previous_refresh_token_hash VARCHAR(64) DEFAULT NULL;

UPDATE user_settings SET session_timeout_minutes = 0 WHERE session_timeout_minutes = 10080;

UPDATE user_sessions s
LEFT JOIN user_settings u ON u.user_id = s.user_id
SET s.expires_at = UTC_TIMESTAMP() + INTERVAL 10 YEAR,
    s.refresh_expires_at = UTC_TIMESTAMP() + INTERVAL 10 YEAR
WHERE s.is_active = 1
  AND s.expires_at > UTC_TIMESTAMP()
  AND COALESCE(u.session_timeout_minutes, 0) = 0;

ALTER TABLE user_settings
    MODIFY COLUMN session_timeout_minutes INT DEFAULT 0;
