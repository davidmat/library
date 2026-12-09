/**
 * Issue #142: every Librarian model call carries an output limit, so a Workers AI model is not cut
 * off at that platform's default of 256 tokens (the harness wiring is tested with the compile run in
 * encyclopedia-runs.test.ts); and migration 0033 gives back the material that cut-off compile runs
 * marked as taken in. The migration is tested on its own empty database, migrated up to 0032.
 */
import { applyD1Migrations, env } from "cloudflare:test";
import type { Provider } from "@earendil-works/pi-ai/models";
import { expect, it } from "vitest";
import { AGENT_MAX_TOKENS, outputLimit, withOutputLimit } from "../src/agent/output-limit";

it("adds a limit to every request, the model's own when it is lower, and keeps one already set", () => {
  const seen: unknown[] = [];
  const provider = {
    id: "stub",
    stream: (_model: unknown, _context: unknown, options: unknown) => seen.push(options),
    streamSimple: (_model: unknown, _context: unknown, options: unknown) => seen.push(options),
  } as unknown as Provider;
  const limited = withOutputLimit(provider);
  const context = { messages: [] } as never;
  limited.streamSimple({ maxTokens: 128_000 } as never, context, { temperature: 0 } as never);
  limited.streamSimple({ maxTokens: 4_096 } as never, context);
  limited.stream({} as never, context, { maxTokens: 300 } as never);
  expect(seen).toEqual([
    { temperature: 0, maxTokens: AGENT_MAX_TOKENS },
    { maxTokens: 4_096 },
    { maxTokens: 300 },
  ]);
  expect(limited.id).toBe("stub");
  expect(outputLimit(undefined)).toBe(AGENT_MAX_TOKENS);
  expect(outputLimit(0)).toBe(AGENT_MAX_TOKENS);
});

it("migration 0033 gives back taken material only where the Librarian has written no page", async () => {
  const db = env.RETAKE_MIGRATION_DB;
  const migrations = env.TEST_MIGRATIONS;
  const at = migrations.findIndex((m) => m.name.startsWith("0033_"));
  expect(at).toBeGreaterThan(0);
  await applyD1Migrations(db, migrations.slice(0, at));
  const T = 1_765_000_000_000;
  const run = (sql: string, ...values: unknown[]) => db.prepare(sql).bind(...values);
  await db.batch([
    run(
      "INSERT INTO invites (id, token_hash, created_at, expires_at) VALUES ('inv', 'h', ?, ?)",
      T,
      T,
    ),
    ...["empty", "written"].flatMap((user) => [
      run(
        "INSERT INTO users (id, name, invite_id, created_at, updated_at) VALUES (?, 'Owner', 'inv', ?, ?)",
        user,
        T,
        T,
      ),
      run(
        "INSERT INTO items (id, user_id, url, title, status, created_at, updated_at) VALUES (?, ?, ?, 'Cut off', 'ready', ?, ?)",
        `${user}-item`,
        user,
        `https://cut.example/${user}`,
        T,
        T,
      ),
      run(
        "INSERT INTO pages (id, user_id, kind, title, item_id, revision, created_at, updated_at) VALUES (?, ?, 'source', 'Cut off', ?, 1, ?, ?)",
        `${user}-source`,
        user,
        `${user}-item`,
        T,
        T,
      ),
      run(
        "INSERT INTO encyclopedia_pending (id, user_id, target_type, target_id, reason, created_at, taken_at) VALUES (?, ?, 'item', ?, 'saved', ?, ?)",
        `${user}-mark`,
        user,
        `${user}-item`,
        T,
        T + 1,
      ),
    ]),
    run(
      "INSERT INTO pages (id, user_id, kind, title, revision, created_at, updated_at) VALUES ('w', 'written', 'concept', 'Written', 2, ?, ?)",
      T,
      T,
    ),
  ]);
  await applyD1Migrations(db, migrations.slice(at, at + 1));
  const { results } = await db
    .prepare("SELECT user_id, taken_at, given_back FROM encyclopedia_pending ORDER BY user_id")
    .all();
  expect(results).toEqual([
    { user_id: "empty", taken_at: null, given_back: 0 },
    { user_id: "written", taken_at: T + 1, given_back: 0 },
  ]);
});
