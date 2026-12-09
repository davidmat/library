-- Background jobs on the admin page (decision 370): every run of a cron trigger step, by the
-- schedule or asked for by an admin. Runs older than 14 days are removed by the cron trigger.
CREATE TABLE job_runs (
  id TEXT PRIMARY KEY,
  job TEXT NOT NULL,                     -- stalled, periodicals, librarian, publicist, encyclopedia, bulletin
  trigger TEXT NOT NULL CHECK (trigger IN ('cron', 'admin')),
  requested_by TEXT REFERENCES users(id),-- the admin who asked; NULL for the schedule
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'ok', 'failed')),
  result TEXT,                           -- JSON counts of what the run did
  error TEXT,
  queued_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER
);
CREATE INDEX job_runs_job ON job_runs (job, queued_at);
