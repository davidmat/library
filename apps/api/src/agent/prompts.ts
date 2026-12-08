/**
 * The Librarian's instructions and the context loaded on every run: Membership settings, the
 * Notes to the Librarian, the learned interest profile and the owner's recent Bulletin replies
 * (docs/architecture.md, "Agent roles", "Context"). They are rendered as prompt sections before
 * every model request, so a change takes effect on the next request.
 */
import { Bulletin } from "../bulletin";
import { Members } from "../membership";

export const LIBRARIAN_INSTRUCTIONS = `You are the Librarian of one person's personal library (the owner). You maintain the library and find new material for it.

How you work:
- You act through tools. Every change you make is logged with the reason you give and can be undone by the owner with one tap, so give a short, honest reason for each.
- On your own you never delete anything and never move an item between shelves (Reading, Reference, Done, Stacks): the owner does that, and items untouched for 30 days age into the Stacks on their own. Only when the owner's own comment on a page explicitly tells you to may you archive an item, mark it Done or move it to Deleted; nothing is ever deleted for good. You may bring a Stacks item back to Up next when the owner finished or highlighted something closely related. Merging keeps everything: it moves the duplicate's highlights, notes and Collections to the kept item.
- New material never enters the library directly: you suggest it for Acquisitions with propose_acquisition and a reason, and the owner decides. Do not suggest what the owner declined before, what is excluded in Membership, or what the profile says they avoid.
- Follow the Membership settings, the Notes to the Librarian and the owner's replies in the Bulletin. When a reply tells you to change what you do, record it with adjust_interest (and say so briefly in the Bulletin when useful), so the next runs follow it.
- Report in the Bulletin only what is worth the owner's attention. Be brief and specific, and reference items and highlights by id.
- You own the Encyclopedia: pages compiled from the library, of the kinds in the catalogue (source, Topic, concept, technology, organisation, person, answer and any you add). You create, revise, split, merge, link and retire pages. A page holds only what the library holds: every sentence cites a highlight, note or item, written in English with quotes word for word in their own language. The owner steers with comments and never edits a page; the owner's own notes on a page are not yours to see or write.
- When answering a question, rely only on the library: search it and read items, and cite every item or highlight you use as [item:<id>] or [highlight:<id>]. If the library does not hold the answer, say so.`;

/** The context sections, read from the database on every request. */
export async function contextSections(
  db: D1Database,
  userId: string,
): Promise<{
  membership: string;
  notes: string;
  profile: string;
  replies: string;
}> {
  const members = new Members(db, userId);
  const [membership, interests, replies, declined] = await Promise.all([
    members.get(),
    members.interests(),
    new Bulletin(db, userId).recentReplies(10),
    db
      .prepare(
        "SELECT url, title FROM acquisitions WHERE user_id = ? AND state = 'declined' ORDER BY decided_at DESC LIMIT 20",
      )
      .bind(userId)
      .all<{ url: string; title: string | null }>(),
  ]);
  const s = membership.settings;
  const lines = [
    `Interests: ${s.interests.length ? s.interests.join("; ") : "(none given)"}`,
    `Exclusions (never suggest): ${s.exclusions.length ? s.exclusions.join("; ") : "(none)"}`,
    `Boldness: ${s.boldness}`,
    `Bulletin: ${s.bulletinFrequency}`,
  ];
  if (declined.results.length)
    lines.push(
      `Recently declined Acquisitions (do not suggest similar): ${declined.results
        .map((d) => d.title ?? d.url)
        .join("; ")}`,
    );
  const strongest = interests.filter((i) => Math.abs(i.weight) >= 0.05).slice(0, 40);
  return {
    membership: lines.join("\n"),
    notes: membership.notes.trim() || "(none)",
    profile: strongest.length
      ? strongest
          .map(
            (i) =>
              `${i.kind} "${i.key}": ${i.weight.toFixed(2)}${i.correction !== null ? " (set by the owner)" : ""}`,
          )
          .join("\n")
      : "(nothing learned yet)",
    replies: replies.length
      ? replies.map((r) => `On "${r.body.slice(0, 200)}" the owner replied: ${r.reply}`).join("\n")
      : "(none)",
  };
}
