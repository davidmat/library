-- Migration 0017: Chat and Bulletin cards (milestone 13, decisions 211, 212, 228, 229).
-- The Bulletin becomes a board of cards, one record each; Bulletin entries and pending
-- Acquisitions are carried over as cards. Chat is one conversation per user, kept for 7 days.
-- `bulletin_entries` stays, unused, because migrations only add (decision 237).

CREATE TABLE cards (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN (
    'recommendation', 'acquisition', 'insight', 'contradiction', 'connection',
    'source_suggestion', 'collection_suggestion', 'encyclopedia_update', 'changes', 'question')),
  origin TEXT NOT NULL DEFAULT 'automatic' CHECK (origin IN ('automatic', 'chat')),
  state TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new', 'seen', 'acted', 'dismissed', 'faded')),
  body TEXT NOT NULL,
  refs TEXT NOT NULL DEFAULT '[]',      -- JSON: [{ type, id }]
  data TEXT NOT NULL DEFAULT '{}',      -- JSON: what the card's actions need, by kind
  subject_type TEXT,                    -- the one record the card is about, when there is one
  subject_id TEXT,
  chat_message_id TEXT,                 -- the Chat answer that shows it, for a card asked for in Chat
  day TEXT,                             -- a changes card's day (UTC, YYYY-MM-DD): one a day
  notability REAL,                      -- how notable the Librarian judged it, 0 to 1
  run_id TEXT,
  acted_with TEXT,
  acted_at INTEGER,
  fades_at INTEGER NOT NULL,            -- an untouched card fades after 7 days
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX cards_user_board ON cards(user_id, state, created_at DESC, id) WHERE deleted_at IS NULL;
CREATE INDEX cards_subject ON cards(user_id, subject_type, subject_id);
CREATE INDEX cards_fading ON cards(state, fades_at) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX cards_changes_day ON cards(user_id, day) WHERE kind = 'changes' AND day IS NOT NULL;

CREATE TABLE chat_messages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  author TEXT NOT NULL CHECK (author IN ('owner', 'librarian', 'assistant')),
  author_name TEXT,                     -- an outside assistant's name
  body TEXT NOT NULL DEFAULT '',
  outside TEXT,                         -- what an answer adds from outside the library
  citations TEXT NOT NULL DEFAULT '[]',
  steps TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('pending', 'answering', 'done', 'failed')),
  reply_to TEXT,
  card_id TEXT,                         -- the card the owner opened Chat about (Discuss)
  page_id TEXT,                         -- the answer page it was saved as
  run_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX chat_user_created ON chat_messages(user_id, created_at, id);

-- Which changes card reported an action. Earlier actions were reported as Bulletin entries.
ALTER TABLE activities ADD COLUMN card_id TEXT;
UPDATE activities SET card_id = '' WHERE card_id IS NULL;

-- Bulletin entries become cards. The Encyclopedia's insights (those naming a page) become
-- Encyclopedia update cards; change summaries become changes cards; answers to replies, insights.
INSERT INTO cards (id, user_id, kind, origin, state, body, refs, data, fades_at, created_at, updated_at, deleted_at)
SELECT id, user_id,
  CASE
    WHEN kind = 'change_summary' THEN 'changes'
    WHEN kind = 'insight' AND refs LIKE '%"type":"page"%' THEN 'encyclopedia_update'
    WHEN kind = 'answer' THEN 'insight'
    ELSE kind
  END,
  'automatic',
  CASE WHEN reply IS NOT NULL THEN 'acted' ELSE 'new' END,
  body, refs, '{}',
  CAST(strftime('%s', 'now') AS INTEGER) * 1000 + 7 * 86400000,
  created_at, updated_at, deleted_at
FROM bulletin_entries;

-- Pending Acquisitions become Acquisition cards, with the suggestion's reason as the body.
INSERT INTO cards (id, user_id, kind, origin, state, body, refs, data, subject_type, subject_id, fades_at, created_at, updated_at)
SELECT lower(hex(randomblob(16))), user_id, 'acquisition', 'automatic', 'new', reason,
  json_array(json_object('type', 'acquisition', 'id', id)), '{}', 'acquisition', id,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000 + 7 * 86400000,
  created_at, updated_at
FROM acquisitions WHERE state = 'pending' AND deleted_at IS NULL;

-- Replay from cursor zero stays complete: every card is in the change log.
INSERT INTO changes (user_id, entity, entity_id, op, fields, created_at)
SELECT user_id, 'card', id, 'upsert',
  json_object('kind', kind, 'origin', origin, 'state', state, 'body', body, 'refs', json(refs),
    'createdAt', created_at),
  updated_at
FROM cards WHERE deleted_at IS NULL;
