-- Official server bot. server.js applies the same changes at startup.
ALTER TABLE users ADD COLUMN is_bot TINYINT(1) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS server_bots (
    id INT AUTO_INCREMENT PRIMARY KEY,
    server_id INT NOT NULL,
    enabled TINYINT(1) NOT NULL DEFAULT 0,
    custom_name VARCHAR(32) NULL,
    custom_avatar_url VARCHAR(255) NULL,
    settings JSON NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    UNIQUE KEY server_bots_server_id (server_id)
);
