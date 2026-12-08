-- Migration 0006: media and documents (milestone 6).
-- Transcripts and the visual pass are pipeline stages; highlights on a transcript carry the time
-- they are spoken at, and highlights on a PDF the rectangles they cover on its pages.

-- Pipeline jobs gain the transcribe stage (video and audio, before enrichment) and the visual
-- stage (the visual pass over a video). SQLite cannot change a CHECK constraint, so the table is
-- rebuilt as in migration 0005.
CREATE TABLE jobs_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  item_id TEXT NOT NULL REFERENCES items(id),
  stage TEXT NOT NULL CHECK (stage IN ('snapshot', 'extract', 'transcribe', 'enrich', 'connect', 'visual')),
  target_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (item_id, stage, target_id)
);
INSERT INTO jobs_new (id, user_id, item_id, stage, target_id, status, attempts, error, created_at, updated_at)
SELECT id, user_id, item_id, stage, target_id, status, attempts, error, created_at, updated_at FROM jobs;
DROP TABLE jobs;
ALTER TABLE jobs_new RENAME TO jobs;

-- Seconds into the media (transcripts) and page rectangles as JSON (PDFs); NULL elsewhere.
ALTER TABLE highlights ADD COLUMN time_start REAL;
ALTER TABLE highlights ADD COLUMN time_end REAL;
ALTER TABLE highlights ADD COLUMN rects TEXT;

-- Replaying the change log from cursor zero rebuilds every field, including the new ones.
INSERT INTO changes (user_id, entity, entity_id, op, fields, created_at)
SELECT user_id, 'highlight', id, 'upsert', json_object('time', NULL, 'rects', NULL),
       CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM highlights WHERE deleted_at IS NULL ORDER BY created_at, id;
