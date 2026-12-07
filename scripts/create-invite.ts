/**
 * Creates a one-time invite for an environment and prints its link. Run by the "Create invite"
 * GitHub Actions workflow, after scripts/provision.ts has written the D1 database ID into the
 * Wrangler config; the link goes to the job summary. Only the token's SHA-256 is stored.
 * Usage: node scripts/create-invite.ts <staging|production> [path/to/wrangler.jsonc] [days]
 */
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { parse } from "jsonc-parser";

export const DEFAULT_DAYS = 7;

export function webOrigin(configText: string, environment: string): string {
  const config = parse(configText) as { env?: Record<string, { vars?: { WEB_ORIGIN?: string } }> };
  const origin = config.env?.[environment]?.vars?.WEB_ORIGIN;
  if (!origin) throw new Error(`No WEB_ORIGIN for "${environment}" in wrangler config`);
  return origin;
}

export function newInvite(origin: string, now: number, days = DEFAULT_DAYS) {
  const token = randomBytes(32).toString("base64url");
  const id = randomUUID();
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = now + days * 24 * 60 * 60 * 1000;
  // Every value is generated here (hex, UUID, integers), so the statement cannot be injected into.
  const sql = `INSERT INTO invites (id, token_hash, note, created_at, expires_at) VALUES ('${id}', '${tokenHash}', 'GitHub Actions', ${now}, ${expiresAt});`;
  // The token travels in the fragment, so it never reaches a server log.
  const link = `${origin}/register#invite=${token}`;
  return { id, token, tokenHash, expiresAt, sql, link };
}

function main() {
  const [environment, configPath = "apps/api/wrangler.jsonc", days = String(DEFAULT_DAYS)] =
    process.argv.slice(2);
  if (environment !== "staging" && environment !== "production")
    throw new Error(
      "Usage: node scripts/create-invite.ts <staging|production> [wrangler.jsonc] [days]",
    );
  const invite = newInvite(
    webOrigin(readFileSync(configPath, "utf8"), environment),
    Date.now(),
    Number(days),
  );
  execFileSync(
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
      "--config",
      configPath,
      "--command",
      invite.sql,
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  const expires = new Date(invite.expiresAt).toISOString().slice(0, 16).replace("T", " ");
  const summary = [
    `## Invite for ${environment}`,
    "",
    `Open this link in the browser where you want to create your passkey. It works once and expires ${expires} UTC.`,
    "",
    invite.link,
    "",
  ].join("\n");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  else console.log(summary);
  console.log(`Created invite ${invite.id} for ${environment}; the link is in the job summary.`);
}

if (import.meta.main) main();
