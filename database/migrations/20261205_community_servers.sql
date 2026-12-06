-- Community servers (Discord-style servers with text channels).
-- server.js also creates these tables with Sequelize sync on startup;
-- this file is for databases managed by hand.

CREATE TABLE IF NOT EXISTS community_servers (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    owner_id INT NOT NULL,
    icon_url VARCHAR(255) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_community_servers_owner (owner_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- For databases created before icon support:
-- ALTER TABLE community_servers ADD COLUMN icon_url VARCHAR(255) NULL;

CREATE TABLE IF NOT EXISTS server_members (
    id INT AUTO_INCREMENT PRIMARY KEY,
    server_id INT NOT NULL,
    user_id INT NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'member',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_server_members_server_user (server_id, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS server_channels (
    id INT AUTO_INCREMENT PRIMARY KEY,
    server_id INT NOT NULL,
    name VARCHAR(100) NOT NULL,
    type VARCHAR(20) NOT NULL DEFAULT 'text',
    position INT NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_server_channels_server (server_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS server_messages (
    id INT AUTO_INCREMENT PRIMARY KEY,
    channel_id INT NOT NULL,
    user_id INT NOT NULL,
    content TEXT NOT NULL,
    is_pinned TINYINT(1) NOT NULL DEFAULT 0,
    pinned_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_server_messages_channel_created (channel_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- For databases created before pins:
-- ALTER TABLE server_messages ADD COLUMN is_pinned TINYINT(1) NOT NULL DEFAULT 0, ADD COLUMN pinned_at DATETIME NULL;

-- 2026-12-06: categories, roles, emojis, audit log, invites, richer messages
CREATE TABLE IF NOT EXISTS server_categories (
    id INT AUTO_INCREMENT PRIMARY KEY,
    server_id INT NOT NULL,
    name VARCHAR(100) NOT NULL,
    position INT NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    INDEX idx_server_categories_server (server_id)
);
CREATE TABLE IF NOT EXISTS server_roles (
    id INT AUTO_INCREMENT PRIMARY KEY,
    server_id INT NOT NULL,
    name VARCHAR(60) NOT NULL,
    color VARCHAR(9) NULL,
    position INT NOT NULL DEFAULT 0,
    permissions JSON NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    INDEX idx_server_roles_server (server_id)
);
CREATE TABLE IF NOT EXISTS server_emojis (
    id INT AUTO_INCREMENT PRIMARY KEY,
    server_id INT NOT NULL,
    name VARCHAR(40) NOT NULL,
    image_url VARCHAR(255) NOT NULL,
    created_by INT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    UNIQUE KEY uq_server_emoji_name (server_id, name)
);
CREATE TABLE IF NOT EXISTS server_audit_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    server_id INT NOT NULL,
    user_id INT NULL,
    action VARCHAR(60) NOT NULL,
    target_type VARCHAR(30) NULL,
    target_id INT NULL,
    metadata JSON NULL,
    created_at DATETIME NOT NULL,
    INDEX idx_server_audit (server_id, created_at)
);
CREATE TABLE IF NOT EXISTS server_invites (
    id INT AUTO_INCREMENT PRIMARY KEY,
    server_id INT NOT NULL,
    code VARCHAR(16) NOT NULL UNIQUE,
    created_by INT NULL,
    expires_at DATETIME NULL,
    max_uses INT NOT NULL DEFAULT 0,
    uses INT NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL
);
ALTER TABLE server_channels ADD COLUMN category_id INT NULL;
ALTER TABLE server_members ADD COLUMN role_ids JSON NULL;
ALTER TABLE server_messages
    ADD COLUMN message_type VARCHAR(20) NOT NULL DEFAULT 'text',
    ADD COLUMN file_url VARCHAR(255) NULL,
    ADD COLUMN file_name VARCHAR(255) NULL,
    ADD COLUMN file_size INT NULL,
    ADD COLUMN reply_to_id INT NULL,
    ADD COLUMN edited_at DATETIME NULL;
