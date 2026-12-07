-- Migration 0003: reading progress on items, highlights and notes (milestone 3).
-- Highlight positions are offsets in the content's text model (packages/reader, src/text.ts).

ALTER TABLE items ADD COLUMN progress TEXT NOT NULL DEFAULT 'unread'
  CHECK (progress IN ('unread', 'in_progress', 'done'));
ALTER TABLE items ADD COLUMN reading_offset INTEGER;
ALTER TABLE items ADD COLUMN reading_fraction REAL NOT NULL DEFAULT 0;

-- Items saved before this migration get the new fields in the change log too, so a client that
-- replays from cursor zero still rebuilds every field of every item.
INSERT INTO changes (user_id, entity, entity_id, op, fields, created_at)
SELECT user_id, 'item', id, 'upsert',
       json_object('progress', 'unread', 'readingOffset', NULL, 'readingFraction', 0),
       CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM items ORDER BY created_at, id;

CREATE TABLE highlights (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  item_id TEXT NOT NULL REFERENCES items(id),
  quote TEXT NOT NULL,                  -- exact text from the content, whitespace kept
  prefix TEXT NOT NULL,
  suffix TEXT NOT NULL,
  start_offset INTEGER,                 -- NULL when regenerated content no longer has the passage
  end_offset INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX highlights_item ON highlights(user_id, item_id);

CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  item_id TEXT NOT NULL REFERENCES items(id),
  target_type TEXT NOT NULL CHECK (target_type IN ('item', 'highlight')),
  target_id TEXT NOT NULL,              -- the item's or the highlight's ID
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX notes_item ON notes(user_id, item_id);
-- A highlight has at most one note.
CREATE UNIQUE INDEX notes_one_per_highlight ON notes(target_id)
  WHERE target_type = 'highlight' AND deleted_at IS NULL;
