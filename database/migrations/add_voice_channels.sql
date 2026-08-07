-- ============================================
-- Voice Channels Migration
-- Bu dosya mevcut verileri SİLMEZ
-- Sadece yeni tabloları ekler
-- ============================================

-- Voice Channels tablosu (eğer yoksa)
CREATE TABLE IF NOT EXISTS voice_channels (
    id INT PRIMARY KEY AUTO_INCREMENT,
    conversation_id INT NOT NULL,
    name VARCHAR(100) DEFAULT 'Ses Kanalı',
    user_limit INT DEFAULT 0,
    bitrate INT DEFAULT 64000,
    is_active BOOLEAN DEFAULT TRUE,
    created_by INT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
    INDEX idx_conversation (conversation_id),
    INDEX idx_active (is_active)
) ENGINE=InnoDB;

-- Voice States tablosu (eğer yoksa)
CREATE TABLE IF NOT EXISTS voice_states (
    id INT PRIMARY KEY AUTO_INCREMENT,
    channel_id INT NOT NULL,
    user_id INT NOT NULL,
    is_muted BOOLEAN DEFAULT FALSE,
    is_deafened BOOLEAN DEFAULT FALSE,
    is_self_muted BOOLEAN DEFAULT FALSE,
    is_self_deafened BOOLEAN DEFAULT FALSE,
    is_streaming BOOLEAN DEFAULT FALSE,
    is_video_on BOOLEAN DEFAULT FALSE,
    joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (channel_id) REFERENCES voice_channels(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE KEY unique_user_channel (user_id),
    INDEX idx_channel (channel_id),
    INDEX idx_user (user_id)
) ENGINE=InnoDB;

-- Sonuç mesajı
SELECT 'Voice Channels tabloları başarıyla eklendi!' AS result;
