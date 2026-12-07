-- Migration 0002: accounts (invites, passkeys, sessions), items, snapshots, content, pipeline jobs,
-- the change log and behaviour events. Times are Unix milliseconds. Every library row carries
-- user_id and every query filters on it (docs/data-model.md, "Scoping").

CREATE TABLE invites (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,      -- SHA-256 of the one-time token; the token itself is never stored
  note TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  used_by TEXT
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  invite_id TEXT NOT NULL REFERENCES invites(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE TABLE credentials (
  id TEXT PRIMARY KEY,                  -- WebAuthn credential ID, base64url
  user_id TEXT NOT NULL REFERENCES users(id),
  public_key BLOB NOT NULL,
  counter INTEGER NOT NULL,
  transports TEXT,                      -- JSON array
  device_type TEXT,
  backed_up INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE INDEX credentials_user ON credentials(user_id);

CREATE TABLE auth_challenges (
  id TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('register', 'sign-in')),
  invite_id TEXT,
  user_id TEXT,                         -- for registration: the ID the new user will get
  expires_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,          -- SHA-256 of the cookie value
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  url TEXT NOT NULL,
  title TEXT,
  author TEXT,
  site TEXT,
  language TEXT,
  status TEXT NOT NULL CHECK (status IN ('queued', 'extracting', 'ready', 'failed')),
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX items_user_created ON items(user_id, created_at DESC);

CREATE TABLE snapshots (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  item_id TEXT NOT NULL REFERENCES items(id),
  r2_key TEXT NOT NULL,
  capture_method TEXT NOT NULL CHECK (capture_method IN ('client', 'server')),
  content_hash TEXT NOT NULL,           -- SHA-256 hex of the stored bytes
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX snapshots_item ON snapshots(user_id, item_id);

CREATE TABLE contents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  item_id TEXT NOT NULL UNIQUE REFERENCES items(id),
  blocks TEXT NOT NULL,                 -- JSON array of content blocks (packages/schema content.ts)
  extractor_name TEXT NOT NULL,
  extractor_version TEXT NOT NULL,
  quality REAL NOT NULL,
  trace TEXT,                           -- JSON: what each extraction stage did
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX contents_user ON contents(user_id);

CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  item_id TEXT NOT NULL REFERENCES items(id),
  stage TEXT NOT NULL CHECK (stage IN ('snapshot', 'extract')),
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (item_id, stage)
);

CREATE TABLE changes (
  cursor INTEGER PRIMARY KEY AUTOINCREMENT,  -- monotonic; a user's changes are those with their user_id
  user_id TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  op TEXT NOT NULL CHECK (op IN ('upsert', 'delete')),
  fields TEXT NOT NULL,                 -- JSON object of the fields this mutation set
  created_at INTEGER NOT NULL
);
CREATE INDEX changes_user_cursor ON changes(user_id, cursor);

CREATE TABLE events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,                   -- saved, opened, progress, highlighted, dismissed, accepted, declined
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  data TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX events_user_kind ON events(user_id, kind, created_at);
