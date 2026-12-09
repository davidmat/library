/**
 * Issue #142: every Librarian model call carries an output limit, so a Workers AI model is not cut
 * off at that platform's default of 256 tokens; and migration 0033 gives back the material that
 * cut-off compile runs marked as taken in.
 */
import { env } from "cloudflare:test";
import type { Provider } from "@earendil-works/pi-ai/models";
import { expect, it } from "vitest";
import { AGENT_MAX_TOKENS, outputLimit, withOutputLimit } from "../src/agent/output-limit";
import { dueForCompile } from "../src/agent/schedule";
import { newId } from "../src/util";
import { createUser } from "./helpers";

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
  const at = Date.now() - 3_600_000;
  const empty = (await createUser()).id;
  const written = (await createUser()).id;
  const mark = async (userId: string) => {
    const itemId = newId();
    await env.DB.prepare(
      `INSERT INTO items (id, user_id, type, url, title, status, shelf, shelf_changed_at, touched_at, created_at, updated_at)
       VALUES (?, ?, 'article', ?, 'Cut off', 'ready', 'done', ?, ?, ?, ?)`,
    )
      .bind(itemId, userId, `https://cut.example/${itemId}`, at, at, at, at)
      .run();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO encyclopedia_pending (id, user_id, target_type, target_id, reason, created_at, taken_at)
         VALUES (?, ?, 'item', ?, 'saved', ?, ?)`,
      ).bind(newId(), userId, itemId, at, at + 1),
      env.DB.prepare(
        `INSERT INTO pages (id, user_id, kind, title, item_id, revision, created_at, updated_at)
         VALUES (?, ?, 'source', 'Cut off', ?, 1, ?, ?)`,
      ).bind(newId(), userId, itemId, at, at),
      env.DB.prepare("UPDATE users SET encyclopedia_activity_at = ? WHERE id = ?").bind(at, userId),
    ]);
    return itemId;
  };
  await mark(empty);
  await mark(written);
  await env.DB.prepare(
    `INSERT INTO pages (id, user_id, kind, title, revision, created_at, updated_at)
     VALUES (?, ?, 'concept', 'Written', 2, ?, ?)`,
  )
    .bind(newId(), written, at, at)
    .run();
  expect(await dueForCompile(env.DB, Date.now(), 10_000)).not.toContain(empty);

  const migration = env.TEST_MIGRATIONS.find((m) => m.name.startsWith("0033_"));
  expect(migration).toBeDefined();
  for (const query of migration?.queries ?? []) await env.DB.prepare(query).run();

  const open = async (userId: string) =>
    (
      await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM encyclopedia_pending WHERE user_id = ? AND taken_at IS NULL",
      )
        .bind(userId)
        .first<{ n: number }>()
    )?.n;
  expect(await open(empty)).toBe(1);
  expect(await open(written)).toBe(0);
  const due = await dueForCompile(env.DB, Date.now(), 10_000);
  expect(due).toContain(empty);
  expect(due).not.toContain(written);
});
