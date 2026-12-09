/**
 * Milestone 17 (decision 328): migration 0036 rebuilds `cards` to allow the kind `recall`. An
 * empty database is migrated to the one before, given cards of several kinds and states, then
 * migrated; every card and column must come through, and a recall card must now fit.
 */
import { applyD1Migrations, env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";

const db = () => env.RECALL_MIGRATION_DB;
const T = 1_765_000_000_000;

beforeAll(async () => {
  const migrations = env.TEST_MIGRATIONS;
  const at = migrations.findIndex((m) => m.name.startsWith("0036_"));
  expect(at).toBeGreaterThan(0);
  await applyD1Migrations(db(), migrations.slice(0, at));
  await db().batch([
    db()
      .prepare(
        "INSERT INTO invites (id, token_hash, created_at, expires_at) VALUES ('inv', 'hash', ?, ?)",
      )
      .bind(T, T + 1),
    db()
      .prepare(
        "INSERT INTO users (id, name, invite_id, created_at, updated_at) VALUES ('u1', 'Owner', 'inv', ?, ?)",
      )
      .bind(T, T),
    db()
      .prepare(
        `INSERT INTO cards (id, user_id, kind, origin, state, body, refs, data, subject_type, subject_id, chat_message_id, day, notability, run_id, acted_with, acted_at, fades_at, created_at, updated_at, deleted_at)
         VALUES ('c1', 'u1', 'changes', 'automatic', 'acted', 'Changes', '[]', '{"lines":[]}', NULL, NULL, NULL, '2026-12-01', NULL, 'r1', 'keep', ?, ?, ?, ?, NULL),
                ('c2', 'u1', 'insight', 'chat', 'new', 'An insight', '[{"type":"item","id":"i1"}]', '{}', 'item', 'i1', 'm1', NULL, 0.8, NULL, NULL, NULL, ?, ?, ?, ?)`,
      )
      .bind(T + 1, T + 2, T, T + 1, T + 2, T, T, T + 3),
  ]);
  await applyD1Migrations(db(), migrations.slice(at, at + 1));
});

describe("migration 0036", () => {
  it("keeps every card as it was", async () => {
    const { results } = await db().prepare("SELECT * FROM cards ORDER BY id").all();
    expect(results).toEqual([
      expect.objectContaining({
        id: "c1",
        kind: "changes",
        state: "acted",
        day: "2026-12-01",
        run_id: "r1",
        acted_with: "keep",
        acted_at: T + 1,
        fades_at: T + 2,
      }),
      expect.objectContaining({
        id: "c2",
        kind: "insight",
        origin: "chat",
        subject_id: "i1",
        chat_message_id: "m1",
        notability: 0.8,
        deleted_at: T + 3,
      }),
    ]);
  });

  it("takes recall cards, and keeps the one changes card a day", async () => {
    await db()
      .prepare(
        "INSERT INTO cards (id, user_id, kind, body, fades_at, created_at, updated_at) VALUES ('c3', 'u1', 'recall', 'Why?', ?, ?, ?)",
      )
      .bind(T, T, T)
      .run();
    await expect(
      db()
        .prepare(
          "INSERT INTO cards (id, user_id, kind, body, day, fades_at, created_at, updated_at) VALUES ('c4', 'u1', 'changes', 'Again', '2026-12-01', ?, ?, ?)",
        )
        .bind(T, T, T)
        .run(),
    ).rejects.toThrow();
    const { results } = await db()
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'cards' AND name LIKE 'cards_%' ORDER BY name",
      )
      .all<{ name: string }>();
    expect(results.map((r) => r.name)).toEqual([
      "cards_changes_day",
      "cards_fading",
      "cards_subject",
      "cards_user_board",
    ]);
  });
});
