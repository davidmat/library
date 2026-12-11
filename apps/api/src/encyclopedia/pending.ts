/**
 * New material the Encyclopedia has not taken in yet (decision 214). Saving, highlighting, adding
 * a note or marking an item Done marks the item; the compile run starts once marks stop arriving
 * for a while (`SETTLE_MS`), so a burst of activity is one run, not one per item. Kept to plain
 * statements so any module that changes the library can add a mark in its own transaction.
 */
import { changeRow } from "../changes";
import { newId } from "../util";
import { aboutLibraryIn } from "./text";

/** How long no new material must arrive before the compile run starts. */
export const SETTLE_MS = 10 * 60_000;

/** The statements that mark an item or a page as having new material, and note the activity. */
export function pendingStatements(
  db: D1Database,
  userId: string,
  targetType: "item" | "page",
  targetId: string,
  reason: string,
  at: number,
): D1PreparedStatement[] {
  // A page still waiting for its house-style rewrite (decision 563) keeps that reason.
  return [
    db
      .prepare(
        `INSERT INTO encyclopedia_pending (id, user_id, target_type, target_id, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, target_type, target_id)
         DO UPDATE SET reason = CASE WHEN encyclopedia_pending.reason = 'style' AND encyclopedia_pending.taken_at IS NULL
             THEN 'style' ELSE excluded.reason END,
           created_at = excluded.created_at, taken_at = NULL, given_back = 0`,
      )
      .bind(newId(), userId, targetType, targetId, reason, at),
    db.prepare("UPDATE users SET encyclopedia_activity_at = ? WHERE id = ?").bind(at, userId),
  ];
}

/** A source page row for a new item (decision 214: every item gets one at save). */
export function sourcePageInsert(
  db: D1Database,
  userId: string,
  itemId: string,
  title: string,
  at: number,
): D1PreparedStatement[] {
  const id = newId();
  return [
    db
      .prepare(
        `INSERT INTO pages (id, user_id, kind, title, item_id, created_at, updated_at)
         VALUES (?, ?, 'source', ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      )
      .bind(id, userId, title, itemId, at, at),
    changeRow(db, userId, "page", id, {
      kind: "source",
      title,
      itemId,
      status: "active",
      revision: 0,
      createdAt: at,
      updatedAt: at,
    }),
  ];
}

/** Marks what a compile run has taken in; new material on the same target marks it again. */
export async function takePending(
  db: D1Database,
  userId: string,
  ids: string[],
  at = Date.now(),
): Promise<void> {
  if (!ids.length) return;
  await db
    .prepare(
      `UPDATE encyclopedia_pending SET taken_at = ? WHERE user_id = ? AND id IN (${ids.map(() => "?").join(", ")})`,
    )
    .bind(at, userId, ...ids)
    .run();
}

/** How often one mark is given back before it stays taken, so a run that always fails stops. */
export const MAX_GIVE_BACKS = 3;

/**
 * Gives back what a compile run took in at `takenAt`, when the run failed or was cut off (issue
 * #142), at most `MAX_GIVE_BACKS` times per mark. A mark taken again or set again since then is
 * left alone. Returns how many marks stay taken because they reached the limit.
 */
export async function givePendingBack(
  db: D1Database,
  userId: string,
  ids: string[],
  takenAt: number,
  { count = true }: { count?: boolean } = {},
): Promise<{ givenBack: number; kept: number }> {
  if (!ids.length) return { givenBack: 0, kept: 0 };
  const marks = ids.map(() => "?").join(", ");
  // Material no run was started for goes back as it was, without counting against it.
  if (!count) {
    const result = await db
      .prepare(
        `UPDATE encyclopedia_pending SET taken_at = NULL WHERE user_id = ? AND taken_at = ? AND id IN (${marks})`,
      )
      .bind(userId, takenAt, ...ids)
      .run();
    return { givenBack: result.meta.changes ?? 0, kept: 0 };
  }
  const [given, kept] = await db.batch([
    db
      .prepare(
        `UPDATE encyclopedia_pending SET taken_at = NULL, given_back = given_back + 1
         WHERE user_id = ? AND taken_at = ? AND given_back < ? AND id IN (${marks})`,
      )
      .bind(userId, takenAt, MAX_GIVE_BACKS, ...ids),
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM encyclopedia_pending
         WHERE user_id = ? AND taken_at = ? AND given_back >= ? AND id IN (${marks})`,
      )
      .bind(userId, takenAt, MAX_GIVE_BACKS, ...ids),
  ]);
  return {
    givenBack: given?.meta.changes ?? 0,
    kept: (kept?.results[0] as { n: number } | undefined)?.n ?? 0,
  };
}

