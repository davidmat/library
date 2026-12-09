-- The model test bench's own database (docs/test-bench.md; decisions 333 and 336).

-- Signed-in admins. The session token is in a cookie; only its hash is stored.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  checked_at INTEGER NOT NULL          -- when the API last confirmed the user is still the admin
);

-- One row per run. plan: JSON {workloads: {<workload>: [{key, label, setting}]}, base, datasets}.
CREATE TABLE runs (
  id TEXT PRIMARY KEY,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  -- queued, running, stopping, stopped, budget (stopped at its budget), done, failed
  status TEXT NOT NULL,
  plan TEXT NOT NULL,
  budget_micro_eur INTEGER NOT NULL,
  spent_micro_eur INTEGER NOT NULL DEFAULT 0,
  cases_total INTEGER NOT NULL,
  note TEXT,
  finished_at INTEGER
);
CREATE INDEX runs_created ON runs(created_at);

-- One row per case, model and run.
CREATE TABLE results (
  run_id TEXT NOT NULL REFERENCES runs(id),
  workload TEXT NOT NULL,
  model_key TEXT NOT NULL,             -- the candidate's key in the plan (model name, or name#n)
  case_id TEXT NOT NULL,
  status TEXT NOT NULL,                -- ok, failed, unavailable
  score REAL NOT NULL,
  parts TEXT NOT NULL,                 -- JSON: the score's parts
  output TEXT NOT NULL,
  note TEXT,
  verdict TEXT,                        -- JSON: the judge's marks and reason, if judged
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  cost_micro_eur INTEGER NOT NULL,     -- the model's calls
  bench_micro_eur INTEGER NOT NULL,    -- the bench's own calls for the case (judge, voice): run spend only
  latency_ms INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (run_id, workload, model_key, case_id)
);

-- Money held for cases in flight: their highest possible cost, replaced by what they cost.
CREATE TABLE reservations (
  id TEXT PRIMARY KEY,                 -- run/workload/model/case, so a retried step finds its own
  run_id TEXT NOT NULL,
  month TEXT NOT NULL,                 -- YYYY-MM, UTC
  micro_eur INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX reservations_run ON reservations(run_id);
CREATE INDEX reservations_month ON reservations(month);

-- What the bench spent each month, against the monthly budget.
CREATE TABLE spend (
  month TEXT PRIMARY KEY,
  micro_eur INTEGER NOT NULL
);
