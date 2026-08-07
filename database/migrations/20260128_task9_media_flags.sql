-- Task 9: Media moderation flags

CREATE TABLE IF NOT EXISTS media_flags (
    id INT PRIMARY KEY AUTO_INCREMENT,
    message_id INT NOT NULL,
    flagged_by INT NOT NULL,
    reason TEXT DEFAULT NULL,
    status ENUM('open', 'reviewed') DEFAULT 'open',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_media_flag_message (message_id),
    INDEX idx_media_flag_status (status),
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
    FOREIGN KEY (flagged_by) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
