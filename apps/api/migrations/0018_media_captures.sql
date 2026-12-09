-- Migration 0018: media captures (milestone 14, decision 217). A highlight can be a capture: an
-- image, a region of a PDF page, or a moment in a video. Its media is stored in R2 (media_key),
-- and a model writes a description of it so it can be searched. Migrations only add (decision 237).

ALTER TABLE highlights ADD COLUMN kind TEXT NOT NULL DEFAULT 'text'
  CHECK (kind IN ('text', 'image', 'pdf_region', 'video_moment'));
-- The image's address on the page or in the book it was captured from.
ALTER TABLE highlights ADD COLUMN source TEXT;
-- The stored image (captures/<user>/<highlight>) and its media type; NULL while a frame is made.
ALTER TABLE highlights ADD COLUMN media_key TEXT;
ALTER TABLE highlights ADD COLUMN media_type TEXT;
-- For a video moment: the second it was captured at.
ALTER TABLE highlights ADD COLUMN moment REAL;
ALTER TABLE highlights ADD COLUMN description TEXT;
ALTER TABLE highlights ADD COLUMN description_status TEXT
  CHECK (description_status IN ('pending', 'done', 'skipped', 'failed'));

-- Replaying the change log from cursor zero rebuilds every field, including the new ones.
INSERT INTO changes (user_id, entity, entity_id, op, fields, created_at)
SELECT user_id, 'highlight', id, 'upsert', json_object('kind', 'text', 'capture', NULL),
       CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM highlights WHERE deleted_at IS NULL ORDER BY created_at, id;
