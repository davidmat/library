-- Milestone 17 (decision 325): what the Librarian knows about the owner, kept from the owner's own
-- words in Chat or a comment, or written by the owner in Membership. Standing instructions stay in
-- the Notes to the Librarian (decision 228).
CREATE TABLE owner_memories (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,                    -- fact, event or task
  body TEXT NOT NULL,                    -- one sentence that makes sense on its own
  on_date TEXT,                          -- YYYY-MM-DD: when an event happens, when a task is due
  state TEXT NOT NULL DEFAULT 'current', -- current, superseded (a newer one replaced it) or done (a task)
  superseded_by TEXT,                    -- the memory that replaced this one
  source_type TEXT NOT NULL,             -- chat, comment or owner (written in Membership)
  source_id TEXT,                        -- the Chat message or comment it was kept from
  quote TEXT,                            -- the owner's words it was kept from
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX owner_memories_user ON owner_memories (user_id, state, kind);
