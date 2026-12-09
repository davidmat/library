/** Reading the citations, and what came from outside the library, out of the Librarian's answer. */
import type { Citation, LibrarianAnswer } from "@library/schema";

const MARK = /\[(item|highlight|page):([A-Za-z0-9-]+)\]/g;

/**
 * Where an answer's part from outside the library begins: a line that starts with these words
 * (decision 268). Everything after it is the Librarian's own knowledge or what it found on the
 * web, shown labelled and never written to an Encyclopedia page.
 */
export const OUTSIDE_MARK = "Outside the library:";
const OUTSIDE = /^\s*(?:\*\*|#+\s*)?outside the library:?(?:\*\*)?:?\s*/im;

/** An answer split into the part from the library and the part from outside it. */
export function splitOutside(text: string): { library: string; outside: string | null } {
  const match = OUTSIDE.exec(text);
  if (!match) return { library: text.trim(), outside: null };
  const outside = text.slice(match.index + match[0].length).trim();
  return { library: text.slice(0, match.index).trim(), outside: outside || null };
}

/**
 * The answer with the items, highlights and pages it cites. A mark that names nothing in the
 * owner's library is dropped from the text, so an answer never cites what does not exist. The part
 * from outside the library cites nothing in it: its marks are dropped.
 */
export async function withCitations(
  db: D1Database,
  userId: string,
  text: string,
): Promise<LibrarianAnswer> {
  const { library, outside } = splitOutside(text);
  const citations: Citation[] = [];
  const valid = new Set<string>();
  for (const [, type, id] of library.matchAll(MARK)) {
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
    } else if (type === "highlight") {
      const highlight = await db
        .prepare(
          `SELECT h.id, h.item_id, h.quote, i.title, i.url FROM highlights h JOIN items i ON i.id = h.item_id
           WHERE h.user_id = ? AND h.id = ? AND h.deleted_at IS NULL AND i.deleted_at IS NULL`,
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
    } else {
      const page = await db
        .prepare(
          "SELECT id, title FROM pages WHERE user_id = ? AND id = ? AND deleted_at IS NULL AND status <> 'retired'",
        )
        .bind(userId, id)
        .first<{ id: string; title: string }>();
      if (!page) continue;
      citations.push({ type: "page", id, itemId: null, title: page.title, quote: null });
    }
    valid.add(key);
  }
  const clean = (part: string, keep: (key: string) => boolean) =>
    part
      .replace(MARK, (mark, type: string, id: string) => (keep(`${type}:${id}`) ? mark : ""))
      .replace(/[ \t]+([.,;:])/g, "$1")
      .trim();
  return {
    answer: clean(library, (key) => valid.has(key)),
    citations,
    outside: outside ? clean(outside, () => false) || null : null,
  };
}
