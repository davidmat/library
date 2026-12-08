-- The admin page for AI settings (decision 179).

-- Admins may change settings that apply to every account. The owner is the first account made in
-- each environment, so that account becomes the admin.
ALTER TABLE users ADD COLUMN admin INTEGER NOT NULL DEFAULT 0;
UPDATE users SET admin = 1
WHERE id = (SELECT id FROM users WHERE deleted_at IS NULL ORDER BY created_at, id LIMIT 1);

-- The model behind a workload alias, as an admin set it, laid over the Worker's configuration.
-- Settings are not per user: one deployment calls one model per alias.
CREATE TABLE ai_settings (
  workload TEXT PRIMARY KEY,
  setting TEXT NOT NULL,                -- JSON: kind, model, price and the model's request options
  updated_by TEXT NOT NULL REFERENCES users(id),
  updated_at INTEGER NOT NULL
);

-- Re-embedding one account's library after the embedding model changed. `kind` is the kind of
-- vector being written (item, highlight, note, concept_page) and `cursor` the last id written;
-- kind 'done' when finished. Meaning-based search uses keywords only while a run is unfinished.
CREATE TABLE reembeds (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  model TEXT NOT NULL,
  kind TEXT NOT NULL,
  cursor TEXT NOT NULL DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER NOT NULL,
  finished_at INTEGER
);
