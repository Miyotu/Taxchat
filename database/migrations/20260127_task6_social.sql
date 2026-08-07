-- Task 6: Social + messaging enhancements

-- Contacts: note
ALTER TABLE contacts
    ADD COLUMN IF NOT EXISTS note VARCHAR(255) DEFAULT NULL;

-- User settings: voice preferences
ALTER TABLE user_settings
    ADD COLUMN IF NOT EXISTS voice_push_to_talk BOOLEAN DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS voice_activation_threshold INT DEFAULT 35,
    ADD COLUMN IF NOT EXISTS voice_bitrate INT DEFAULT 64000,
    ADD COLUMN IF NOT EXISTS voice_echo_cancellation BOOLEAN DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS voice_noise_suppression BOOLEAN DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS voice_auto_gain BOOLEAN DEFAULT TRUE;

-- Voice channels: lobby / waiting room
ALTER TABLE voice_channels
    ADD COLUMN IF NOT EXISTS lobby_enabled BOOLEAN DEFAULT FALSE;

-- Messages: allow poll + undo delete
ALTER TABLE messages
    ADD COLUMN IF NOT EXISTS deleted_content TEXT DEFAULT NULL;

ALTER TABLE messages
    MODIFY COLUMN message_type ENUM('text', 'image', 'video', 'file', 'audio', 'gif', 'sticker', 'poll', 'system') DEFAULT 'text';

-- Starred messages
CREATE TABLE IF NOT EXISTS message_stars (
    id INT PRIMARY KEY AUTO_INCREMENT,
    message_id INT NOT NULL,
    user_id INT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_message_star (message_id, user_id),
    INDEX idx_star_user (user_id),
    INDEX idx_star_message (message_id),
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Contact tags
CREATE TABLE IF NOT EXISTS contact_tags (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    name VARCHAR(50) NOT NULL,
    color VARCHAR(20) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_contact_tag (user_id, name),
    INDEX idx_contact_tag_user (user_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS contact_tag_map (
    id INT PRIMARY KEY AUTO_INCREMENT,
    contact_id INT NOT NULL,
    tag_id INT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_contact_tag_map (contact_id, tag_id),
    INDEX idx_contact_tag_map_contact (contact_id),
    INDEX idx_contact_tag_map_tag (tag_id),
    FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE CASCADE,
    FOREIGN KEY (tag_id) REFERENCES contact_tags(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- User reports
CREATE TABLE IF NOT EXISTS user_reports (
    id INT PRIMARY KEY AUTO_INCREMENT,
    reporter_id INT NOT NULL,
    target_user_id INT NOT NULL,
    reason VARCHAR(100) NOT NULL,
    details TEXT DEFAULT NULL,
    status ENUM('open', 'reviewing', 'resolved', 'rejected') DEFAULT 'open',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_reporter (reporter_id),
    INDEX idx_target (target_user_id),
    FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (target_user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Polls
CREATE TABLE IF NOT EXISTS polls (
    id INT PRIMARY KEY AUTO_INCREMENT,
    conversation_id INT NOT NULL,
    message_id INT DEFAULT NULL,
    created_by INT NOT NULL,
    question VARCHAR(255) NOT NULL,
    allow_multiple BOOLEAN DEFAULT FALSE,
    expires_at DATETIME DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE SET NULL,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_poll_conversation (conversation_id),
    INDEX idx_poll_message (message_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS poll_options (
    id INT PRIMARY KEY AUTO_INCREMENT,
    poll_id INT NOT NULL,
    option_text VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (poll_id) REFERENCES polls(id) ON DELETE CASCADE,
    INDEX idx_poll_option (poll_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS poll_votes (
    id INT PRIMARY KEY AUTO_INCREMENT,
    poll_id INT NOT NULL,
    option_id INT NOT NULL,
    user_id INT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_poll_vote (poll_id, option_id, user_id),
    INDEX idx_poll_vote_poll (poll_id),
    INDEX idx_poll_vote_user (user_id),
    FOREIGN KEY (poll_id) REFERENCES polls(id) ON DELETE CASCADE,
    FOREIGN KEY (option_id) REFERENCES poll_options(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
