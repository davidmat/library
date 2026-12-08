-- Migration 0016: the Encyclopedia (milestone 12, decisions 213 to 216 and 256 onwards).
-- Pages are one entity with a kind from a catalogue the Librarian can add to. Every change to a
-- page keeps its revision; the citations of each revision are rows, so "which pages cite this
-- item" is one indexed query and undoing a revision (pointing `pages.revision` back) brings its
-- citations back with it. Concept pages and Topics become pages here, with their versions and the
-- owner's notes. The concept page tables stay, unused: migrations only add (decision 237).

CREATE TABLE page_kinds (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id),     -- NULL: the seeded catalogue every account shares
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  definition TEXT NOT NULL,
  added_by TEXT NOT NULL CHECK (added_by IN ('seed', 'librarian')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE UNIQUE INDEX page_kinds_key ON page_kinds(COALESCE(user_id, ''), key) WHERE deleted_at IS NULL;

INSERT INTO page_kinds (id, user_id, key, name, definition, added_by, created_at, updated_at) VALUES
  ('kind-source', NULL, 'source', 'Source', 'One saved item: what it says, in its key points and summary', 'seed', 0, 0),
  ('kind-topic', NULL, 'topic', 'Topic', 'The overview of a subject that items are filed under', 'seed', 0, 0),
  ('kind-concept', NULL, 'concept', 'Concept', 'One idea: a technique, principle, phenomenon or debate', 'seed', 0, 0),
  ('kind-technology', NULL, 'technology', 'Technology', 'A product, service, tool or standard', 'seed', 0, 0),
  ('kind-organisation', NULL, 'organisation', 'Organisation', 'A company, institution or group that several sources are about', 'seed', 0, 0),
  ('kind-person', NULL, 'person', 'Person', 'Someone several sources are about, not only by', 'seed', 0, 0),
  ('kind-answer', NULL, 'answer', 'Answer', 'An answer from Chat the owner chose to keep', 'seed', 0, 0);

CREATE TABLE pages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,                    -- a page_kinds key
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',         -- the current revision's body
  revision INTEGER NOT NULL DEFAULT 0,   -- the current revision; 0 before the first is written
  item_id TEXT REFERENCES items(id),     -- the item a source page stands for
  topic_id TEXT REFERENCES topics(id),   -- the Topic a Topic page stands for
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired')),
  merged_into TEXT,
  generated_at INTEGER,
  checked_at INTEGER,                    -- the last upkeep run that looked at it
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE UNIQUE INDEX pages_item ON pages(user_id, item_id) WHERE item_id IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX pages_topic ON pages(user_id, topic_id) WHERE topic_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX pages_user_kind ON pages(user_id, kind, status) WHERE deleted_at IS NULL;
CREATE INDEX pages_user_updated ON pages(user_id, updated_at DESC, id) WHERE deleted_at IS NULL;
CREATE INDEX pages_user_checked ON pages(user_id, checked_at) WHERE deleted_at IS NULL;

CREATE TABLE page_revisions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  page_id TEXT NOT NULL REFERENCES pages(id),
  revision INTEGER NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  cause TEXT NOT NULL CHECK (cause IN ('migration', 'source', 'compile', 'upkeep', 'comment', 'chat',
    'deletion', 'restore', 'split', 'merge')),
  activity_id TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (page_id, revision)
);
CREATE INDEX page_revisions_recent ON page_revisions(user_id, created_at DESC);

-- What each revision cites. item_id is the cited item, or the item a cited highlight or note is in.
CREATE TABLE page_citations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  page_id TEXT NOT NULL REFERENCES pages(id),
  revision INTEGER NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('item', 'highlight', 'note')),
  target_id TEXT NOT NULL,
  item_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX page_citations_page ON page_citations(page_id, revision);
CREATE INDEX page_citations_item ON page_citations(user_id, item_id);
CREATE INDEX page_citations_target ON page_citations(user_id, target_type, target_id);

-- Typed links between pages (decision 213). The relation catalogue gains part_of and made_by.
CREATE TABLE page_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  source_page_id TEXT NOT NULL REFERENCES pages(id),
  target_page_id TEXT NOT NULL REFERENCES pages(id),
  relation_type_id TEXT NOT NULL REFERENCES relation_types(id),
  explanation TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE UNIQUE INDEX page_links_unique ON page_links(source_page_id, target_page_id, relation_type_id)
  WHERE deleted_at IS NULL;
CREATE INDEX page_links_target ON page_links(user_id, target_page_id);
CREATE INDEX page_links_source ON page_links(user_id, source_page_id);

INSERT INTO relation_types (id, user_id, key, name, definition, added_by, created_at, updated_at) VALUES
  ('rel-part-of', NULL, 'part_of', 'part of', 'A is a part, member or component of B, such as a service of a platform', 'seed', 0, 0),
  ('rel-made-by', NULL, 'made_by', 'made by', 'A is made, published or run by B, such as a product by a company', 'seed', 0, 0);

