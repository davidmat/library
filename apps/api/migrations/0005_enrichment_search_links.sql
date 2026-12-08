-- Migration 0005: enrichment, search and links (milestone 5).
-- Renditions, tags, Topics, the relationship catalogue, typed links, concept pages, the usage
-- ledger and budget, the search index, and the item flags milestone 5 needs.

-- Item properties (docs/product-spec.md, "The item model"; docs/data-model.md, "Item").
-- queued: the system sets a default from type (at save) and content (at enrichment); once the
-- owner sets it, queued_by is 'owner' and enrichment leaves it alone.
ALTER TABLE items ADD COLUMN queued INTEGER NOT NULL DEFAULT 1;
ALTER TABLE items ADD COLUMN queued_by TEXT NOT NULL DEFAULT 'system' CHECK (queued_by IN ('system', 'owner'));
ALTER TABLE items ADD COLUMN triage_score REAL;
ALTER TABLE items ADD COLUMN not_for_publication INTEGER NOT NULL DEFAULT 0;
ALTER TABLE items ADD COLUMN do_not_process INTEGER NOT NULL DEFAULT 0;
ALTER TABLE items ADD COLUMN enrichment TEXT NOT NULL DEFAULT 'pending'
  CHECK (enrichment IN ('pending', 'running', 'done', 'skipped', 'failed'));
-- A site extractor or the URL settled the type, so enrichment does not ask for it.
ALTER TABLE items ADD COLUMN type_settled INTEGER NOT NULL DEFAULT 0;

UPDATE items SET queued = 0 WHERE type IN ('repo', 'tool');
UPDATE items SET type_settled = 1 WHERE type <> 'article';

INSERT INTO changes (user_id, entity, entity_id, op, fields, created_at)
SELECT user_id, 'item', id, 'upsert',
       json_object('queued', json(CASE WHEN queued = 1 THEN 'true' ELSE 'false' END),
                   'triageScore', NULL, 'notForPublication', json('false'),
                   'doNotProcess', json('false'), 'enrichment', 'pending'),
       CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM items ORDER BY created_at, id;

-- Pipeline jobs gain the enrich stage (per item) and the connect stage (per highlight, in
-- target_id). SQLite cannot change a CHECK constraint, so the table is rebuilt.
CREATE TABLE jobs_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  item_id TEXT NOT NULL REFERENCES items(id),
  stage TEXT NOT NULL CHECK (stage IN ('snapshot', 'extract', 'enrich', 'connect')),
  target_id TEXT NOT NULL DEFAULT '',   -- the highlight, for connect jobs
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (item_id, stage, target_id)
);
INSERT INTO jobs_new (id, user_id, item_id, stage, target_id, status, attempts, error, created_at, updated_at)
SELECT id, user_id, item_id, stage, '', status, attempts, error, created_at, updated_at FROM jobs;
DROP TABLE jobs;
ALTER TABLE jobs_new RENAME TO jobs;

-- Notes attach to a highlight, an item or a concept page (decision 23). Concept page notes have
-- no item, so item_id becomes nullable; rebuilt for the same reason as jobs.
CREATE TABLE notes_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  item_id TEXT REFERENCES items(id),
  target_type TEXT NOT NULL CHECK (target_type IN ('item', 'highlight', 'concept_page')),
  target_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
INSERT INTO notes_new SELECT id, user_id, item_id, target_type, target_id, body, created_at, updated_at, deleted_at FROM notes;
DROP TABLE notes;
ALTER TABLE notes_new RENAME TO notes;
CREATE INDEX notes_item ON notes(user_id, item_id);
CREATE INDEX notes_target ON notes(user_id, target_type, target_id);
CREATE UNIQUE INDEX notes_one_per_highlight ON notes(target_id)
  WHERE target_type = 'highlight' AND deleted_at IS NULL;

-- Renditions: derived forms of an item (decision 28). Small text renditions are stored inline in
-- data; larger ones (transcripts, later audio) will point to R2 through r2_key.
CREATE TABLE renditions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  item_id TEXT NOT NULL REFERENCES items(id),
  kind TEXT NOT NULL,                   -- summary, key_points, why_it_matters; transcript later
  generator TEXT NOT NULL,              -- workload alias and prompt version, e.g. summarise@1
  status TEXT NOT NULL CHECK (status IN ('ready', 'failed')),
  data TEXT,                            -- JSON
  r2_key TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  UNIQUE (item_id, kind)
);
CREATE INDEX renditions_user ON renditions(user_id, item_id);

