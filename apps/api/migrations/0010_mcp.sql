-- Migration 0010: the MCP server (milestone 10). Actions taken by an external assistant over MCP
-- are written to the activity log like the agent roles' actions, with the role `assistant` and
-- their origin: how they arrived and which client sent them (decision 172).
--
-- SQLite cannot change a CHECK constraint in place, so the table is rebuilt. Nothing references it.
CREATE TABLE activities_next (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('librarian', 'publicist', 'assistant')),
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  reason TEXT NOT NULL,
  undo TEXT NOT NULL,
  run_id TEXT,
  origin TEXT,                          -- JSON: { via: "mcp", clientId, clientName }; NULL for agent runs
  undone_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
INSERT INTO activities_next (id, user_id, role, action, target_type, target_id, summary, reason, undo, run_id, origin, undone_at, created_at, updated_at)
SELECT id, user_id, role, action, target_type, target_id, summary, reason, undo, run_id, NULL, undone_at, created_at, updated_at
FROM activities;
DROP TABLE activities;
ALTER TABLE activities_next RENAME TO activities;
CREATE INDEX activities_user_created ON activities(user_id, created_at DESC, id);
