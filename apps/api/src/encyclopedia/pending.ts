/**
 * New material the Encyclopedia has not taken in yet (decision 214). Saving, highlighting, adding
 * a note or marking an item Done marks the item; the compile run starts once marks stop arriving
 * for a while (`SETTLE_MS`), so a burst of activity is one run, not one per item. Kept to plain
 * statements so any module that changes the library can add a mark in its own transaction.
 */
import { changeRow } from "../changes";
import { newId } from "../util";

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
  return [
    db
      .prepare(
        `INSERT INTO encyclopedia_pending (id, user_id, target_type, target_id, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, target_type, target_id)
         DO UPDATE SET reason = excluded.reason, created_at = excluded.created_at, taken_at = NULL`,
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
