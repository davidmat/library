/**
 * Reading the knowledge layer: links, the relationship catalogue, concept pages and Topics. The
 * pipeline writes them (enrichment.ts, connect.ts); the owner can dismiss a link.
 */
import type {
  ConceptPage,
  ConceptPageSummary,
  Item,
  Link,
  LinkEnd,
  LinkEndType,
  RelationType,
  Topic,
} from "@library/schema";
import { changeRow } from "./changes";
import { Highlights } from "./highlights";
import { ITEM_COLUMNS, type ItemRow, toItem } from "./library";
import { now } from "./util";

interface LinkRow {
  id: string;
  source_type: LinkEndType;
  source_id: string;
  target_type: LinkEndType;
  target_id: string;
  key: string;
  name: string;
  explanation: string;
  evidence: string;
  confidence: number;
  decided_by: "decision" | "generative" | "capture";
  dismissed_at: number | null;
  created_at: number;
}

export class Knowledge {
  constructor(
    private readonly db: D1Database,
    readonly userId: string,
  ) {}

  async relationTypes(): Promise<RelationType[]> {
    const { results } = await this.db
      .prepare(
        `SELECT id, key, name, definition, added_by, status FROM relation_types
         WHERE (user_id IS NULL OR user_id = ?) AND key <> 'links_to' ORDER BY created_at, key`,
      )
      .bind(this.userId)
      .all<{
        id: string;
        key: string;
        name: string;
        definition: string;
        added_by: "seed" | "librarian";
        status: "active" | "retired";
      }>();
    return results.map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      definition: r.definition,
      addedBy: r.added_by,
      status: r.status,
    }));
  }

  /**
   * Links touching any of the given ends, in either direction. Dismissed links are left out
   * unless asked for.
   */
  async links(
    ends: { type: LinkEndType; id: string }[],
    includeDismissed = false,
  ): Promise<Link[]> {
    if (!ends.length) return [];
    const match = ends
      .map(
        () =>
          "((l.source_type = ? AND l.source_id = ?) OR (l.target_type = ? AND l.target_id = ?))",
      )
      .join(" OR ");
    const params = ends.flatMap((e) => [e.type, e.id, e.type, e.id]);
    const { results } = await this.db
      .prepare(
        `SELECT l.id, l.source_type, l.source_id, l.target_type, l.target_id, r.key, r.name, l.explanation,
           l.evidence, l.confidence, l.decided_by, l.dismissed_at, l.created_at
         FROM links l JOIN relation_types r ON r.id = l.relation_type_id
         WHERE l.user_id = ? AND l.deleted_at IS NULL ${includeDismissed ? "" : "AND l.dismissed_at IS NULL"}
           AND (${match})
         ORDER BY l.created_at DESC`,
      )
      .bind(this.userId, ...params)
      .all<LinkRow>();
    const links: Link[] = [];
    for (const row of results) {
      const [source, target] = await Promise.all([
        this.end(row.source_type, row.source_id),
        this.end(row.target_type, row.target_id),
      ]);
      // An end that was deleted since takes the link out of view.
      if (!source || !target) continue;
      links.push({
        id: row.id,
        source,
        target,
        relation: { key: row.key, name: row.name },
        explanation: row.explanation,
        evidence: JSON.parse(row.evidence) as Link["evidence"],
        confidence: row.confidence,
        decidedBy: row.decided_by,
        dismissed: row.dismissed_at !== null,
        createdAt: row.created_at,
      });
    }
    return links;
  }

  /** Links of an item: those of the item itself and of its highlights. */
  async itemLinks(itemId: string): Promise<Link[]> {
    const { results } = await this.db
      .prepare("SELECT id FROM highlights WHERE user_id = ? AND item_id = ? AND deleted_at IS NULL")
      .bind(this.userId, itemId)
      .all<{ id: string }>();
    return this.links([
      { type: "item", id: itemId },
      ...results.map((r) => ({ type: "highlight" as const, id: r.id })),
    ]);
  }

  private async end(type: LinkEndType, id: string): Promise<LinkEnd | null> {
    if (type === "highlight") {
      const row = await this.db
        .prepare(
          `SELECT h.item_id, h.quote, i.title FROM highlights h JOIN items i ON i.id = h.item_id
           WHERE h.user_id = ? AND h.id = ? AND h.deleted_at IS NULL AND i.deleted_at IS NULL`,
        )
        .bind(this.userId, id)
        .first<{ item_id: string; quote: string; title: string | null }>();
      return row ? { type, id, itemId: row.item_id, title: row.title, quote: row.quote } : null;
    }
    if (type === "item") {
      const row = await this.db
        .prepare("SELECT title, url FROM items WHERE user_id = ? AND id = ? AND deleted_at IS NULL")
        .bind(this.userId, id)
        .first<{ title: string | null; url: string }>();
      return row ? { type, id, itemId: id, title: row.title ?? row.url, quote: "" } : null;
    }
    const row = await this.db
      .prepare(
        "SELECT title FROM concept_pages WHERE user_id = ? AND id = ? AND deleted_at IS NULL",
      )
      .bind(this.userId, id)
      .first<{ title: string }>();
    return row ? { type, id, itemId: null, title: row.title, quote: "" } : null;
  }

  /** Dismisses a link, or brings it back. Dismissed links are kept so they are not proposed again. */
  async setDismissed(id: string, dismissed: boolean): Promise<boolean> {
    const at = now();
    const row = await this.db
      .prepare("SELECT id FROM links WHERE user_id = ? AND id = ? AND deleted_at IS NULL")
      .bind(this.userId, id)
      .first();
    if (!row) return false;
    await this.db.batch([
      this.db
        .prepare("UPDATE links SET dismissed_at = ?, updated_at = ? WHERE user_id = ? AND id = ?")
        .bind(dismissed ? at : null, at, this.userId, id),
      changeRow(this.db, this.userId, "link", id, { dismissed, updatedAt: at }),
      this.db
        .prepare(
          "INSERT INTO events (id, user_id, kind, target_type, target_id, created_at) VALUES (?, ?, ?, 'link', ?, ?)",
        )
        .bind(crypto.randomUUID(), this.userId, dismissed ? "dismissed" : "restored", id, at),
    ]);
    return true;
  }

  async conceptPages(): Promise<ConceptPageSummary[]> {
    const { results } = await this.db
      .prepare(
        `SELECT p.id, p.title, p.description, p.version, p.updated_at,
           (SELECT COUNT(*) FROM concept_page_highlights m JOIN highlights h ON h.id = m.highlight_id
            WHERE m.concept_page_id = p.id AND m.deleted_at IS NULL AND h.deleted_at IS NULL) AS highlights
         FROM concept_pages p WHERE p.user_id = ? AND p.deleted_at IS NULL ORDER BY p.updated_at DESC`,
      )
      .bind(this.userId)
      .all<{
        id: string;
        title: string;
        description: string;
        version: number;
        updated_at: number;
        highlights: number;
      }>();
    return results.map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      version: r.version,
      highlights: r.highlights,
      updatedAt: r.updated_at,
    }));
  }

  async conceptPage(id: string): Promise<ConceptPage | null> {
    const page = await this.db
      .prepare(
        `SELECT id, title, description, body, version, generated_at, created_at, updated_at
         FROM concept_pages WHERE user_id = ? AND id = ? AND deleted_at IS NULL`,
      )
      .bind(this.userId, id)
      .first<{
        id: string;
        title: string;
        description: string;
        body: string;
        version: number;
        generated_at: number | null;
        created_at: number;
        updated_at: number;
      }>();
    if (!page) return null;
    // Passages in the order the body cites them: the generator numbers them oldest first.
    const { results } = await this.db
      .prepare(
        `SELECT h.id, h.item_id, h.quote, i.title FROM concept_page_highlights m
         JOIN highlights h ON h.id = m.highlight_id JOIN items i ON i.id = h.item_id
         WHERE m.user_id = ? AND m.concept_page_id = ? AND m.deleted_at IS NULL AND h.deleted_at IS NULL
         ORDER BY m.created_at DESC LIMIT 30`,
      )
      .bind(this.userId, id)
      .all<{ id: string; item_id: string; quote: string; title: string | null }>();
    return {
      id: page.id,
      title: page.title,
      description: page.description,
      body: page.body,
      version: page.version,
      generatedAt: page.generated_at,
      passages: results
        .reverse()
        .map((r) => ({ highlightId: r.id, itemId: r.item_id, itemTitle: r.title, quote: r.quote })),
      notes: await new Highlights(this.db, this.userId).conceptNotes(id),
      createdAt: page.created_at,
      updatedAt: page.updated_at,
    };
  }

  async topics(): Promise<(Topic & { items: number })[]> {
    const { results } = await this.db
      .prepare(
        `SELECT t.id, t.name, t.description, COUNT(i.id) AS items FROM topics t
         LEFT JOIN item_topics it ON it.topic_id = t.id AND it.deleted_at IS NULL
         LEFT JOIN items i ON i.id = it.item_id AND i.deleted_at IS NULL
         WHERE t.user_id = ? AND t.deleted_at IS NULL GROUP BY t.id ORDER BY items DESC, t.name`,
      )
      .bind(this.userId)
      .all<Topic & { items: number }>();
    return results;
  }

  async topicItems(topicId: string): Promise<{ topic: Topic; items: Item[] } | null> {
    const topic = await this.db
      .prepare(
        "SELECT id, name, description FROM topics WHERE user_id = ? AND id = ? AND deleted_at IS NULL",
      )
      .bind(this.userId, topicId)
      .first<Topic>();
    if (!topic) return null;
    const columns = ITEM_COLUMNS.split(", ")
      .map((c) => `i.${c}`)
      .join(", ");
    const { results } = await this.db
      .prepare(
        `SELECT ${columns} FROM item_topics it JOIN items i ON i.id = it.item_id
         WHERE it.user_id = ? AND it.topic_id = ? AND it.deleted_at IS NULL AND i.deleted_at IS NULL
         ORDER BY i.created_at DESC`,
      )
      .bind(this.userId, topicId)
      .all<ItemRow>();
    return { topic, items: results.map(toItem) };
  }
}
