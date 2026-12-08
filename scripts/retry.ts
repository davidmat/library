/**
 * Runs a command and runs it again when it fails with an error that Cloudflare's API documents as
 * transient, such as code 10013 ("an unknown error has occurred") or a 5xx, which once failed a
 * production deploy that a re-run of the job then passed. Any other failure ends at once, so a
 * broken config or a failing migration is not retried.
 *
 * The deploy job wraps its wrangler calls in it. Output streams through unchanged.
 * Usage: node scripts/retry.ts <command> [args...]
 */
import { spawn } from "node:child_process";

export const ATTEMPTS = 3;
export const BASE_DELAY_MS = 15_000;

/**
 * Failures worth another attempt: Cloudflare API code 10013, HTTP 5xx and 429 from the API, and
 * network errors between the runner and Cloudflare.
 */
const TRANSIENT = [
  /\[code: 10013\]/,
  /\bcode[": ]+10013\b/,
  /\b(500|502|503|504) (Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout)\b/,
  /\bstatus(?: code)?:? (500|502|503|504|429)\b/i,
  /\b429 Too Many Requests\b/,
  /\b(ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|UND_ERR_SOCKET|UND_ERR_CONNECT_TIMEOUT)\b/,
  /fetch failed/,
];

export function isTransient(output: string): boolean {
  return TRANSIENT.some((pattern) => pattern.test(output));
}

type Run = (command: string, args: string[]) => Promise<{ code: number; output: string }>;

/** Runs the command, keeping a copy of its output to classify a failure. */
const run: Run = (command, args) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["inherit", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => {
      process.stdout.write(chunk);
      output += chunk;
    });
    child.stderr.on("data", (chunk: Buffer) => {
      process.stderr.write(chunk);
      output += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, output }));
  });

/** Returns the exit code of the last attempt. */
export async function retry(
  command: string,
  args: string[],
  runImpl: Run = run,
  sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = (message: string) => console.log(message),
): Promise<number> {
  for (let attempt = 1; ; attempt++) {
    const { code, output } = await runImpl(command, args);
    if (code === 0) return 0;
    if (attempt >= ATTEMPTS || !isTransient(output)) return code;
    const delay = BASE_DELAY_MS * attempt;
    // A GitHub Actions warning annotation, so retried deploys show on the run's summary.
    log(
      `::warning::${command} ${args.join(" ")} failed with a transient Cloudflare error (attempt ${attempt} of ${ATTEMPTS}); retrying in ${delay / 1000} s`,
    );
    await sleep(delay);
  }
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  if (!command) throw new Error("Usage: retry.ts <command> [args...]");
  process.exitCode = await retry(command, args);
}