-- The owner's comments (decision 216), anchored by quote and context like a highlight.
CREATE TABLE page_comments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  page_id TEXT NOT NULL REFERENCES pages(id),
  kind TEXT NOT NULL CHECK (kind IN ('correction', 'suggestion', 'mark', 'question')),
  mark TEXT CHECK (mark IN ('key', 'doubt')),
  quote TEXT,
  prefix TEXT NOT NULL DEFAULT '',
  suffix TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  author TEXT NOT NULL CHECK (author IN ('owner', 'assistant')),
  origin TEXT,                           -- JSON, for an outside assistant's comment
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'answered', 'reopened')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX page_comments_page ON page_comments(user_id, page_id);

CREATE TABLE page_comment_messages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  comment_id TEXT NOT NULL REFERENCES page_comments(id),
  author TEXT NOT NULL CHECK (author IN ('owner', 'librarian', 'assistant')),
  body TEXT NOT NULL,
  revision INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX page_comment_messages_comment ON page_comment_messages(comment_id, created_at);

-- New material the compile run has not taken in yet (decision 214: it runs once activity settles).
CREATE TABLE encyclopedia_pending (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  target_type TEXT NOT NULL CHECK (target_type IN ('item', 'page')),
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  taken_at INTEGER                       -- when a compile run took it in; a new mark clears it
);
CREATE UNIQUE INDEX encyclopedia_pending_target ON encyclopedia_pending(user_id, target_type, target_id);
ALTER TABLE users ADD COLUMN encyclopedia_activity_at INTEGER;
ALTER TABLE users ADD COLUMN encyclopedia_upkeep_at INTEGER;

-- Concept pages become pages of kind concept, keeping their ids (so the owner's notes and the
-- links that name them still do), their versions as revisions, and their passages as citations.
INSERT INTO pages (id, user_id, kind, title, summary, body, revision, generated_at, created_at, updated_at, deleted_at)
SELECT id, user_id, 'concept', title, description, body, version, generated_at, created_at, updated_at, deleted_at
FROM concept_pages;

INSERT INTO page_revisions (id, user_id, page_id, revision, title, summary, body, cause, created_at)
SELECT v.id, v.user_id, v.concept_page_id, v.version, p.title, p.description, v.body, 'migration', v.created_at
FROM concept_page_versions v JOIN concept_pages p ON p.id = v.concept_page_id;

INSERT INTO page_revisions (id, user_id, page_id, revision, title, summary, body, cause, created_at)
SELECT lower(hex(randomblob(16))), user_id, id, version, title, description, body, 'migration', updated_at
FROM concept_pages WHERE version > 0
  AND NOT EXISTS (SELECT 1 FROM concept_page_versions v WHERE v.concept_page_id = concept_pages.id AND v.version = concept_pages.version);

INSERT INTO page_citations (id, user_id, page_id, revision, target_type, target_id, item_id, created_at)
SELECT lower(hex(randomblob(16))), m.user_id, m.concept_page_id, p.version, 'highlight', m.highlight_id, h.item_id, m.created_at
FROM concept_page_highlights m JOIN concept_pages p ON p.id = m.concept_page_id
JOIN highlights h ON h.id = m.highlight_id
WHERE m.deleted_at IS NULL AND p.version > 0;

-- A migrated body cites passages as [n]; the next compile rewrites it with citations per sentence.
INSERT INTO encyclopedia_pending (id, user_id, target_type, target_id, reason, created_at)
SELECT lower(hex(randomblob(16))), user_id, 'page', id, 'migrated concept page', updated_at
FROM concept_pages WHERE deleted_at IS NULL;

-- Every Topic gets its Topic page. Its body is written by the compile run.
INSERT INTO pages (id, user_id, kind, title, summary, topic_id, created_at, updated_at, deleted_at)
SELECT lower(hex(randomblob(16))), user_id, 'topic', name, description, id, created_at, updated_at, deleted_at
FROM topics;

INSERT INTO encyclopedia_pending (id, user_id, target_type, target_id, reason, created_at)
SELECT lower(hex(randomblob(16))), p.user_id, 'page', p.id, 'migrated Topic', p.updated_at
FROM pages p WHERE p.kind = 'topic' AND p.deleted_at IS NULL
  AND EXISTS (SELECT 1 FROM item_topics it WHERE it.topic_id = p.topic_id AND it.deleted_at IS NULL);

-- Every item gets its source page; its body is written from the item's key points (decision 256).
INSERT INTO pages (id, user_id, kind, title, item_id, status, created_at, updated_at)
SELECT lower(hex(randomblob(16))), user_id, 'source', COALESCE(NULLIF(TRIM(title), ''), url), id,
  CASE WHEN deleted_at IS NULL THEN 'active' ELSE 'retired' END, created_at, updated_at
FROM items;

-- Pages are searched as pages from now on.
DELETE FROM search_index WHERE kind = 'concept_page';
INSERT INTO search_index (title, body, user_id, kind, target_id, item_id)
SELECT title, summary || char(10) || body, user_id, 'page', id, COALESCE(item_id, '')
FROM pages WHERE deleted_at IS NULL AND status = 'active' AND kind <> 'source';
