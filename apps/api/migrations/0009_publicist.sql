-- Migration 0009: the Publicist (milestone 9). Pitches, drafts and when each user's next pitch
-- run is due. Both tables are synced entities and soft-deleted.

-- When the Publicist next looks for pitches for this user; NULL means due now.
ALTER TABLE users ADD COLUMN publicist_pitch_at INTEGER;

CREATE TABLE pitches (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  run_id TEXT,                          -- the Publicist run that wrote it
  angle TEXT NOT NULL,
  why_now TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('x', 'linkedin', 'article')),
  topic TEXT NOT NULL,                  -- a few words; published topics are not pitched again
  claims TEXT NOT NULL DEFAULT '[]',    -- JSON: [{ text, refs: [{ type: highlight|note|item, id }] }]
  support TEXT NOT NULL DEFAULT '[]',   -- JSON: [{ type: highlight|note, id }]
  state TEXT NOT NULL DEFAULT 'checking'
    CHECK (state IN ('checking', 'ready', 'withheld', 'dismissed', 'drafted', 'published')),
  verdicts TEXT NOT NULL DEFAULT '[]',  -- JSON: the Librarian's grounding check, one per claim
  checks INTEGER NOT NULL DEFAULT 0,    -- grounding checks asked for so far
  checked_at INTEGER,
  withheld_reason TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX pitches_user_state ON pitches(user_id, state, created_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE drafts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  pitch_id TEXT REFERENCES pitches(id), -- NULL for a draft the owner started without a pitch
  format TEXT NOT NULL CHECK (format IN ('x', 'linkedin', 'article')),
  topic TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,                   -- Markdown with citation marks such as [highlight:<id>]
  published_at INTEGER,
  published_url TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX drafts_user_updated ON drafts(user_id, updated_at DESC) WHERE deleted_at IS NULL;
-- One starter draft per pitch.
CREATE UNIQUE INDEX drafts_one_per_pitch ON drafts(pitch_id) WHERE pitch_id IS NOT NULL AND deleted_at IS NULL;
