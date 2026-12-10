-- Milestone 17 (decision 328): active recall. Each highlight the owner has been asked about has a
-- schedule: when it is next due, how long the gap is, how often they remembered it or not.
CREATE TABLE recall (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  highlight_id TEXT NOT NULL REFERENCES highlights(id),
  interval_days INTEGER NOT NULL DEFAULT 0, -- 0 until first answered
  due_at INTEGER NOT NULL,
  reviews INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,      -- times the owner did not remember
  last_result TEXT,                       -- remembered or forgot
  last_reviewed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX recall_highlight ON recall (user_id, highlight_id);
CREATE INDEX recall_due ON recall (user_id, due_at);

-- Cards gain the kind `recall`. SQLite cannot change a CHECK constraint, so the table is rebuilt
-- with every row and index as it was; nothing references it.
CREATE TABLE cards_rebuilt (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN (
    'recommendation', 'acquisition', 'insight', 'contradiction', 'connection',
    'source_suggestion', 'collection_suggestion', 'encyclopedia_update', 'changes', 'question',
    'recall')),
  origin TEXT NOT NULL DEFAULT 'automatic' CHECK (origin IN ('automatic', 'chat')),
  state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'seen', 'acted', 'dismissed', 'faded')),
  body TEXT NOT NULL,
  refs TEXT NOT NULL DEFAULT '[]',
  data TEXT NOT NULL DEFAULT '{}',
  subject_type TEXT,
  subject_id TEXT,
  chat_message_id TEXT,
  day TEXT,
  notability REAL,
  run_id TEXT,
  acted_with TEXT,
  acted_at INTEGER,
  fades_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
INSERT INTO cards_rebuilt (id, user_id, kind, origin, state, body, refs, data, subject_type, subject_id,
  chat_message_id, day, notability, run_id, acted_with, acted_at, fades_at, created_at, updated_at, deleted_at)
SELECT id, user_id, kind, origin, state, body, refs, data, subject_type, subject_id,
  chat_message_id, day, notability, run_id, acted_with, acted_at, fades_at, created_at, updated_at, deleted_at
FROM cards;
DROP TABLE cards;
ALTER TABLE cards_rebuilt RENAME TO cards;
CREATE INDEX cards_user_board ON cards(user_id, state, created_at DESC, id) WHERE deleted_at IS NULL;
CREATE INDEX cards_subject ON cards(user_id, subject_type, subject_id);
CREATE INDEX cards_fading ON cards(state, fades_at) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX cards_changes_day ON cards(user_id, day) WHERE kind = 'changes' AND day IS NOT NULL;