-- Tags and Topics: automatic groupings (decision 19).
CREATE TABLE tags (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE UNIQUE INDEX tags_user_name ON tags(user_id, name) WHERE deleted_at IS NULL;

CREATE TABLE item_tags (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  item_id TEXT NOT NULL REFERENCES items(id),
  tag_id TEXT NOT NULL REFERENCES tags(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE UNIQUE INDEX item_tags_unique ON item_tags(item_id, tag_id) WHERE deleted_at IS NULL;
CREATE INDEX item_tags_tag ON item_tags(user_id, tag_id);

CREATE TABLE topics (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE UNIQUE INDEX topics_user_name ON topics(user_id, name COLLATE NOCASE) WHERE deleted_at IS NULL;

CREATE TABLE item_topics (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  item_id TEXT NOT NULL REFERENCES items(id),
  topic_id TEXT NOT NULL REFERENCES topics(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE UNIQUE INDEX item_topics_unique ON item_topics(item_id, topic_id) WHERE deleted_at IS NULL;
CREATE INDEX item_topics_topic ON item_topics(user_id, topic_id);

-- The relationship catalogue (decision 26). Rows with no user are the seeded starter types every
-- user shares; types the Librarian adds later belong to one user.
CREATE TABLE relation_types (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  definition TEXT NOT NULL,
  added_by TEXT NOT NULL CHECK (added_by IN ('seed', 'librarian')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX relation_types_key ON relation_types(COALESCE(user_id, ''), key);

INSERT INTO relation_types (id, user_id, key, name, definition, added_by, created_at, updated_at) VALUES
  ('rel-supports', NULL, 'supports', 'supports', 'A gives evidence or argument for B''s claim', 'seed', 0, 0),
  ('rel-contradicts', NULL, 'contradicts', 'contradicts', 'A disputes, refutes or is in tension with B', 'seed', 0, 0),
  ('rel-extends', NULL, 'extends', 'extends', 'A builds on B: it adds to, generalises or develops B''s idea', 'seed', 0, 0),
  ('rel-example-of', NULL, 'example_of', 'example of', 'A is a concrete instance or case of the idea in B', 'seed', 0, 0),
  ('rel-implements', NULL, 'implements', 'implements', 'A puts B''s idea into practice: code, a system or a method that realises it', 'seed', 0, 0);

-- Typed links between highlights, items and concept pages. A dismissed link is kept (dismissed_at)
-- so the same link is not proposed again.
CREATE TABLE links (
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
  decided_by TEXT NOT NULL CHECK (decided_by IN ('decision', 'generative')),
  dismissed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE UNIQUE INDEX links_pair ON links(user_id, source_type, source_id, target_type, target_id)
  WHERE deleted_at IS NULL;
CREATE INDEX links_target ON links(user_id, target_type, target_id);

-- Concept pages (decision 27). body is the generated part only; the owner's notes are notes rows
-- with target_type 'concept_page' and are never rewritten. Every regeneration keeps the old body.
CREATE TABLE concept_pages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 0,
  generated_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE UNIQUE INDEX concept_pages_title ON concept_pages(user_id, title COLLATE NOCASE) WHERE deleted_at IS NULL;

CREATE TABLE concept_page_versions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  concept_page_id TEXT NOT NULL REFERENCES concept_pages(id),
  version INTEGER NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (concept_page_id, version)
);

CREATE TABLE concept_page_highlights (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  concept_page_id TEXT NOT NULL REFERENCES concept_pages(id),
  highlight_id TEXT NOT NULL REFERENCES highlights(id),
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE UNIQUE INDEX concept_page_highlights_unique ON concept_page_highlights(concept_page_id, highlight_id)
  WHERE deleted_at IS NULL;
CREATE INDEX concept_page_highlights_highlight ON concept_page_highlights(user_id, highlight_id);

-- The usage ledger and the monthly budget (decision 32). Costs are micro-euros.
ALTER TABLE users ADD COLUMN monthly_budget_micro_eur INTEGER NOT NULL DEFAULT 50000000;

CREATE TABLE usage (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  workload TEXT NOT NULL,
  priority TEXT NOT NULL,
  input_units INTEGER NOT NULL,
  output_units INTEGER NOT NULL,
  cost_micro_eur INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX usage_user_time ON usage(user_id, created_at);

-- Keyword search (docs/architecture.md, "Search"): one full-text index over items, highlights,
-- notes and concept pages. unicode61 with diacritics removed matches across accented languages.
CREATE VIRTUAL TABLE search_index USING fts5(
  title, body,
  user_id UNINDEXED, kind UNINDEXED, target_id UNINDEXED, item_id UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2'
);

INSERT INTO search_index (title, body, user_id, kind, target_id, item_id)
SELECT COALESCE(title, ''), url, user_id, 'item', id, id FROM items WHERE deleted_at IS NULL;
INSERT INTO search_index (title, body, user_id, kind, target_id, item_id)
SELECT '', quote, user_id, 'highlight', id, item_id FROM highlights WHERE deleted_at IS NULL;
INSERT INTO search_index (title, body, user_id, kind, target_id, item_id)
SELECT '', body, user_id, 'note', id, item_id FROM notes WHERE deleted_at IS NULL;
