/**
 * Waits for a bench run and prints its comparison as Markdown, for the "Bench run" GitHub
 * workflow's job summary (decision 337). Reads the bench's D1 through Wrangler, so it needs the
 * same Cloudflare credentials as the deploy, and the database ID written by scripts/provision.ts.
 *
 *   node scripts/report.ts <staging|production> <run id> [minutes to wait]
 *
 * Plain Node (type stripping): only erasable syntax, only Node's own modules.
 */
import { execFileSync } from "node:child_process";

type Row = Record<string, string | number | null>;

const TERMINAL = new Set(["done", "budget", "stopped", "failed"]);

function query(environment: string, sql: string): Row[] {
  const out = execFileSync(
    "pnpm",
    [
      "exec",
      "wrangler",
      "d1",
      "execute",
      "DB",
      "--env",
      environment,
      "--remote",
      "--json",
      "--command",
      sql,
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  const parsed = JSON.parse(out.slice(out.indexOf("["))) as { results: Row[] }[];
  return parsed[0]?.results ?? [];
}

/**
 * The state of the run's Workflow instance (its id is the run id), for a run that has not written
 * its row: a run whose Workflow failed before that would otherwise be waited for until the time
 * runs out (issue #141). Null when Wrangler cannot say.
 */
function instance(
  environment: string,
  runId: string,
): { status: string; error: string | null } | null {
  try {
    const out = execFileSync(
      "pnpm",
      [
        "exec",
        "wrangler",
        "workflows",
        "instances",
        "describe",
        `library-bench-run-${environment}`,
        runId,
        "--json",
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    return instanceState(JSON.parse(out.slice(out.indexOf("{"))));
  } catch {
    return null;
  }
}

/** The status and error of a Workflow instance, from the API's answer, wrapped or not. */
export function instanceState(answer: unknown): { status: string; error: string | null } | null {
  const body = (answer as { result?: unknown })?.result ?? answer;
  const status = (body as { status?: unknown })?.status;
  if (typeof status !== "string") return null;
  const error = (body as { error?: { name?: unknown; message?: unknown } | null })?.error;
  const message = error
    ? [error.name, error.message].filter((part) => typeof part === "string" && part).join(": ")
    : "";
  return { status, error: message || null };
}

/** Instance states from which the run will never write its row. */
export const INSTANCE_ENDED = new Set(["errored", "terminated", "complete"]);

const quote = (text: string) => `'${text.replaceAll("'", "''")}'`;
const eur = (micro: unknown) => `€${(Number(micro ?? 0) / 1e6).toFixed(4)}`;
const score = (value: unknown) =>
  value === null || value === undefined ? "–" : Number(value).toFixed(3);

export function report(run: Row, rows: Row[]): string {
  const lines = [
    `## Bench run ${run.id}`,
    "",
    `State: **${run.status}** · ${run.cases_done} of ${run.cases_total} cases · spent ${eur(run.spent_micro_eur)} of ${eur(run.budget_micro_eur)}${run.note ? ` · ${run.note}` : ""}`,
  ];
  const workloads = [...new Set(rows.map((r) => String(r.workload)))];
  for (const workload of workloads) {
    lines.push(
      "",
      `### ${workload}`,
      "",
      "| Model | Score | Cases | Failed | Unavailable | Cost | Mean time |",
      "|---|---:|---:|---:|---:|---:|---:|",
    );
    for (const r of rows
      .filter((x) => x.workload === workload)
      .sort((a, b) => Number(b.score ?? -1) - Number(a.score ?? -1)))
      lines.push(
        `| ${r.model_key} | ${score(r.score)} | ${r.cases} | ${r.failed} | ${r.unavailable} | ${eur(r.cost)} | ${r.latency === null ? "–" : `${(Number(r.latency) / 1000).toFixed(1)} s`} |`,
      );
  }
  return lines.join("\n");
}

export interface WaitDeps {
  /** The run's row, or undefined while it has not been written. */
  read(): Row | undefined;
  /** The run's Workflow instance, or null when Wrangler cannot say. */
  describe(): { status: string; error: string | null } | null;
  now(): number;
  sleep(ms: number): Promise<void>;
  log(line: string): void;
}

/**
 * Waits until the run ends or the time is up, and returns its row (undefined if it never
 * appeared). Throws when the run's Workflow ended without writing the run (issue #141).
 */
export async function waitForRun(
  runId: string,
  until: number,
  deps: WaitDeps,
): Promise<Row | undefined> {
  let run: Row | undefined;
  for (let poll = 0; ; poll++) {
    run = deps.read();
    if (run && TERMINAL.has(String(run.status))) return run;
    // Each description spawns Wrangler and calls the API: ask every fourth poll (two minutes).
    if (!run && poll % 4 === 0) {
      const state = deps.describe();
      // Read the run again after the instance: a short run may have been written and finished
      // between the two reads, and only a run still missing then never started.
      if (state && INSTANCE_ENDED.has(state.status)) {
        run = deps.read();
        if (run && TERMINAL.has(String(run.status))) return run;
        if (!run)
          throw new Error(
            `no run ${runId}: its Workflow ended ${state.status} before the run started${state.error ? ` (${state.error})` : ""}`,
          );
      }
    }
    if (deps.now() > until) return run;
    deps.log(
      run
        ? `${run.status}: ${run.cases_done} of ${run.cases_total} cases`
        : "waiting for the run to start",
    );
    await deps.sleep(30_000);
  }
}

async function main() {
  const [environment, runId, minutes = "300"] = process.argv.slice(2);
  if (!environment || !runId) throw new Error("usage: report.ts <environment> <run id> [minutes]");
  const run = await waitForRun(runId, Date.now() + Number(minutes) * 60_000, {
    read: () =>
      query(
        environment,
        `SELECT runs.*, (SELECT COUNT(*) FROM results WHERE run_id = runs.id) AS cases_done FROM runs WHERE id = ${quote(runId)}`,
      )[0],
    describe: () => instance(environment, runId),
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    log: (line) => console.error(line),
  });
  if (!run)
    throw new Error(`no run ${runId}: the Workflow refused it (see its instance in the dashboard)`);
  const rows = query(
    environment,
    `SELECT workload, model_key, COUNT(*) AS cases, SUM(status = 'failed') AS failed,
       SUM(status = 'unavailable') AS unavailable,
       AVG(CASE WHEN status <> 'unavailable' THEN score END) AS score,
       SUM(cost_micro_eur) AS cost, AVG(CASE WHEN status = 'ok' THEN latency_ms END) AS latency
     FROM results WHERE run_id = ${quote(runId)} GROUP BY workload, model_key`,
  );
  console.log(report(run, rows));
  if (!TERMINAL.has(String(run.status)))
    console.log("\nThe run is still going; open it on the bench.");
}

if (process.argv[1]?.endsWith("report.ts")) await main();
