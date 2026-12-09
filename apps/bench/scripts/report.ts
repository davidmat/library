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

async function main() {
  const [environment, runId, minutes = "300"] = process.argv.slice(2);
  if (!environment || !runId) throw new Error("usage: report.ts <environment> <run id> [minutes]");
  const until = Date.now() + Number(minutes) * 60_000;
  let run: Row | undefined;
  for (;;) {
    run = query(
      environment,
      `SELECT runs.*, (SELECT COUNT(*) FROM results WHERE run_id = runs.id) AS cases_done FROM runs WHERE id = ${quote(runId)}`,
    )[0];
    if (run && TERMINAL.has(String(run.status))) break;
    if (Date.now() > until) break;
    console.error(
      run
        ? `${run.status}: ${run.cases_done} of ${run.cases_total} cases`
        : "waiting for the run to start",
    );
    await new Promise((resolve) => setTimeout(resolve, 30_000));
  }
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
