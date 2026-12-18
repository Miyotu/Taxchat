-- ============================================
-- FlexChat Database Schema
-- Version: 0.1.0-alpha
-- Created: 19 January 2026
-- Database: MariaDB
-- ============================================

-- Create Database
CREATE DATABASE IF NOT EXISTS flexchat CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE flexchat;

-- ============================================
-- DROP EXISTING TABLES (in reverse order due to foreign keys)
-- ============================================
SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS invite_links;
DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS content_filters;
DROP TABLE IF EXISTS user_warnings;
DROP TABLE IF EXISTS system_settings;
DROP TABLE IF EXISTS feature_flags;
DROP TABLE IF EXISTS webauthn_challenges;
DROP TABLE IF EXISTS webauthn_credentials;
DROP TABLE IF EXISTS auth_attempts;
DROP TABLE IF EXISTS user_sessions;
DROP TABLE IF EXISTS notifications;
DROP TABLE IF EXISTS user_sticker_packs;
DROP TABLE IF EXISTS stickers;
DROP TABLE IF EXISTS sticker_packs;
DROP TABLE IF EXISTS call_participants;
DROP TABLE IF EXISTS call_history;
DROP TABLE IF EXISTS poll_votes;
DROP TABLE IF EXISTS poll_options;
DROP TABLE IF EXISTS polls;
DROP TABLE IF EXISTS message_stars;
DROP TABLE IF EXISTS message_reactions;
DROP TABLE IF EXISTS message_status;
DROP TABLE IF EXISTS message_edits;
DROP TABLE IF EXISTS messages;
DROP TABLE IF EXISTS contact_tag_map;
DROP TABLE IF EXISTS contact_tags;
DROP TABLE IF EXISTS user_reports;
DROP TABLE IF EXISTS voice_states;
DROP TABLE IF EXISTS voice_channels;
DROP TABLE IF EXISTS member_roles;
DROP TABLE IF EXISTS group_roles;
DROP TABLE IF EXISTS conversation_members;
DROP TABLE IF EXISTS conversations;
DROP TABLE IF EXISTS contacts;
DROP TABLE IF EXISTS blocked_users;
DROP TABLE IF EXISTS user_settings;
DROP TABLE IF EXISTS email_change_requests;
DROP TABLE IF EXISTS user_subscriptions;
DROP TABLE IF EXISTS premium_plans;
DROP TABLE IF EXISTS users;

SET FOREIGN_KEY_CHECKS = 1;

-- ============================================
-- USERS TABLE
-- ============================================
CREATE TABLE users (
    id INT PRIMARY KEY AUTO_INCREMENT,
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    date_of_birth DATE DEFAULT NULL,
    password_hash VARCHAR(255) NOT NULL,
    display_name VARCHAR(100),
    avatar_url VARCHAR(255) DEFAULT NULL,
    status ENUM('online', 'offline', 'busy', 'away') DEFAULT 'offline',
    custom_status VARCHAR(100) DEFAULT NULL,
    bio TEXT,
    last_seen DATETIME DEFAULT CURRENT_TIMESTAMP,
    is_verified BOOLEAN DEFAULT FALSE,
    is_bot BOOLEAN NOT NULL DEFAULT FALSE, -- resmî sunucu botunun hesabı
    badge_label VARCHAR(50) DEFAULT NULL,
    badge_color VARCHAR(20) DEFAULT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    failed_login_attempts INT DEFAULT 0,
    locked_until DATETIME DEFAULT NULL,
    last_failed_login_at DATETIME DEFAULT NULL,
    two_factor_enabled BOOLEAN DEFAULT FALSE,
    two_factor_secret VARCHAR(255) DEFAULT NULL,
    two_factor_backup_codes TEXT DEFAULT NULL,
    two_factor_confirmed_at DATETIME DEFAULT NULL,
    email_verified_at DATETIME DEFAULT NULL,
    email_changed_at DATETIME DEFAULT NULL,
    email_verification_token VARCHAR(64) DEFAULT NULL,
    email_verification_expires_at DATETIME DEFAULT NULL,
    password_reset_token VARCHAR(64) DEFAULT NULL,
    password_reset_expires_at DATETIME DEFAULT NULL,
    password_reset_used_at DATETIME DEFAULT NULL,
    is_admin BOOLEAN DEFAULT FALSE,
    role ENUM('user', 'moderator', 'admin', 'superadmin') DEFAULT 'user',
    is_banned BOOLEAN DEFAULT FALSE,
    banned_until DATETIME DEFAULT NULL,
    ban_reason TEXT DEFAULT NULL,
    restricted_until DATETIME DEFAULT NULL,
    force_password_reset BOOLEAN DEFAULT FALSE,
    risk_score INT DEFAULT 0,
    last_suspicious_at DATETIME DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_username (username),
    INDEX idx_email (email),
    INDEX idx_status (status)
) ENGINE=InnoDB;

