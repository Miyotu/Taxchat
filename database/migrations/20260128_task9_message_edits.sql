-- Task 9: Message edit history

CREATE TABLE IF NOT EXISTS message_edits (
    id INT PRIMARY KEY AUTO_INCREMENT,
    message_id INT NOT NULL,
    conversation_id INT NOT NULL,
    editor_id INT NOT NULL,
    old_content TEXT DEFAULT NULL,
    new_content TEXT DEFAULT NULL,
    edited_at DATETIME NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_message_edits_message (message_id, edited_at),
    INDEX idx_message_edits_editor (editor_id),
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
    FOREIGN KEY (editor_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
