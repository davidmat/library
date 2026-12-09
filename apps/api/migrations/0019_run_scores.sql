-- Milestone 17 (decision 322): every Librarian run's cost and scores, written when the run ends.
CREATE TABLE run_scores (
  run_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,                    -- compile, upkeep, comment, chat, insights, ...
  status TEXT NOT NULL,                  -- how the run ended: done, failed, ...
  model TEXT,                            -- the agent workload's model when the run started
  started_at INTEGER NOT NULL,
  finished_at INTEGER NOT NULL,
  model_calls INTEGER NOT NULL DEFAULT 0,
  input_units INTEGER NOT NULL DEFAULT 0,
  output_units INTEGER NOT NULL DEFAULT 0,
  cost_micro_eur INTEGER NOT NULL DEFAULT 0,
  items INTEGER NOT NULL DEFAULT 0,      -- items taken in (compile runs)
  revisions INTEGER NOT NULL DEFAULT 0,
  pages INTEGER NOT NULL DEFAULT 0,
  sentences INTEGER NOT NULL DEFAULT 0,
  support REAL,                          -- mean share of a sentence's words found in its sources
  unsupported INTEGER NOT NULL DEFAULT 0,
  churn REAL,                            -- mean share rewritten of pages that had text
  contradictions INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX run_scores_user ON run_scores(user_id, finished_at DESC);