-- ============================================
-- E-MAIL CHANGE REQUESTS TABLE
-- ============================================
CREATE TABLE email_change_requests (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    current_code_hash VARCHAR(64) DEFAULT NULL,
    current_code_expires_at DATETIME DEFAULT NULL,
    current_verified_at DATETIME DEFAULT NULL,
    recovery_verified_at DATETIME DEFAULT NULL,
    new_email VARCHAR(100) DEFAULT NULL,
    new_code_hash VARCHAR(64) DEFAULT NULL,
    new_code_expires_at DATETIME DEFAULT NULL,
    attempt_count INT NOT NULL DEFAULT 0,
    expires_at DATETIME NOT NULL,
    completed_at DATETIME DEFAULT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_email_change_user_active (user_id, completed_at),
    INDEX idx_email_change_expires (expires_at)
) ENGINE=InnoDB;

-- ============================================
-- PREMIUM PLANS TABLE
-- ============================================
CREATE TABLE premium_plans (
    id INT PRIMARY KEY AUTO_INCREMENT,
    name VARCHAR(50) NOT NULL,
    slug VARCHAR(50) UNIQUE NOT NULL,
    price DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    currency VARCHAR(3) DEFAULT 'USD',
    duration_days INT NOT NULL DEFAULT 30,
    max_group_members INT DEFAULT 10,
    max_file_size BIGINT DEFAULT 26214400, -- 25MB in bytes
    features JSON,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Insert default plans
INSERT INTO premium_plans (name, slug, price, duration_days, max_group_members, max_file_size, features) VALUES
('Free', 'free', 0.00, 0, 10, 26214400, '{"themes": ["dark"], "stickers": false, "gif": true}'),
('Premium Basic', 'premium-basic', 4.99, 30, 50, 104857600, '{"themes": ["dark", "light", "purple"], "stickers": true, "gif": true, "priority_support": false}'),
('Premium Pro', 'premium-pro', 9.99, 30, 100, 524288000, '{"themes": ["dark", "light", "purple"], "stickers": true, "gif": true, "priority_support": true}'),
('Premium Ultimate', 'premium-ultimate', 19.99, 30, -1, 2147483648, '{"themes": ["dark", "light", "purple"], "stickers": true, "gif": true, "priority_support": true, "vip_badge": true}');

-- ============================================
-- USER SUBSCRIPTIONS TABLE
-- ============================================
CREATE TABLE user_subscriptions (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    plan_id INT NOT NULL,
    status ENUM('active', 'expired', 'cancelled', 'pending') DEFAULT 'active',
    payment_method VARCHAR(50),
    transaction_id VARCHAR(100),
    started_at DATETIME NOT NULL,
    expires_at DATETIME NOT NULL,
    cancelled_at DATETIME DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (plan_id) REFERENCES premium_plans(id),
    INDEX idx_user_subscription (user_id, status),
    INDEX idx_expires (expires_at)
) ENGINE=InnoDB;

-- ============================================
-- USER SETTINGS TABLE
-- ============================================
CREATE TABLE user_settings (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL UNIQUE,
    theme ENUM('dark', 'light', 'purple') DEFAULT 'dark',
    language VARCHAR(10) DEFAULT 'tr',
    notifications_enabled BOOLEAN DEFAULT TRUE,
    notification_sound BOOLEAN DEFAULT TRUE,
    show_online_status BOOLEAN DEFAULT TRUE,
    show_last_seen BOOLEAN DEFAULT TRUE,
    show_read_receipts BOOLEAN DEFAULT TRUE,
    session_timeout_minutes INT DEFAULT 0,
    location_sharing_enabled BOOLEAN DEFAULT FALSE,
    media_auto_download BOOLEAN DEFAULT FALSE,
    require_trusted_devices BOOLEAN DEFAULT FALSE,
    ip_allowlist_enabled BOOLEAN DEFAULT FALSE,
    ip_blocklist_enabled BOOLEAN DEFAULT FALSE,
    voice_push_to_talk BOOLEAN DEFAULT FALSE,
    voice_activation_threshold INT DEFAULT 35,
    voice_bitrate INT DEFAULT 64000,
    voice_echo_cancellation BOOLEAN DEFAULT TRUE,
    voice_noise_suppression BOOLEAN DEFAULT TRUE,
    voice_auto_gain BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================
-- FEATURE FLAGS TABLE
-- ============================================
CREATE TABLE feature_flags (
    id INT PRIMARY KEY AUTO_INCREMENT,
    flag_key VARCHAR(100) NOT NULL UNIQUE,
    enabled BOOLEAN DEFAULT FALSE,
    description VARCHAR(255) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_feature_flags_key (flag_key)
) ENGINE=InnoDB;

-- ============================================
-- SYSTEM SETTINGS TABLE
-- ============================================
CREATE TABLE system_settings (
    id INT PRIMARY KEY AUTO_INCREMENT,
    setting_key VARCHAR(100) NOT NULL UNIQUE,
    setting_value MEDIUMTEXT DEFAULT NULL,
    value_type ENUM('string', 'number', 'boolean', 'json') DEFAULT 'string',
    description VARCHAR(255) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_system_settings_key (setting_key)
) ENGINE=InnoDB;

-- ============================================
-- USER WARNINGS TABLE
-- ============================================
CREATE TABLE user_warnings (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    title VARCHAR(120) NOT NULL,
    message TEXT NOT NULL,
    severity ENUM('info', 'warning', 'critical') DEFAULT 'warning',
    is_active BOOLEAN DEFAULT TRUE,
    expires_at DATETIME DEFAULT NULL,
    created_by INT DEFAULT NULL,
    dismissed_at DATETIME DEFAULT NULL,
    dismissed_by INT DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (dismissed_by) REFERENCES users(id) ON DELETE SET NULL,
    INDEX idx_user_warnings_user (user_id, is_active)
) ENGINE=InnoDB;

-- ============================================
-- CONTENT FILTERS TABLE
-- ============================================
CREATE TABLE content_filters (
    id INT PRIMARY KEY AUTO_INCREMENT,
    pattern VARCHAR(255) NOT NULL,
    filter_type ENUM('keyword', 'regex') DEFAULT 'keyword',
    action_type ENUM('flag', 'block') DEFAULT 'flag',
    case_sensitive BOOLEAN DEFAULT FALSE,
    created_by INT DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ============================================
-- USER IP RULES TABLE
-- ============================================
CREATE TABLE user_ip_rules (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    rule_type ENUM('allow', 'block') NOT NULL,
    ip_address VARCHAR(45) NOT NULL,
    label VARCHAR(100) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE KEY uniq_user_ip_rule (user_id, rule_type, ip_address),
    INDEX idx_user_ip_rule (user_id, rule_type)
) ENGINE=InnoDB;

-- ============================================
-- BLOCKED USERS TABLE
-- ============================================
CREATE TABLE blocked_users (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    blocked_user_id INT NOT NULL,
    reason VARCHAR(255) DEFAULT NULL,
    blocked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (blocked_user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE KEY unique_block (user_id, blocked_user_id),
    INDEX idx_blocked_by (user_id)
) ENGINE=InnoDB;

-- ============================================
-- CONTACTS TABLE
-- ============================================
CREATE TABLE contacts (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    contact_id INT NOT NULL,
    nickname VARCHAR(100) DEFAULT NULL,
    is_favorite BOOLEAN DEFAULT FALSE,
    note VARCHAR(255) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (contact_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE KEY unique_contact (user_id, contact_id),
    INDEX idx_user_contacts (user_id)
) ENGINE=InnoDB;

-- ============================================
-- CONVERSATIONS TABLE
-- ============================================
CREATE TABLE conversations (
    id INT PRIMARY KEY AUTO_INCREMENT,
    type ENUM('private', 'group') NOT NULL DEFAULT 'private',
    name VARCHAR(100) DEFAULT NULL,
    description TEXT DEFAULT NULL,
    avatar_url VARCHAR(255) DEFAULT NULL,
    created_by INT,
    max_members INT DEFAULT 10,
    admin_settings JSON NULL, -- yönetim panelindeki kurallar
    is_active BOOLEAN DEFAULT TRUE,
    last_message_at DATETIME DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
    INDEX idx_type (type),
    INDEX idx_last_message (last_message_at)
) ENGINE=InnoDB;

-- ============================================
-- CONVERSATION MEMBERS TABLE
-- ============================================
CREATE TABLE conversation_members (
    id INT PRIMARY KEY AUTO_INCREMENT,
    conversation_id INT NOT NULL,
    user_id INT NOT NULL,
    role ENUM('owner', 'admin', 'moderator', 'member') DEFAULT 'member',
    nickname VARCHAR(100) DEFAULT NULL,
    notifications_enabled BOOLEAN DEFAULT TRUE,
    is_muted BOOLEAN DEFAULT FALSE,
    muted_until DATETIME DEFAULT NULL,
    joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    left_at DATETIME DEFAULT NULL,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE KEY unique_member (conversation_id, user_id),
    INDEX idx_conversation_members (conversation_id),
    INDEX idx_user_conversations (user_id)
) ENGINE=InnoDB;

-- ============================================
-- GROUP ROLES TABLE (Custom roles for groups)
-- ============================================
CREATE TABLE group_roles (
    id INT PRIMARY KEY AUTO_INCREMENT,
    conversation_id INT NOT NULL,
    name VARCHAR(50) NOT NULL,
    color VARCHAR(7) DEFAULT '#ffffff',
    position INT DEFAULT 0,
    permissions JSON,
    is_default BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
    INDEX idx_conversation_roles (conversation_id)
) ENGINE=InnoDB;

-- Default permissions JSON structure:
-- {
--   "send_messages": true,
--   "delete_messages": false,
--   "kick_members": false,
--   "ban_members": false,
--   "manage_roles": false,
--   "manage_group": false,
--   "invite_members": true,
--   "pin_messages": false,
--   "start_voice_call": true,
--   "start_video_call": true,
--   "share_screen": true,
--   "share_files": true
-- }

-- ============================================
-- MEMBER ROLES TABLE (Assign roles to members)
-- ============================================
CREATE TABLE member_roles (
    id INT PRIMARY KEY AUTO_INCREMENT,
    member_id INT NOT NULL,
    role_id INT NOT NULL,
    assigned_by INT DEFAULT NULL,
    assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (member_id) REFERENCES conversation_members(id) ON DELETE CASCADE,
    FOREIGN KEY (role_id) REFERENCES group_roles(id) ON DELETE CASCADE,
    FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL,
    UNIQUE KEY unique_member_role (member_id, role_id)
) ENGINE=InnoDB;

-- ============================================
-- MESSAGES TABLE
-- ============================================
CREATE TABLE messages (
    id INT PRIMARY KEY AUTO_INCREMENT,
    conversation_id INT NOT NULL,
    sender_id INT NOT NULL,
    content TEXT,
    message_type ENUM('text', 'image', 'video', 'file', 'audio', 'gif', 'sticker', 'poll', 'system') DEFAULT 'text',
    file_url VARCHAR(500) DEFAULT NULL,
    file_name VARCHAR(255) DEFAULT NULL,
    file_size BIGINT DEFAULT NULL,
    file_mime_type VARCHAR(100) DEFAULT NULL,
    reply_to_id INT DEFAULT NULL,
    forwarded_from_id INT DEFAULT NULL,
    is_edited BOOLEAN DEFAULT FALSE,
    edited_at DATETIME DEFAULT NULL,
    is_deleted BOOLEAN DEFAULT FALSE,
    deleted_at DATETIME DEFAULT NULL,
    deleted_content TEXT DEFAULT NULL,
    is_pinned BOOLEAN DEFAULT FALSE,
    pinned_at DATETIME DEFAULT NULL,
    pinned_by INT DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
    FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (reply_to_id) REFERENCES messages(id) ON DELETE SET NULL,
    FOREIGN KEY (forwarded_from_id) REFERENCES messages(id) ON DELETE SET NULL,
    FOREIGN KEY (pinned_by) REFERENCES users(id) ON DELETE SET NULL,
    INDEX idx_conversation_messages (conversation_id, created_at),
    INDEX idx_sender_messages (sender_id)
) ENGINE=InnoDB;

-- ============================================
-- MESSAGE EDIT HISTORY TABLE
-- Content fields use the same application-level AES-256-GCM encryption as messages.content.
-- ============================================
CREATE TABLE message_edits (
    id INT PRIMARY KEY AUTO_INCREMENT,
    message_id INT NOT NULL,
    conversation_id INT NOT NULL,
    editor_id INT NOT NULL,
    old_content TEXT DEFAULT NULL,
    new_content TEXT DEFAULT NULL,
    edited_at DATETIME NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
    FOREIGN KEY (editor_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_message_edit_history (message_id, edited_at),
    INDEX idx_message_edit_editor (editor_id)
) ENGINE=InnoDB;

-- ============================================
-- MESSAGE STATUS TABLE (Read receipts)
-- ============================================
CREATE TABLE message_status (
    id INT PRIMARY KEY AUTO_INCREMENT,
    message_id INT NOT NULL,
    user_id INT NOT NULL,
    status ENUM('sent', 'delivered', 'read') DEFAULT 'sent',
    delivered_at DATETIME DEFAULT NULL,
    read_at DATETIME DEFAULT NULL,
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE KEY unique_message_status (message_id, user_id),
    INDEX idx_message_status (message_id)
) ENGINE=InnoDB;

-- ============================================
-- MESSAGE REACTIONS TABLE
-- ============================================
CREATE TABLE message_reactions (
    id INT PRIMARY KEY AUTO_INCREMENT,
    message_id INT NOT NULL,
    user_id INT NOT NULL,
    emoji VARCHAR(50) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE KEY unique_reaction (message_id, user_id, emoji),
    INDEX idx_message_reactions (message_id)
) ENGINE=InnoDB;

-- ============================================
-- CALL HISTORY TABLE
-- ============================================
CREATE TABLE call_history (
    id INT PRIMARY KEY AUTO_INCREMENT,
    conversation_id INT NOT NULL,
    caller_id INT NOT NULL,
    call_type ENUM('voice', 'video', 'group_voice', 'group_video', 'screen_share') NOT NULL,
    status ENUM('ringing', 'ongoing', 'ended', 'missed', 'declined', 'busy', 'failed') NOT NULL DEFAULT 'ringing',
    started_at DATETIME DEFAULT NULL,
    answered_at DATETIME DEFAULT NULL,
    ended_at DATETIME DEFAULT NULL,
    duration INT DEFAULT 0,
    end_reason VARCHAR(50) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
    FOREIGN KEY (caller_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_conversation_calls (conversation_id),
    INDEX idx_caller_calls (caller_id)
) ENGINE=InnoDB;

-- ============================================
-- CALL PARTICIPANTS TABLE
-- ============================================
CREATE TABLE call_participants (
    id INT PRIMARY KEY AUTO_INCREMENT,
    call_id INT NOT NULL,
    user_id INT NOT NULL,
    status ENUM('ringing', 'joined', 'left', 'declined', 'missed') DEFAULT 'ringing',
    joined_at DATETIME DEFAULT NULL,
    left_at DATETIME DEFAULT NULL,
    is_muted BOOLEAN DEFAULT FALSE,
    is_video_off BOOLEAN DEFAULT FALSE,
    is_screen_sharing BOOLEAN DEFAULT FALSE,
    FOREIGN KEY (call_id) REFERENCES call_history(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE KEY unique_participant (call_id, user_id)
) ENGINE=InnoDB;

-- ============================================
-- STICKER PACKS TABLE
-- ============================================
CREATE TABLE sticker_packs (
    id INT PRIMARY KEY AUTO_INCREMENT,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    thumbnail_url VARCHAR(255),
    is_premium BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ============================================
-- STICKERS TABLE
-- ============================================
CREATE TABLE stickers (
    id INT PRIMARY KEY AUTO_INCREMENT,
    pack_id INT NOT NULL,
    name VARCHAR(100),
    file_url VARCHAR(255) NOT NULL,
    emoji VARCHAR(50),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (pack_id) REFERENCES sticker_packs(id) ON DELETE CASCADE,
    INDEX idx_pack_stickers (pack_id)
) ENGINE=InnoDB;

-- ============================================
-- USER STICKER PACKS TABLE (Owned packs)
-- ============================================
CREATE TABLE user_sticker_packs (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    pack_id INT NOT NULL,
    added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (pack_id) REFERENCES sticker_packs(id) ON DELETE CASCADE,
    UNIQUE KEY unique_user_pack (user_id, pack_id)
) ENGINE=InnoDB;

-- ============================================
-- NOTIFICATIONS TABLE
-- ============================================
CREATE TABLE notifications (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    type ENUM('message', 'call', 'group_invite', 'friend_request', 'system') NOT NULL,
    title VARCHAR(255) NOT NULL,
    body TEXT,
    data JSON,
    is_read BOOLEAN DEFAULT FALSE,
    read_at DATETIME DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_user_notifications (user_id, is_read),
    INDEX idx_notification_date (created_at)
) ENGINE=InnoDB;

-- ============================================
-- USER SESSIONS TABLE (For managing active sessions)
-- ============================================
CREATE TABLE user_sessions (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    session_id VARCHAR(64) NOT NULL UNIQUE,
    token_hash VARCHAR(255) NOT NULL,
    device_id VARCHAR(64) DEFAULT NULL,
    device_info VARCHAR(255),
    device_name VARCHAR(100),
    app_name VARCHAR(100),
    ip_address VARCHAR(45),
    is_trusted BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    approval_token_hash VARCHAR(64) DEFAULT NULL,
    approval_expires_at DATETIME DEFAULT NULL,
    approved_at DATETIME DEFAULT NULL,
    refresh_token_hash VARCHAR(64) DEFAULT NULL,
    previous_refresh_token_hash VARCHAR(64) DEFAULT NULL,
    refresh_expires_at DATETIME DEFAULT NULL,
    refresh_rotated_at DATETIME DEFAULT NULL,
    reauthenticated_at DATETIME DEFAULT NULL,
    history_hidden BOOLEAN NOT NULL DEFAULT FALSE,
    last_activity DATETIME DEFAULT CURRENT_TIMESTAMP,
    expires_at DATETIME NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_user_sessions (user_id, is_active),
    INDEX idx_token (token_hash),
    INDEX idx_session_id (session_id),
    INDEX idx_device_id (device_id),
    INDEX idx_approval_token (approval_token_hash),
    INDEX idx_refresh_token (refresh_token_hash),
    INDEX idx_reauth_at (reauthenticated_at)
) ENGINE=InnoDB;

-- ============================================
-- MESSAGE STARS TABLE
-- ============================================
CREATE TABLE message_stars (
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

-- ============================================
-- CONTACT TAGS TABLE
-- ============================================
CREATE TABLE contact_tags (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    name VARCHAR(50) NOT NULL,
    color VARCHAR(20) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_contact_tag (user_id, name),
    INDEX idx_contact_tag_user (user_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE contact_tag_map (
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

-- ============================================
-- USER REPORTS TABLE
-- ============================================
CREATE TABLE user_reports (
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

-- ============================================
-- POLLS TABLES
-- ============================================
CREATE TABLE polls (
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

CREATE TABLE poll_options (
    id INT PRIMARY KEY AUTO_INCREMENT,
    poll_id INT NOT NULL,
    option_text VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (poll_id) REFERENCES polls(id) ON DELETE CASCADE,
    INDEX idx_poll_option (poll_id)
) ENGINE=InnoDB;

CREATE TABLE poll_votes (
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

-- ============================================
-- AUTH ATTEMPTS TABLE (Brute force tracking)
-- ============================================
CREATE TABLE auth_attempts (
    id INT PRIMARY KEY AUTO_INCREMENT,
    attempt_type ENUM('ip', 'email') NOT NULL,
    identifier VARCHAR(190) NOT NULL,
    attempts INT DEFAULT 0,
    first_attempt_at DATETIME DEFAULT NULL,
    last_attempt_at DATETIME DEFAULT NULL,
    locked_until DATETIME DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_auth_attempt (attempt_type, identifier),
    INDEX idx_auth_locked (locked_until)
) ENGINE=InnoDB;

-- ============================================
-- WEBAUTHN CREDENTIALS TABLE (Passkeys)
-- ============================================
CREATE TABLE webauthn_credentials (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    credential_id VARCHAR(255) NOT NULL,
    public_key TEXT NOT NULL,
    counter INT DEFAULT 0,
    transports TEXT DEFAULT NULL,
    device_name VARCHAR(100) DEFAULT NULL,
    aaguid VARCHAR(36) DEFAULT NULL,
    device_type VARCHAR(30) DEFAULT NULL,
    backup_state BOOLEAN DEFAULT NULL,
    last_used_at DATETIME DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE KEY uniq_webauthn_credential (credential_id),
    INDEX idx_webauthn_user (user_id)
) ENGINE=InnoDB;

-- ============================================
-- WEBAUTHN CHALLENGES TABLE
-- ============================================
CREATE TABLE webauthn_challenges (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT NOT NULL,
    challenge VARCHAR(255) NOT NULL,
    challenge_type ENUM('registration', 'authentication') NOT NULL,
    expires_at DATETIME NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_webauthn_challenge_user (user_id, challenge_type),
    INDEX idx_webauthn_challenge_exp (expires_at)
) ENGINE=InnoDB;

-- ============================================
-- AUDIT LOG TABLE (For tracking important actions)
-- ============================================
CREATE TABLE audit_logs (
    id INT PRIMARY KEY AUTO_INCREMENT,
    user_id INT DEFAULT NULL,
    action VARCHAR(100) NOT NULL,
    target_type VARCHAR(50) DEFAULT NULL,
    target_id INT DEFAULT NULL,
    ip_address VARCHAR(45) DEFAULT NULL,
    user_agent VARCHAR(255) DEFAULT NULL,
    metadata TEXT DEFAULT NULL,
    success BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
    INDEX idx_audit_user (user_id),
    INDEX idx_audit_action (action),
    INDEX idx_audit_date (created_at)
) ENGINE=InnoDB;

-- ============================================
-- INVITE LINKS TABLE (Single-use / expiring)
-- ============================================
CREATE TABLE invite_links (
    id INT PRIMARY KEY AUTO_INCREMENT,
    conversation_id INT NOT NULL,
    created_by INT NOT NULL,
    token VARCHAR(64) NOT NULL UNIQUE,
    expires_at DATETIME DEFAULT NULL,
    max_uses INT DEFAULT NULL,
    uses_count INT DEFAULT 0,
    single_use BOOLEAN DEFAULT FALSE,
    revoked_at DATETIME DEFAULT NULL,
    last_used_at DATETIME DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_invite_token (token),
    INDEX idx_invite_conversation (conversation_id),
    INDEX idx_invite_expires (expires_at),
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============================================
-- CREATE DEFAULT ADMIN USER (password: admin123)
-- ============================================
INSERT INTO users (username, email, password_hash, display_name, status, is_verified) VALUES
('admin', 'admin@chatflow.com', '$2a$10$X7UrE8xGZGLPMjPQ5t5xXe5Z1Z5Z1Z5Z1Z5Z1Z5Z1Z5Z1Z5Z1Z5Z', 'System Admin', 'offline', TRUE);

-- Create default settings for admin
INSERT INTO user_settings (user_id, theme, language) VALUES (1, 'dark', 'tr');

-- ============================================
-- VOICE CHANNELS TABLE (Discord-style voice rooms)
-- ============================================
CREATE TABLE voice_channels (
    id INT PRIMARY KEY AUTO_INCREMENT,
    conversation_id INT NOT NULL,
    name VARCHAR(100) DEFAULT 'Ses Kanalı',
    user_limit INT DEFAULT 0, -- 0 = unlimited
    bitrate INT DEFAULT 64000, -- Audio quality in bits
    lobby_enabled BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    created_by INT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
    INDEX idx_voice_channel_conversation (conversation_id)
) ENGINE=InnoDB;

-- ============================================
-- VOICE STATES TABLE (Who is in which voice channel)
-- ============================================
CREATE TABLE voice_states (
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
    UNIQUE KEY unique_user_channel (user_id), -- Bir kullanıcı aynı anda sadece bir kanalda olabilir
    INDEX idx_voice_state_channel (channel_id),
    INDEX idx_voice_state_user (user_id)
) ENGINE=InnoDB;
