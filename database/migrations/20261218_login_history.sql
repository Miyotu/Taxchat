-- Lets users clear their login history without losing device trust or usage stats.
-- The server also adds this column on start.
ALTER TABLE user_sessions
    ADD COLUMN history_hidden BOOLEAN NOT NULL DEFAULT FALSE;
