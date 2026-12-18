-- Channel permissions, slow mode, user limits, server profiles, timeouts, bans,
-- read state, reactions and role pickers. The server also applies this on start.
ALTER TABLE server_channels
    ADD COLUMN permission_overwrites JSON NULL,
    ADD COLUMN slowmode_seconds INT NOT NULL DEFAULT 0,
    ADD COLUMN user_limit INT NOT NULL DEFAULT 0;

ALTER TABLE server_members
    ADD COLUMN nickname VARCHAR(64) NULL,
    ADD COLUMN avatar_url VARCHAR(255) NULL,
    ADD COLUMN timeout_until DATETIME NULL,
    ADD COLUMN notify_level VARCHAR(10) NOT NULL DEFAULT 'mentions',
    ADD COLUMN is_muted TINYINT(1) NOT NULL DEFAULT 0,
    ADD COLUMN channel_notify JSON NULL;

ALTER TABLE server_messages
    ADD COLUMN mentions JSON NULL,
    ADD COLUMN role_options JSON NULL;

CREATE TABLE IF NOT EXISTS server_bans (
    id INT AUTO_INCREMENT PRIMARY KEY,
    server_id INT NOT NULL,
    user_id INT NOT NULL,
    reason VARCHAR(255) NULL,
    banned_by INT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    UNIQUE KEY server_bans_server_id_user_id (server_id, user_id)
);

CREATE TABLE IF NOT EXISTS server_channel_reads (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    channel_id INT NOT NULL,
    last_read_id INT NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    UNIQUE KEY server_channel_reads_user_id_channel_id (user_id, channel_id),
    KEY server_channel_reads_channel_id (channel_id)
);

CREATE TABLE IF NOT EXISTS server_message_reactions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    message_id INT NOT NULL,
    user_id INT NOT NULL,
    emoji VARCHAR(64) NOT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    UNIQUE KEY server_message_reactions_unique (message_id, user_id, emoji)
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
