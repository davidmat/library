-- Migration 0013: links made at capture (decision 198). A saved thread that links to an article
-- saves the article as its own item and links the two. Such a link is a fact of the capture, not
-- a model's judgement, so `decided_by` gains 'capture', and the catalogue gains the type
-- `links_to`, which the highlight-linking cascade never proposes.

CREATE TABLE links_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  source_type TEXT NOT NULL CHECK (source_type IN ('highlight', 'item', 'concept_page')),
  source_id TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('highlight', 'item', 'concept_page')),
  target_id TEXT NOT NULL,
  relation_type_id TEXT NOT NULL REFERENCES relation_types(id),
  explanation TEXT NOT NULL,
  evidence TEXT NOT NULL,               -- JSON: {"source": quote, "target": quote}
  confidence REAL NOT NULL,
  decided_by TEXT NOT NULL CHECK (decided_by IN ('decision', 'generative', 'capture')),
  dismissed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
INSERT INTO links_new SELECT id, user_id, source_type, source_id, target_type, target_id,
  relation_type_id, explanation, evidence, confidence, decided_by, dismissed_at, created_at,
  updated_at, deleted_at FROM links;
DROP TABLE links;
ALTER TABLE links_new RENAME TO links;
CREATE UNIQUE INDEX links_pair ON links(user_id, source_type, source_id, target_type, target_id)
  WHERE deleted_at IS NULL;
CREATE INDEX links_target ON links(user_id, target_type, target_id);

INSERT INTO relation_types (id, user_id, key, name, definition, added_by, created_at, updated_at) VALUES
  ('rel-links-to', NULL, 'links_to', 'links to', 'A shares or points to B: the article a saved thread links to', 'seed', 0, 0);
