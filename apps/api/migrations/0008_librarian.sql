-- Migration 0008: the Librarian (milestone 8). The activity log with undo data, the Bulletin,
-- Acquisitions, Membership and the learned interest profile; queue rank and "dismissed" on items.

-- Queue order from the daily review (1 is first; NULL until ranked) and the kept-or-dismissed
-- property of the item model. A dismissed item stays in the library and in search.
ALTER TABLE items ADD COLUMN queue_rank INTEGER;
ALTER TABLE items ADD COLUMN dismissed INTEGER NOT NULL DEFAULT 0;

-- Replay from cursor zero stays complete for items saved before this migration (decision 111).
INSERT INTO changes (user_id, entity, entity_id, op, fields, created_at)
SELECT user_id, 'item', id, 'upsert', '{"queueRank":null,"dismissed":false}', updated_at
FROM items WHERE deleted_at IS NULL;

-- When the Librarian next reviews this user's queue (decision 41); NULL means due now.
ALTER TABLE users ADD COLUMN librarian_review_at INTEGER;

-- Every action an agent role takes on the library, with its reason and what undoes it.
CREATE TABLE activities (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('librarian', 'publicist')),
  action TEXT NOT NULL,                 -- move_to_stacks, rerank_queue, set_tags, ...
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  summary TEXT NOT NULL,                -- one line for the owner
  reason TEXT NOT NULL,
  undo TEXT NOT NULL,                   -- JSON: the steps that put back what the action changed
  run_id TEXT,                          -- the agent run it belongs to, when there was one
  undone_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX activities_user_created ON activities(user_id, created_at DESC, id);

CREATE TABLE bulletin_entries (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('insight', 'connection', 'change_summary', 'question', 'answer')),
  body TEXT NOT NULL,
  refs TEXT NOT NULL DEFAULT '[]',      -- JSON: [{ type: item|highlight|topic|acquisition|activity, id }]
  reply TEXT,                           -- the owner's reply, which steers the Librarian
  replied_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX bulletin_user_created ON bulletin_entries(user_id, created_at DESC, id) WHERE deleted_at IS NULL;

CREATE TABLE acquisitions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  url TEXT NOT NULL,
  title TEXT,
  reason TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('periodicals', 'reference', 'web_search')),
  entry_id TEXT REFERENCES entries(id),
  highlight_id TEXT REFERENCES highlights(id),
  state TEXT NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'accepted', 'declined', 'withdrawn')),
  item_id TEXT REFERENCES items(id),
  decided_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX acquisitions_user_state ON acquisitions(user_id, state, created_at DESC);
-- One open or decided suggestion per address: a declined one is remembered and never proposed again.
CREATE UNIQUE INDEX acquisitions_user_url ON acquisitions(user_id, url) WHERE state != 'withdrawn';

-- Membership: structured settings and the Notes to the Librarian, one row per user.
CREATE TABLE memberships (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  settings TEXT NOT NULL DEFAULT '{}',  -- JSON, see packages/schema (MembershipSettings)
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- The learned interest profile: weights in [-1, 1] per Topic, author and site. `learned` is
-- recomputed from behaviour events; `adjustment` is what the Librarian added when steered;
-- `correction`, when set, is the owner's and wins.
CREATE TABLE interests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('topic', 'author', 'site')),
  key TEXT NOT NULL,
  learned REAL NOT NULL DEFAULT 0,
  evidence INTEGER NOT NULL DEFAULT 0,  -- how many events the learned weight rests on
  adjustment REAL NOT NULL DEFAULT 0,
  correction REAL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX interests_user_key ON interests(user_id, kind, key COLLATE NOCASE);
