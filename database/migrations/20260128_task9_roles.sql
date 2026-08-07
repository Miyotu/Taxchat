-- Task 9: extend user roles

ALTER TABLE users
    MODIFY COLUMN role ENUM('user', 'moderator', 'support', 'read-only', 'admin', 'superadmin') DEFAULT 'user';
