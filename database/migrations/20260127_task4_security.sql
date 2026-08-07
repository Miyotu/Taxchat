-- Task4: Login lockout + password security fields
ALTER TABLE users
    ADD COLUMN failed_login_attempts INT DEFAULT 0,
    ADD COLUMN locked_until DATETIME DEFAULT NULL,
    ADD COLUMN last_failed_login_at DATETIME DEFAULT NULL;
