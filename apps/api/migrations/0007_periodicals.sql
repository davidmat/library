-- Migration 0007: Periodicals (milestone 7). A source is a subscription through a connector
-- (packages/sources); an entry is one incoming piece and is not an item until saved.

CREATE TABLE sources (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,                   -- the connector's kind
  address TEXT NOT NULL,
  title TEXT,
  site_url TEXT,
  settings TEXT NOT NULL DEFAULT '{}',  -- JSON, the connector's settings
  cursor TEXT,                          -- JSON, what the connector's last check reported
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ok', 'failing')),
  error TEXT,
  failures INTEGER NOT NULL DEFAULT 0,  -- failed checks in a row; spaces out the next ones
  last_checked_at INTEGER,
  next_check_at INTEGER NOT NULL,
  check_started_at INTEGER,             -- a check in progress holds the source until this plus a lease
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE UNIQUE INDEX sources_user_address ON sources(user_id, kind, address) WHERE deleted_at IS NULL;
CREATE INDEX sources_due ON sources(next_check_at) WHERE deleted_at IS NULL;

CREATE TABLE entries (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  source_id TEXT NOT NULL REFERENCES sources(id),
  key TEXT NOT NULL,                    -- the connector's identity for the entry within its source
  url TEXT NOT NULL,
  title TEXT,
  author TEXT,
  published_at INTEGER,
  summary TEXT,
  content TEXT,                         -- plain text; cleared when the entry expires
  state TEXT NOT NULL DEFAULT 'unread'
    CHECK (state IN ('unread', 'read', 'promoted', 'saved', 'expired')),
  item_id TEXT REFERENCES items(id),
  sort_at INTEGER NOT NULL,             -- published time, or arrival when unknown or in the future
  expires_at INTEGER NOT NULL,          -- arrival plus 30 days; ignored once saved or promoted
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
-- Expired and removed entries keep their row, so a feed that still lists them does not bring them back.
CREATE UNIQUE INDEX entries_source_key ON entries(source_id, key);
CREATE INDEX entries_user_sort ON entries(user_id, sort_at DESC, id) WHERE deleted_at IS NULL;
CREATE INDEX entries_expiry ON entries(expires_at) WHERE state IN ('unread', 'read');
