-- Admin rules per server and group, and badge rarity. server.js adds the same columns at startup.
ALTER TABLE community_servers ADD COLUMN admin_settings JSON NULL;
ALTER TABLE conversations ADD COLUMN admin_settings JSON NULL;
ALTER TABLE badges ADD COLUMN rarity VARCHAR(20) NOT NULL DEFAULT 'common';
