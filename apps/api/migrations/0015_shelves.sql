-- Migration 0015: shelves (milestone 11, decisions 205 to 207 and 220).
-- Every item is on exactly one shelf: reading, reference, done or stacks, with when and by whom it
-- was put there. `touched_at` is the last time the owner touched it (the 30-day aging rule), and
-- `resurfaced_at` marks a Stacks item the Librarian brought back to Up next. Progress is now a
-- measure for every type: the playback position of video and audio, and the page of a PDF.
-- The old `queued`, `queued_by`, `queue_rank` and `dismissed` columns stay unused: migrations only
-- add (decision 237), and a later release removes them.

ALTER TABLE items ADD COLUMN shelf TEXT NOT NULL DEFAULT 'reading'
  CHECK (shelf IN ('reading', 'reference', 'done', 'stacks'));
ALTER TABLE items ADD COLUMN shelf_changed_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE items ADD COLUMN shelf_changed_by TEXT NOT NULL DEFAULT 'system'
  CHECK (shelf_changed_by IN ('owner', 'system', 'librarian'));
ALTER TABLE items ADD COLUMN touched_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE items ADD COLUMN resurfaced_at INTEGER;
ALTER TABLE items ADD COLUMN media_position REAL;
ALTER TABLE items ADD COLUMN page INTEGER;

-- Where existing items go, first rule that applies:
--   dismissed (by the owner or the Librarian)        -> stacks (decision 220)
--   read to the end (progress 'done')                -> done
--   in the queue                                     -> reading
--   kept out of the queue by the system (a repo, a
--   tool, or a page enrichment judged a reference)   -> reference
--   taken out of the queue by the owner, or moved
--   to the Stacks by the Librarian                   -> stacks
UPDATE items SET
  shelf = CASE
    WHEN dismissed = 1 THEN 'stacks'
    WHEN progress = 'done' THEN 'done'
    WHEN queued = 1 THEN 'reading'
    WHEN queued_by = 'system' THEN 'reference'
    ELSE 'stacks'
  END,
  shelf_changed_by = CASE WHEN queued_by = 'owner' AND dismissed = 0 THEN 'owner' ELSE 'system' END,
  shelf_changed_at = updated_at,
  touched_at = MAX(
    created_at,
    COALESCE((SELECT MAX(e.created_at) FROM events e WHERE e.user_id = items.user_id
      AND e.target_type = 'item' AND e.target_id = items.id
      AND e.kind IN ('saved', 'opened', 'progress', 'queued', 'unqueued', 'kept', 'highlighted')), 0),
    COALESCE((SELECT MAX(h.created_at) FROM highlights h WHERE h.user_id = items.user_id
      AND h.item_id = items.id), 0),
    COALESCE((SELECT MAX(n.created_at) FROM notes n WHERE n.user_id = items.user_id
      AND n.item_id = items.id), 0),
    COALESCE((SELECT MAX(ci.created_at) FROM collection_items ci WHERE ci.user_id = items.user_id
      AND ci.item_id = items.id), 0)
  ),
  queue_rank = NULL;

CREATE INDEX items_user_shelf ON items(user_id, shelf, created_at DESC);

-- The new fields go to the change log too, so a client replaying from cursor zero rebuilds them.
INSERT INTO changes (user_id, entity, entity_id, op, fields, created_at)
SELECT user_id, 'item', id, 'upsert',
       json_object('shelf', shelf, 'shelfChangedAt', shelf_changed_at,
         'shelfChangedBy', shelf_changed_by, 'touchedAt', touched_at, 'resurfaced', json('false'),
         'progress', CASE progress WHEN 'done' THEN 'finished' ELSE progress END,
         'mediaPosition', NULL, 'page', NULL),
       CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM items ORDER BY created_at, id;
