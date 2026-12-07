-- Migration 0004: item types and Collections (milestone 4).
-- The type of an item saved before this migration follows from its URL, by the same rules as
-- itemTypeForUrl in packages/schema (src/urls.ts).

ALTER TABLE items ADD COLUMN type TEXT NOT NULL DEFAULT 'article'
  CHECK (type IN ('article', 'video', 'audio', 'tweet', 'pdf', 'epub', 'repo', 'tool'));

UPDATE items SET type = 'video'
WHERE url LIKE 'https://www.youtube.com/watch?%v=%' OR url LIKE 'https://youtube.com/watch?%v=%'
   OR url LIKE 'https://m.youtube.com/watch?%v=%' OR url LIKE 'https://youtu.be/_%'
   OR url LIKE 'https://www.youtube.com/shorts/_%';
UPDATE items SET type = 'tweet'
WHERE url GLOB 'https://x.com/*/status/[0-9]*' OR url GLOB 'https://twitter.com/*/status/[0-9]*'
   OR url GLOB 'https://www.x.com/*/status/[0-9]*' OR url GLOB 'https://www.twitter.com/*/status/[0-9]*'
   OR url GLOB 'https://mobile.twitter.com/*/status/[0-9]*';
UPDATE items SET type = 'repo'
WHERE type = 'article' AND url GLOB 'https://github.com/[A-Za-z0-9._-]*/[A-Za-z0-9._-]*'
  AND url NOT GLOB 'https://github.com/*/*/*';

-- Replaying the change log from cursor zero rebuilds every field, including the new one.
INSERT INTO changes (user_id, entity, entity_id, op, fields, created_at)
SELECT user_id, 'item', id, 'upsert', json_object('type', type),
       CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM items ORDER BY created_at, id;

CREATE TABLE collections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  not_for_publication INTEGER NOT NULL DEFAULT 0,
  used_at INTEGER NOT NULL,             -- last time an item was added; orders the save chips
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE UNIQUE INDEX collections_user_name ON collections(user_id, name COLLATE NOCASE)
  WHERE deleted_at IS NULL;

CREATE TABLE collection_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  collection_id TEXT NOT NULL REFERENCES collections(id),
  item_id TEXT NOT NULL REFERENCES items(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE UNIQUE INDEX collection_items_unique ON collection_items(collection_id, item_id)
  WHERE deleted_at IS NULL;
CREATE INDEX collection_items_item ON collection_items(user_id, item_id);
