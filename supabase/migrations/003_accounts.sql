-- Defrag.WTF  |  Migration 003  |  Accounts and the newsletter
-- Safe to run multiple times (idempotent).
-- Run in: Supabase Dashboard -> SQL Editor -> New query -> Run.
--
-- Production and staging keep separate accounts in one database: staging uses the defrag_staging_* tables.
-- Row Level Security is on with no policies, and the public roles have no rights: only the server's
-- service role key (SUPABASE_SERVICE_KEY) can read or write these tables.

DO $$
DECLARE p TEXT;
BEGIN
  FOREACH p IN ARRAY ARRAY['defrag', 'defrag_staging'] LOOP
    EXECUTE format('
      CREATE TABLE IF NOT EXISTS %1$I (
        id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        email        TEXT NOT NULL UNIQUE,
        lang         TEXT NOT NULL DEFAULT ''en'',
        types        TEXT[] NOT NULL DEFAULT ''{}'',   -- kinds of news: SECURITY, RELEASE, ...
        stack        TEXT[] NOT NULL DEFAULT ''{}'',   -- companies and technologies, lower case
        saved        UUID[] NOT NULL DEFAULT ''{}'',   -- saved news: event ids, newest first
        digest       TEXT NOT NULL DEFAULT ''off'' CHECK (digest IN (''off'', ''daily'', ''weekly'')),
        digest_key   TEXT,                             -- the last issue sent, so nobody gets it twice
        consent_at   TIMESTAMPTZ,                      -- when the newsletter was switched on
        unsub_token  UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
        created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
      )', p || '_users');
    EXECUTE format('
      CREATE TABLE IF NOT EXISTS %1$I (
        token_hash   TEXT PRIMARY KEY,                 -- sha256 of the cookie, never the cookie itself
        user_id      UUID NOT NULL REFERENCES %2$I (id) ON DELETE CASCADE,
        expires_at   TIMESTAMPTZ NOT NULL
      )', p || '_sessions', p || '_users');
    -- for a database where an earlier version of this file was run
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS saved UUID[] NOT NULL DEFAULT ''{}''', p || '_users');
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (user_id)', p || '_sessions_user', p || '_sessions');
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (digest)', p || '_users_digest', p || '_users');
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', p || '_users');
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', p || '_sessions');
    EXECUTE format('REVOKE ALL ON %I, %I FROM anon, authenticated', p || '_users', p || '_sessions');
    EXECUTE format('GRANT ALL ON %I, %I TO service_role', p || '_users', p || '_sessions');
  END LOOP;
END $$;
