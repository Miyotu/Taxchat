-- Admin system migration
-- Run this in DBeaver or MySQL client

-- Add admin columns to users table (run each separately)
ALTER TABLE users ADD COLUMN is_admin BOOLEAN DEFAULT FALSE;
ALTER TABLE users ADD COLUMN role ENUM('user', 'moderator', 'admin', 'superadmin') DEFAULT 'user';

-- Set talbayrak9242@gmail.com as admin
UPDATE users 
SET is_admin = TRUE, role = 'superadmin' 
WHERE email = 'talbayrak9242@gmail.com';

-- Verify
SELECT id, username, email, is_admin, role FROM users WHERE email = 'talbayrak9242@gmail.com';
