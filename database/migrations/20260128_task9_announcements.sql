-- Task 9: Announcements + read tracking

CREATE TABLE IF NOT EXISTS announcements (
    id INT PRIMARY KEY AUTO_INCREMENT,
    title VARCHAR(255) NOT NULL,
    body TEXT NOT NULL,
    created_by INT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_announcement_created (created_at),
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

ALTER TABLE notifications
    ADD COLUMN IF NOT EXISTS announcement_id INT DEFAULT NULL;

CREATE INDEX idx_notifications_announcement ON notifications (announcement_id, user_id, is_read);

ALTER TABLE notifications
    ADD CONSTRAINT fk_notifications_announcement
    FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE SET NULL;
