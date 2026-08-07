-- Task 9: device-based block rules

ALTER TABLE user_ip_rules
    MODIFY COLUMN ip_address VARCHAR(45) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS device_id VARCHAR(64) DEFAULT NULL;
