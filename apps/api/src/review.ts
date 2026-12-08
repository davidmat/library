/**
 * The Librarian's daily queue review (decision 41): relearn the interest profile, re-rank the
 * queue, move items untouched for 90 days to the Stacks, and report it in the Bulletin. It is plain
 * code, needs no model and so runs whatever the budget; the Librarian's model run that may follow
 * it (insights) is optional work.
 */

import { itemLabel, LibrarianActions } from "./librarian";
import { interestWeight, Members, siteOf } from "./membership";
import { now } from "./util";

const DAY = 24 * 3600_000;
/** Items untouched this long leave the queue for the Stacks. */
export const STACKS_AFTER_MS = 90 * DAY;

/** Owner actions that count as touching an item. */
const TOUCHES = ["saved", "opened", "progress", "queued", "kept"];

interface QueuedRow {
  id: string;
  title: string | null;
  url: string;
  author: string | null;
  site: string | null;
  progress: string;
  triage_score: number | null;
  queue_rank: number | null;
  created_at: number;
  touched_at: number;
  topics: string | null;
}

export interface ReviewResult {
  ranked: number;
  moved: { itemId: string; title: string }[];
  bulletinId: string | null;
}

/**
 * The order the queue should be read in. Each item scores on its triage score, how well its
 * Topics, author and site match the interest profile, whether reading has started, and how new it
 * is; the highest score comes first.
 */
export function rankQueue(items: QueuedRow[], weights: Map<string, number>, at: number): string[] {
  const weight = (kind: string, key: string | null) =>
    key ? weights.get(`${kind}:${key.toLowerCase()}`) : undefined;
  const scored = items.map((item) => {
    const signals = [
      ...(item.topics?.split("\u001f") ?? []).map((t) => weight("topic", t)),
      weight("author", item.author),
      weight("site", siteOf(item.url)),
    ].filter((w): w is number => w !== undefined);
    const interest = signals.length ? signals.reduce((a, b) => a + b, 0) / signals.length : 0;
    const age = Math.max(0, at - item.created_at) / DAY;
    const score =
      0.45 * (item.triage_score ?? 0.5) +
      0.3 * ((interest + 1) / 2) +
      0.15 * (item.progress === "in_progress" ? 1 : 0) +
      0.1 * Math.exp(-age / 30);
    return { id: item.id, score, created: item.created_at };
  });
  scored.sort((a, b) => b.score - a.score || b.created - a.created || a.id.localeCompare(b.id));
  return scored.map((s) => s.id);
}

export async function reviewQueue(
  db: D1Database,
  userId: string,
  options: { at?: number; runId?: string | null } = {},
): Promise<ReviewResult> {
  const at = options.at ?? now();
  const members = new Members(db, userId);
  await members.relearn(at);
  const actions = new LibrarianActions(db, userId, options.runId ?? null);

  const { results } = await db
    .prepare(
      `SELECT i.id, i.title, i.url, i.author, i.site, i.progress, i.triage_score, i.queue_rank, i.created_at,
         MAX(i.created_at,
           COALESCE((SELECT MAX(e.created_at) FROM events e WHERE e.user_id = i.user_id AND e.target_type = 'item'
             AND e.target_id = i.id AND e.kind IN (${TOUCHES.map(() => "?").join(", ")})), 0),
           COALESCE((SELECT MAX(h.created_at) FROM highlights h WHERE h.user_id = i.user_id AND h.item_id = i.id), 0)
         ) AS touched_at,
         (SELECT group_concat(t.name, char(31)) FROM item_topics it JOIN topics t ON t.id = it.topic_id
          WHERE it.item_id = i.id AND it.deleted_at IS NULL AND t.deleted_at IS NULL) AS topics
       FROM items i WHERE i.user_id = ? AND i.queued = 1 AND i.deleted_at IS NULL`,
    )
    .bind(...TOUCHES, userId)
    .all<QueuedRow>();

  const moved: ReviewResult["moved"] = [];
  const stale = results.filter((r) => at - r.touched_at >= STACKS_AFTER_MS);
  for (const item of stale) {
    const days = Math.floor((at - item.touched_at) / DAY);
    const result = await actions.moveToStacks(
      item.id,
      `Untouched for ${days} days: queued items move to the Stacks after 90 days (kept and searchable).`,
      at,
    );
    if ("ok" in result) moved.push({ itemId: item.id, title: itemLabel(item) });
  }

  const remaining = results.filter((r) => !stale.includes(r));
  const weights = new Map(
    (await members.interests()).map((i) => [`${i.kind}:${i.key.toLowerCase()}`, interestWeight(i)]),
  );
  const order = rankQueue(remaining, weights, at);
  const rerank = await actions.rerankQueue(
    order,
    "Daily queue review: ordered by triage score, match with the interest profile, reading started and freshness.",
    at,
  );
  const ranked = "ok" in rerank ? remaining.length : 0;

  const membership = await members.get();
  let bulletinId: string | null = null;
  const lastSummary = await db
    .prepare(
      "SELECT MAX(created_at) AS at FROM bulletin_entries WHERE user_id = ? AND kind = 'change_summary' AND deleted_at IS NULL",
    )
    .bind(userId)
    .first<{ at: number | null }>();
  const due =
    membership.settings.bulletinFrequency === "daily" ||
    !lastSummary?.at ||
    at - lastSummary.at >= 7 * DAY - 3600_000;
  if (due && (moved.length || ranked)) {
    const lines = [`Queue review: ${remaining.length} items in the queue, re-ranked.`];
    if (moved.length)
      lines.push(
        `Moved ${moved.length} item${moved.length === 1 ? "" : "s"} untouched for 90 days to the Stacks: ${moved
          .map((m) => `“${m.title}”`)
          .join(", ")}. Each can be put back from the activity log.`,
      );
    const top = order.slice(0, 3).map((id) => remaining.find((r) => r.id === id));
    if (top.length)
      lines.push(`Up next: ${top.map((t) => `“${t ? itemLabel(t) : ""}”`).join(", ")}.`);
    bulletinId = await actions.postBulletin("change_summary", lines.join("\n\n"), [
      ...moved.map((m) => ({ type: "item" as const, id: m.itemId })),
      ...("ok" in rerank ? [{ type: "activity" as const, id: rerank.activityId }] : []),
    ]);
  }
  await db
    .prepare("UPDATE users SET librarian_review_at = ? WHERE id = ?")
    .bind(at + DAY, userId)
    .run();
  return { ranked, moved, bulletinId };
}
