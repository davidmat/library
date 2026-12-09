-- Periodicals as a feed reader (epic #152, docs/periodicals-reader.md, decisions 430-449).

-- The owner's reading, apart from the Librarian's `state` (decision 434): when the owner read the
-- entry; NULL is unread. Entries that were there before are taken as read, so the reader does
-- not open on a month of unread entries the owner already went through as links.
ALTER TABLE entries ADD COLUMN read_at INTEGER;
UPDATE entries SET read_at = updated_at;
-- Full, excerpt or none (decision 440): whether the feed carries the whole piece.
ALTER TABLE entries ADD COLUMN content_kind TEXT NOT NULL DEFAULT 'full'
  CHECK (content_kind IN ('full', 'excerpt', 'none'));
ALTER TABLE entries ADD COLUMN image TEXT;
ALTER TABLE entries ADD COLUMN enclosures TEXT NOT NULL DEFAULT '[]';  -- JSON: [{ url, type, length }]
-- A hash of what the feed sent; a check that finds another one updates the entry (decision 437).
ALTER TABLE entries ADD COLUMN content_hash TEXT;
CREATE INDEX entries_unread ON entries(user_id, source_id) WHERE read_at IS NULL AND deleted_at IS NULL;

-- Each entry's content as canonical blocks (decision 431): what the feed sent and what was
-- extracted from its page. Feed HTML itself is never stored.
CREATE TABLE entry_contents (
  entry_id TEXT NOT NULL REFERENCES entries(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  origin TEXT NOT NULL CHECK (origin IN ('feed', 'page')),
  blocks TEXT,                          -- JSON, canonical blocks; NULL when a page could not be read
  words INTEGER NOT NULL DEFAULT 0,
  extractor TEXT,                       -- JSON { name, version }, for a page
  error TEXT,                           -- why the page could not be read
  created_at INTEGER NOT NULL,
  PRIMARY KEY (entry_id, origin)
);

-- The owner's settings per source (decision 438): a name of their own (the feed's title stays in
-- `title`), one folder, which version of an entry opens first, and the feed's icon.
ALTER TABLE sources ADD COLUMN name TEXT;
ALTER TABLE sources ADD COLUMN folder TEXT;
ALTER TABLE sources ADD COLUMN content TEXT NOT NULL DEFAULT 'auto'
  CHECK (content IN ('auto', 'feed', 'page'));
ALTER TABLE sources ADD COLUMN icon_url TEXT;
