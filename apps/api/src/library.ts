/**
 * Data access for one user's library. Every query filters on the user, so a caller holding one
 * user's Library cannot reach another user's rows (docs/data-model.md, "Scoping").
 */
import type { Block, ExtractorInfo, Item, ItemContent, ItemStatus } from "@library/schema";
import { changeRow } from "./changes";
import { newId, now } from "./util";

interface ItemRow {
  id: string;
  url: string;
  title: string | null;
  author: string | null;
  site: string | null;
  language: string | null;
  status: ItemStatus;
  error: string | null;
  created_at: number;
  updated_at: number;
}

const ITEM_COLUMNS =
  "id, url, title, author, site, language, status, error, created_at, updated_at";

function toItem(row: ItemRow): Item {
  return {
    id: row.id,
    url: row.url,
    title: row.title,
    author: row.author,
    site: row.site,
    language: row.language,
    status: row.status,
    error: row.error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Item fields as written to the change log (the same names as the API's Item). */
function itemFields(item: Item): Record<string, unknown> {
  const { id: _id, ...fields } = item;
  return fields;
}

export interface SnapshotRecord {
  id: string;
  key: string;
  captureMethod: "client" | "server";
  contentHash: string;
  contentType: string;
  size: number;
}

export class Library {
  constructor(
    private readonly db: D1Database,
    readonly userId: string,
  ) {}

  async listItems(limit = 200): Promise<Item[]> {
    const { results } = await this.db
      .prepare(
        `SELECT ${ITEM_COLUMNS} FROM items WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at DESC, id LIMIT ?`,
      )
      .bind(this.userId, limit)
      .all<ItemRow>();
    return results.map(toItem);
  }

  async getItem(id: string): Promise<Item | null> {
    const row = await this.db
      .prepare(
        `SELECT ${ITEM_COLUMNS} FROM items WHERE user_id = ? AND id = ? AND deleted_at IS NULL`,
      )
      .bind(this.userId, id)
      .first<ItemRow>();
    return row ? toItem(row) : null;
  }

  /**
   * Creates an item, its first pipeline job, its change-log row and the "saved" event in one
   * transaction.
   */
  async createItem(url: string): Promise<Item> {
    const at = now();
    const item: Item = {
      id: newId(),
      url,
      title: null,
      author: null,
      site: siteOf(url),
      language: null,
      status: "queued",
      error: null,
      createdAt: at,
      updatedAt: at,
    };
    await this.db.batch([
      this.db
        .prepare(
          "INSERT INTO items (id, user_id, url, site, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(item.id, this.userId, url, item.site, item.status, at, at),
      changeRow(this.db, this.userId, "item", item.id, itemFields(item)),
      this.jobRow(item.id, "snapshot", "queued", at),
      this.db
        .prepare(
          "INSERT INTO events (id, user_id, kind, target_type, target_id, created_at) VALUES (?, ?, 'saved', 'item', ?, ?)",
        )
        .bind(newId(), this.userId, item.id, at),
    ]);
    return item;
  }

  async getSnapshot(itemId: string): Promise<SnapshotRecord | null> {
    const row = await this.db
      .prepare(
        "SELECT id, r2_key, capture_method, content_hash, content_type, size FROM snapshots WHERE user_id = ? AND item_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1",
      )
      .bind(this.userId, itemId)
      .first<{
        id: string;
        r2_key: string;
        capture_method: "client" | "server";
        content_hash: string;
        content_type: string;
        size: number;
      }>();
    return row
      ? {
          id: row.id,
          key: row.r2_key,
          captureMethod: row.capture_method,
          contentHash: row.content_hash,
          contentType: row.content_type,
          size: row.size,
        }
      : null;
  }

  /** Records the stored snapshot, moves the item on to extraction and queues that job. */
  async recordSnapshot(itemId: string, snapshot: Omit<SnapshotRecord, "id">): Promise<void> {
    const at = now();
    const id = newId();
    await this.db.batch([
      this.db
        .prepare(
          "INSERT INTO snapshots (id, user_id, item_id, r2_key, capture_method, content_hash, content_type, size, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          id,
          this.userId,
          itemId,
          snapshot.key,
          snapshot.captureMethod,
          snapshot.contentHash,
          snapshot.contentType,
          snapshot.size,
          at,
          at,
        ),
      changeRow(this.db, this.userId, "snapshot", id, {
        itemId,
        captureMethod: snapshot.captureMethod,
        contentHash: snapshot.contentHash,
        contentType: snapshot.contentType,
        size: snapshot.size,
        createdAt: at,
        updatedAt: at,
      }),
      ...this.itemUpdate(itemId, { status: "extracting" }, at),
      this.jobUpdate(itemId, "snapshot", "done", null, at),
      this.jobRow(itemId, "extract", "queued", at),
    ]);
  }

  /** Stores the canonical content (replacing any earlier extraction) and marks the item ready. */
  async recordContent(
    itemId: string,
    content: {
      blocks: Block[];
      extractor: ExtractorInfo;
      quality: number;
      trace: unknown;
      title: string | null;
      author: string | null;
      language: string | null;
    },
  ): Promise<void> {
    const at = now();
    const existing = await this.db
      .prepare("SELECT id FROM contents WHERE user_id = ? AND item_id = ?")
      .bind(this.userId, itemId)
      .first<{ id: string }>();
    const id = existing?.id ?? newId();
    await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO contents (id, user_id, item_id, blocks, extractor_name, extractor_version, quality, trace, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (item_id) DO UPDATE SET blocks = excluded.blocks, extractor_name = excluded.extractor_name,
             extractor_version = excluded.extractor_version, quality = excluded.quality, trace = excluded.trace,
             updated_at = excluded.updated_at, deleted_at = NULL`,
        )
        .bind(
          id,
          this.userId,
          itemId,
          JSON.stringify(content.blocks),
          content.extractor.name,
          content.extractor.version,
          content.quality,
          JSON.stringify(content.trace),
          at,
          at,
        ),
      // Bodies download on demand (docs/architecture.md, "Sync"), so the change carries metadata only.
      changeRow(this.db, this.userId, "content", id, {
        itemId,
        extractor: content.extractor,
        quality: content.quality,
        updatedAt: at,
      }),
      ...this.itemUpdate(
        itemId,
        {
          status: "ready",
          error: null,
          title: content.title,
          author: content.author,
          language: content.language,
        },
        at,
      ),
      this.jobUpdate(itemId, "extract", "done", null, at),
    ]);
  }

  async getContent(itemId: string): Promise<ItemContent | null> {
    const row = await this.db
      .prepare(
        "SELECT blocks, extractor_name, extractor_version, quality FROM contents WHERE user_id = ? AND item_id = ? AND deleted_at IS NULL",
      )
      .bind(this.userId, itemId)
      .first<{
        blocks: string;
        extractor_name: string;
        extractor_version: string;
        quality: number;
      }>();
    if (!row) return null;
    return {
      itemId,
      blocks: JSON.parse(row.blocks) as Block[],
      extractor: { name: row.extractor_name, version: row.extractor_version },
      quality: row.quality,
    };
  }

  /** Marks a stage as failed for good. The item stays usable with what earlier stages produced. */
  async recordFailure(itemId: string, stage: "snapshot" | "extract", error: string): Promise<void> {
    const at = now();
    await this.db.batch([
      ...this.itemUpdate(itemId, { status: "failed", error }, at),
      this.jobUpdate(itemId, stage, "failed", error, at),
    ]);
  }

  async recordAttempt(
    itemId: string,
    stage: "snapshot" | "extract",
    error: string | null,
  ): Promise<void> {
    await this.jobUpdate(itemId, stage, error ? "queued" : "running", error, now(), true).run();
  }

  private itemUpdate(
    itemId: string,
    fields: Partial<Pick<Item, "status" | "error" | "title" | "author" | "language">>,
    at: number,
  ): D1PreparedStatement[] {
    const columns = Object.keys(fields);
    const assignments = columns.map((name) => `${name} = ?`).join(", ");
    return [
      this.db
        .prepare(`UPDATE items SET ${assignments}, updated_at = ? WHERE user_id = ? AND id = ?`)
        .bind(...Object.values(fields), at, this.userId, itemId),
      changeRow(this.db, this.userId, "item", itemId, { ...fields, updatedAt: at }),
    ];
  }

  private jobRow(itemId: string, stage: string, status: string, at: number): D1PreparedStatement {
    return this.db
      .prepare(
        `INSERT INTO jobs (id, user_id, item_id, stage, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (item_id, stage) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`,
      )
      .bind(newId(), this.userId, itemId, stage, status, at, at);
  }

  private jobUpdate(
    itemId: string,
    stage: string,
    status: string,
    error: string | null,
    at: number,
    countAttempt = false,
  ): D1PreparedStatement {
    return this.db
      .prepare(
        `UPDATE jobs SET status = ?, error = ?, updated_at = ?${countAttempt ? ", attempts = attempts + 1" : ""} WHERE user_id = ? AND item_id = ? AND stage = ?`,
      )
      .bind(status, error, at, this.userId, itemId, stage);
  }
}

/** The host a URL belongs to, without "www.". */
export function siteOf(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}
