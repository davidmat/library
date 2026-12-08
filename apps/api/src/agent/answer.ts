/** Reading the citations out of the Librarian's answer to a question. */
import type { Citation, LibrarianAnswer } from "@library/schema";

const MARK = /\[(item|highlight):([A-Za-z0-9-]+)\]/g;

/**
 * The answer with the items and highlights it cites. A mark that names nothing in the owner's
 * library is dropped from the text, so an answer never cites what does not exist.
 */
export async function withCitations(
  db: D1Database,
  userId: string,
  text: string,
): Promise<LibrarianAnswer> {
  const citations: Citation[] = [];
  const valid = new Set<string>();
  for (const [, type, id] of text.matchAll(MARK)) {
    const key = `${type}:${id}`;
    if (valid.has(key) || !type || !id) continue;
    if (type === "item") {
      const item = await db
        .prepare(
          "SELECT id, title, url FROM items WHERE user_id = ? AND id = ? AND deleted_at IS NULL",
        )
        .bind(userId, id)
        .first<{ id: string; title: string | null; url: string }>();
      if (!item) continue;
      citations.push({ type: "item", id, itemId: id, title: item.title ?? item.url, quote: null });
    } else {
      const highlight = await db
        .prepare(
          `SELECT h.id, h.item_id, h.quote, i.title, i.url FROM highlights h JOIN items i ON i.id = h.item_id
           WHERE h.user_id = ? AND h.id = ? AND h.deleted_at IS NULL`,
        )
        .bind(userId, id)
        .first<{ id: string; item_id: string; quote: string; title: string | null; url: string }>();
      if (!highlight) continue;
      citations.push({
        type: "highlight",
        id,
        itemId: highlight.item_id,
        title: highlight.title ?? highlight.url,
        quote: highlight.quote,
      });
    }
    valid.add(key);
  }
  const answer = text
    .replace(MARK, (mark, type: string, id: string) => (valid.has(`${type}:${id}`) ? mark : ""))
    .replace(/[ \t]+([.,;:])/g, "$1")
    .trim();
  return { answer, citations };
}
