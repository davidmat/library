/**
 * The Librarian's runs with their cost and scores (milestone 17, decision 322), as written by the
 * agent's object when each run ends (`run_scores`).
 */
import type { LibrarianRun, LibrarianRunList } from "@library/schema";

const DAY = 24 * 3600_000;
/** Runs listed, newest first. */
export const RUNS_LISTED = 50;

interface Row {
  run_id: string;
  kind: string;
  status: string;
  model: string | null;
  started_at: number;
  finished_at: number;
  model_calls: number;
  input_units: number;
  output_units: number;
  cost_micro_eur: number;
  items: number;
  revisions: number;
  pages: number;
  sentences: number;
  support: number | null;
  unsupported: number;
  churn: number | null;
  contradictions: number;
}

const eur = (micro: number) => Math.round(micro) / 1_000_000;

function run(row: Row): LibrarianRun {
  return {
    id: row.run_id,
    kind: row.kind,
    status: row.status,
    model: row.model,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    modelCalls: row.model_calls,
    inputUnits: row.input_units,
    outputUnits: row.output_units,
    costEur: eur(row.cost_micro_eur),
    items: row.items,
    revisions: row.revisions,
    pages: row.pages,
    sentences: row.sentences,
    support: row.support,
    unsupported: row.unsupported,
    churn: row.churn,
    contradictions: row.contradictions,
  };
}

export async function librarianRuns(
  db: D1Database,
  userId: string,
  at = Date.now(),
): Promise<LibrarianRunList> {
  const [list, sum] = await db.batch<Record<string, unknown>>([
    db
      .prepare("SELECT * FROM run_scores WHERE user_id = ? ORDER BY finished_at DESC LIMIT ?")
      .bind(userId, RUNS_LISTED),
    db
      .prepare(
        `SELECT COUNT(*) AS runs, COALESCE(SUM(cost_micro_eur), 0) AS cost,
           COALESCE(SUM(CASE WHEN kind = 'compile' AND status = 'done' THEN items END), 0) AS items,
           COALESCE(SUM(CASE WHEN kind = 'compile' AND status = 'done' THEN cost_micro_eur END), 0) AS compile_cost,
           COALESCE(SUM(CASE WHEN kind = 'compile' AND status <> 'done' THEN cost_micro_eur END), 0) AS failed_cost,
           SUM(support * sentences) AS support_sum, COALESCE(SUM(sentences), 0) AS sentences,
           COALESCE(SUM(unsupported), 0) AS unsupported
         FROM run_scores WHERE user_id = ? AND finished_at >= ?`,
      )
      .bind(userId, at - 30 * DAY),
  ]);
  const s = (sum?.results[0] ?? {}) as {
    runs: number;
    cost: number;
    items: number;
    compile_cost: number;
    failed_cost: number;
    support_sum: number | null;
    sentences: number;
    unsupported: number;
  };
  return {
    runs: ((list?.results ?? []) as unknown as Row[]).map(run),
    last30Days: {
      runs: s.runs ?? 0,
      costEur: eur(s.cost ?? 0),
      items: s.items ?? 0,
      // What an article costs: compile runs that finished, plus what failed compile runs spent,
      // spread over the items the finished ones took in (a retried item pays for its failure).
      costPerItemEur: s.items
        ? eur(((s.compile_cost ?? 0) + (s.failed_cost ?? 0)) / s.items)
        : null,
      support:
        s.sentences && s.support_sum !== null
          ? Math.round((s.support_sum / s.sentences) * 1000) / 1000
          : null,
      unsupported: s.unsupported ?? 0,
    },
  };
}
