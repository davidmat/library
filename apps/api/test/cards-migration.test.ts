/**
 * Milestone 13: migration 0017 carries the Bulletin over to cards. An empty database is migrated
 * to 0016, filled with Bulletin entries of every kind and Acquisitions in every state, and then
 * migrated to 0017.
 */
import { applyD1Migrations, env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";

const db = () => env.CARDS_MIGRATION_DB;
const T = 1_765_000_000_000;

beforeAll(async () => {
  const migrations = env.TEST_MIGRATIONS;
  const at = migrations.findIndex((m) => m.name.startsWith("0017_"));
  expect(at).toBeGreaterThan(0);
  await applyD1Migrations(db(), migrations.slice(0, at));
  const run = (sql: string, ...values: unknown[]) =>
    db()
      .prepare(sql)
      .bind(...values);
  const entry = (id: string, kind: string, refs: string, reply: string | null = null) =>
    run(
      "INSERT INTO bulletin_entries (id, user_id, kind, body, refs, reply, created_at, updated_at) VALUES (?, 'u1', ?, ?, ?, ?, ?, ?)",
      id,
      kind,
      `Entry ${id}`,
      refs,
      reply,
      T,
      T,
    );
  const acquisition = (id: string, state: string) =>
    run(
      "INSERT INTO acquisitions (id, user_id, url, title, reason, origin, state, created_at, updated_at) VALUES (?, 'u1', ?, ?, ?, 'reference', ?, ?, ?)",
      id,
      `https://acq.example/${id}`,
      `Acquisition ${id}`,
      `Reason ${id}`,
      state,
      T,
      T,
    );
  await db().batch([
    run(
      "INSERT INTO invites (id, token_hash, created_at, expires_at) VALUES ('inv', 'hash', ?, ?)",
      T,
      T,
    ),
    run(
      "INSERT INTO users (id, name, invite_id, created_at, updated_at) VALUES ('u1', 'Owner', 'inv', ?, ?)",
      T,
      T,
    ),
    run(
      "INSERT INTO activities (id, user_id, role, action, target_type, target_id, summary, reason, undo, created_at, updated_at) VALUES ('act1', 'u1', 'librarian', 'move_to_stacks', 'item', 'x', 'Moved', 'Old', '[]', ?, ?)",
      T,
      T,
    ),
    entry("b-insight", "insight", "[]"),
    entry("b-page", "insight", '[{"type":"page","id":"p1"}]'),
    entry("b-change", "change_summary", '[{"type":"activity","id":"act1"}]'),
    entry("b-answer", "answer", "[]"),
    entry("b-question", "question", "[]", "Yes please"),
    acquisition("a-pending", "pending"),
    acquisition("a-declined", "declined"),
    acquisition("a-accepted", "accepted"),
  ]);
  await applyD1Migrations(db(), migrations.slice(at, at + 1));
});

describe("migration 0017", () => {
  it("turns Bulletin entries into cards", async () => {
    const { results } = await db()
      .prepare("SELECT id, kind, origin, state, body FROM cards WHERE id LIKE 'b-%' ORDER BY id")
      .all();
    expect(results).toEqual([
      {
        id: "b-answer",
        kind: "insight",
        origin: "automatic",
        state: "new",
        body: "Entry b-answer",
      },
      {
        id: "b-change",
        kind: "changes",
        origin: "automatic",
        state: "new",
        body: "Entry b-change",
      },
      {
        id: "b-insight",
        kind: "insight",
        origin: "automatic",
        state: "new",
        body: "Entry b-insight",
      },
      {
        id: "b-page",
        kind: "encyclopedia_update",
        origin: "automatic",
        state: "new",
        body: "Entry b-page",
      },
      // Replied to: the owner acted on it, so it is in the history.
      {
        id: "b-question",
        kind: "question",
        origin: "automatic",
        state: "acted",
        body: "Entry b-question",
      },
    ]);
  });

  it("turns pending Acquisitions into Acquisition cards, and only those", async () => {
    const { results } = await db()
      .prepare(
        "SELECT kind, body, subject_type, subject_id, refs FROM cards WHERE kind = 'acquisition'",
      )
      .all();
    expect(results).toEqual([
      {
        kind: "acquisition",
        body: "Reason a-pending",
        subject_type: "acquisition",
        subject_id: "a-pending",
        refs: '[{"type":"acquisition","id":"a-pending"}]',
      },
    ]);
  });

  it("logs every card for sync and marks earlier actions as reported", async () => {
    const changes = await db()
      .prepare("SELECT COUNT(*) AS n FROM changes WHERE entity = 'card'")
      .first<{ n: number }>();
    expect(changes?.n).toBe(6);
    const activity = await db()
      .prepare("SELECT card_id FROM activities WHERE id = 'act1'")
      .first<{ card_id: string | null }>();
    expect(activity?.card_id).toBe("");
    const fades = await db()
      .prepare("SELECT MIN(fades_at) AS at FROM cards")
      .first<{ at: number }>();
    expect(fades?.at).toBeGreaterThan(Date.now());
  });
});