/**
 * A house-style mark (decision 563) is done only when its page no longer talks about the library.
 * After a compile run ends done, marks whose page still does are given back (counted, so a page
 * the Librarian cannot fix stops after `MAX_GIVE_BACKS` runs). Returns the pages given back.
 */
export async function giveBackUnfinishedStyle(
  db: D1Database,
  userId: string,
  ids: string[],
  takenAt: number,
): Promise<string[]> {
  if (!ids.length) return [];
  const { results } = await db
    .prepare(
      `SELECT m.id, p.id AS page_id, p.title, p.summary, p.body FROM encyclopedia_pending m
       JOIN pages p ON p.id = m.target_id AND p.user_id = m.user_id
       WHERE m.user_id = ? AND m.taken_at = ? AND m.reason = 'style' AND m.target_type = 'page'
         AND p.deleted_at IS NULL AND p.status = 'active'
         AND m.id IN (${ids.map(() => "?").join(", ")})`,
    )
    .bind(userId, takenAt, ...ids)
    .all<{ id: string; page_id: string; title: string; summary: string | null; body: string }>();
  const left = results.filter(
    (r) => aboutLibraryIn(`# ${r.title}\n\n${r.summary ?? ""}\n\n${r.body}`).length > 0,
  );
  await givePendingBack(
    db,
    userId,
    left.map((r) => r.id),
    takenAt,
  );
  return left.map((r) => r.page_id);
}

/**
 * Items saved before the Encyclopedia existed were never marked, so the compile run never took
 * them in (acceptance round 1: production had source pages but no concept page). Each cron marks
 * a batch of items that have never had a mark, as if just saved; items saved since are marked by
 * the pipeline and are left alone.
 */
export async function backfillPending(db: D1Database, at: number, limit = 200): Promise<number> {
  const { results } = await db
    .prepare(
      `SELECT i.user_id, i.id FROM items i
       WHERE i.deleted_at IS NULL AND i.status = 'ready' AND i.do_not_process = 0
         AND NOT EXISTS (SELECT 1 FROM encyclopedia_pending p
                         WHERE p.user_id = i.user_id AND p.target_type = 'item' AND p.target_id = i.id)
       LIMIT ?`,
    )
    .bind(limit)
    .all<{ user_id: string; id: string }>();
  if (!results.length) return 0;
  const users = [...new Set(results.map((r) => r.user_id))];
  await db.batch([
    ...results.map((row) =>
      db
        .prepare(
          `INSERT INTO encyclopedia_pending (id, user_id, target_type, target_id, reason, created_at)
           VALUES (?, ?, 'item', ?, 'saved before the Encyclopedia', ?) ON CONFLICT DO NOTHING`,
        )
        .bind(newId(), row.user_id, row.id, at),
    ),
    // Settled already unless the owner is active right now, so the next schedule takes them in.
    ...users.map((userId) =>
      db
        .prepare(
          "UPDATE users SET encyclopedia_activity_at = COALESCE(encyclopedia_activity_at, ?) WHERE id = ?",
        )
        .bind(at - SETTLE_MS, userId),
    ),
  ]);
  return results.length;
}
