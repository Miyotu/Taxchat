-- Profile badges (admin defined) and the users holding them.
-- The server also creates these on start and seeds the "Beta Kullanıcısı" badge.
CREATE TABLE IF NOT EXISTS badges (
    id INT AUTO_INCREMENT PRIMARY KEY,
    slug VARCHAR(80) NOT NULL UNIQUE,
    name VARCHAR(80) NOT NULL,
    description VARCHAR(255) NULL,
    icon_url VARCHAR(255) NULL,
    color VARCHAR(20) NULL,
    auto_rule VARCHAR(30) NOT NULL DEFAULT 'none',
    auto_until DATETIME NULL,
    position INT NOT NULL DEFAULT 0,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_by INT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL
);

CREATE TABLE IF NOT EXISTS user_badges (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    badge_id INT NOT NULL,
    granted_by INT NULL,
    granted_at DATETIME NOT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    UNIQUE KEY user_badges_user_id_badge_id (user_id, badge_id),
    KEY user_badges_badge_id (badge_id)
);
