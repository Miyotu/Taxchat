-- TEXT stops at 64 KB, which a long emoji list can exceed.
-- The server also makes this change on start.
ALTER TABLE system_settings
    MODIFY COLUMN setting_value MEDIUMTEXT NULL;
