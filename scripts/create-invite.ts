/**
 * The first invite of a new environment, before it has an admin (decision 239). Every later
 * invite is made on the admin page. The link must never appear in Actions output, which may be
 * public, so the token is made on the owner's own computer and only its SHA-256 goes to Actions:
 *
 *   node scripts/create-invite.ts token <staging|production>
 *     On your computer: prints a new link to keep, and the hash to paste into the
 *     "Create first invite" workflow.
 *   node scripts/create-invite.ts insert <staging|production> <wrangler.jsonc> <hash>
 *     In that workflow: stores the hash as a one-day invite, only if the environment has no
 *     account yet.
 */
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parse } from "jsonc-parser";

export const FIRST_INVITE_DAYS = 1;

export function webOrigin(configText: string, environment: string): string {
  const config = parse(configText) as { env?: Record<string, { vars?: { WEB_ORIGIN?: string } }> };
  const origin = config.env?.[environment]?.vars?.WEB_ORIGIN;
  if (!origin) throw new Error(`No WEB_ORIGIN for "${environment}" in wrangler config`);
  return origin;
}

/** A new token, its hash, and the link that carries it (in the fragment, never sent to a server). */
export function newToken(origin: string) {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  return { token, tokenHash, link: `${origin}/register#invite=${token}` };
}

export function isTokenHash(value: string): boolean {
  return /^[0-9a-f]{64}$/.test(value);
}

/** The statement that stores a first invite; it adds nothing once any account exists. */
export function firstInviteSql(tokenHash: string, now: number, days = FIRST_INVITE_DAYS): string {
  if (!isTokenHash(tokenHash)) throw new Error("Not a SHA-256 hash (64 lowercase hex characters)");
  const id = randomUUID();
  const expiresAt = now + days * 86_400_000;
  // Every value is checked or generated here, so the statement cannot be injected into.
  return `INSERT INTO invites (id, token_hash, note, created_at, expires_at) SELECT '${id}', '${tokenHash}', 'First invite', ${now}, ${expiresAt} WHERE NOT EXISTS (SELECT 1 FROM users);`;
}

const USAGE =
  "Usage: node scripts/create-invite.ts token <staging|production> | insert <staging|production> <wrangler.jsonc> <hash>";

function main() {
  const [mode, environment, ...rest] = process.argv.slice(2);
  if (environment !== "staging" && environment !== "production") throw new Error(USAGE);
  if (mode === "token") {
    const config = readFileSync(new URL("../apps/api/wrangler.jsonc", import.meta.url), "utf8");
    const { link, tokenHash } = newToken(webOrigin(config, environment));
    console.log(`Keep this link to yourself; it works once:\n\n  ${link}\n`);
    console.log(`Paste this into the "Create first invite" workflow:\n\n  ${tokenHash}\n`);
    return;
  }
  const [configPath, tokenHash] = rest;
  if (mode !== "insert" || !configPath || !tokenHash) throw new Error(USAGE);
  const output = execFileSync(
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
      "--json",
      "--command",
      firstInviteSql(tokenHash, Date.now()),
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  const changes = (JSON.parse(output) as { meta?: { changes?: number } }[])[0]?.meta?.changes ?? 0;
  if (changes !== 1)
    throw new Error(
      `${environment} already has an account: make invites on its admin page instead.`,
    );
  console.log(`Stored a first invite for ${environment}, valid for one day.`);
}

if (import.meta.main) main();
