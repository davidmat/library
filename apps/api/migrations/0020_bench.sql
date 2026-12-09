-- The model test bench (docs/test-bench.md; decisions 331 and 332).

-- One-time sign-in tickets for the bench Worker, bound to the state the bench keeps in a cookie.
CREATE TABLE bench_sign_ins (
  ticket_hash TEXT PRIMARY KEY,         -- SHA-256 of the ticket; the ticket itself is never stored
  user_id TEXT NOT NULL REFERENCES users(id),
  state_hash TEXT NOT NULL,             -- SHA-256 of the bench's state for this sign-in
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX bench_sign_ins_expires ON bench_sign_ins(expires_at);

-- Every change of a workload's model, from the admin page or from a bench run, with the setting
-- before and after (JSON WorkloadSetting; after is NULL when the workload went back to its default).
CREATE TABLE ai_settings_changes (
  id TEXT PRIMARY KEY,
  workload TEXT NOT NULL,
  before TEXT NOT NULL,
  after TEXT,
  changed_by TEXT NOT NULL REFERENCES users(id),
  source TEXT NOT NULL,                 -- JSON: {"via":"admin"} or {"via":"bench","runId",...}
  created_at INTEGER NOT NULL
);
CREATE INDEX ai_settings_changes_workload ON ai_settings_changes(workload, created_at);
