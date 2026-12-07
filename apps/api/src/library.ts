/**
 * Data access for one user's library. Every query filters on the user, so a caller holding one
 * user's Library cannot reach another user's rows (docs/data-model.md, "Scoping").
 */
import { contentText } from "@library/reader/text";
import {
  type Block,
  type ExtractorInfo,
  type Item,
  type ItemContent,
  type ItemStatus,
  type ItemType,
  itemTypeForUrl,
  type Progress,
  type ProgressUpdate,
} from "@library/schema";
import { changeRow } from "./changes";
import { Highlights } from "./highlights";
import { newId, now } from "./util";

interface ItemRow {
  id: string;
  type: ItemType;
  url: string;
  title: string | null;
  author: string | null;
  site: string | null;
  language: string | null;
  status: ItemStatus;
  error: string | null;
  progress: Progress;
  reading_offset: number | null;
  reading_fraction: number;
  created_at: number;
  updated_at: number;
}

/** A running stage older than this is presumed dead (Queue consumers stop after 15 minutes). */
const STAGE_LEASE_MS = 16 * 60 * 1000;

const ITEM_COLUMNS =
  "id, type, url, title, author, site, language, status, error, progress, reading_offset, reading_fraction, created_at, updated_at";

/** Reading this share of an item or more marks it done. */
export const DONE_FRACTION = 0.97;
const PROGRESS_ORDER: Progress[] = ["unread", "in_progress", "done"];

function toItem(row: ItemRow): Item {
  return {
    id: row.id,
    type: row.type,
    url: row.url,
    title: row.title,
    author: row.author,
    site: row.site,
    language: row.language,
    status: row.status,
    error: row.error,
    progress: row.progress,
    readingOffset: row.reading_offset,
    readingFraction: row.reading_fraction,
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

  /** Newest first. `before` is the `next` cursor of the previous page. */
  async listItems(limit = 100, before?: string): Promise<{ items: Item[]; next: string | null }> {
    const [beforeAt, beforeId] = parseCursor(before);
    const { results } = await this.db
      .prepare(
        `SELECT ${ITEM_COLUMNS} FROM items WHERE user_id = ? AND deleted_at IS NULL
         AND (created_at < ? OR (created_at = ? AND id > ?)) ORDER BY created_at DESC, id LIMIT ?`,
      )
      .bind(this.userId, beforeAt, beforeAt, beforeId, limit + 1)
      .all<ItemRow>();
    const items = results.slice(0, limit).map(toItem);
    const last = items.at(-1);
    return { items, next: results.length > limit && last ? `${last.createdAt}.${last.id}` : null };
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
      type: itemTypeForUrl(url),
      url,
      title: null,
      author: null,
      site: siteOf(url),
      language: null,
      status: "queued",
      error: null,
      progress: "unread",
      readingOffset: null,
      readingFraction: 0,
      createdAt: at,
      updatedAt: at,
    };
    await this.db.batch([
      this.db
        .prepare(
          "INSERT INTO items (id, user_id, type, url, site, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(item.id, this.userId, item.type, url, item.site, item.status, at, at),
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
      /** Set when the extractor decided the item's type (a site extractor). */
      type?: ItemType | null;
    },
  ): Promise<void> {
    const at = now();
    // One content row per item, so the content's identifier is the item's: concurrent writers can
    // never log an identifier other than the stored one.
    const id = itemId;
    // Highlights made on earlier content move to the same passage in the new content.
    const reanchored = await new Highlights(this.db, this.userId).reanchorStatements(
      itemId,
      contentText(content.blocks),
      at,
    );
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
          ...(content.type ? { type: content.type } : {}),
        },
        at,
      ),
      this.jobUpdate(itemId, "extract", "done", null, at),
      ...reanchored,
    ]);
  }

  /**
   * Saves where the owner is in an item. Progress follows the fraction read and never goes back
   * on its own; an explicit `progress` sets it either way.
   */
  async saveProgress(itemId: string, update: ProgressUpdate): Promise<Item | null> {
    const item = await this.getItem(itemId);
    if (!item) return null;
    const read: Progress =
      update.fraction >= DONE_FRACTION
        ? "done"
        : update.fraction > 0 || update.offset > 0
          ? "in_progress"
          : "unread";
    const progress =
      update.progress ??
      (PROGRESS_ORDER.indexOf(read) > PROGRESS_ORDER.indexOf(item.progress) ? read : item.progress);
    const at = now();
    const statements = this.itemUpdate(
      itemId,
      { progress, readingOffset: update.offset, readingFraction: update.fraction },
      at,
    );
    if (progress !== item.progress)
      statements.push(this.event("progress", itemId, at, { from: item.progress, to: progress }));
    await this.db.batch(statements);
    return {
      ...item,
      progress,
      readingOffset: update.offset,
      readingFraction: update.fraction,
      updatedAt: at,
    };
  }

  /** Records that the owner opened an item. */
  async recordOpened(itemId: string): Promise<boolean> {
    if (!(await this.getItem(itemId))) return false;
    await this.event("opened", itemId, now()).run();
    return true;
  }

  private event(kind: string, itemId: string, at: number, data?: unknown): D1PreparedStatement {
    return this.db
      .prepare(
        "INSERT INTO events (id, user_id, kind, target_type, target_id, data, created_at) VALUES (?, ?, ?, 'item', ?, ?, ?)",
      )
      .bind(
        newId(),
        this.userId,
        kind,
        itemId,
        data === undefined ? null : JSON.stringify(data),
        at,
      );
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

  /**
   * Takes a pipeline stage for this delivery. Only one delivery runs a stage at a time: a stage
   * that is running is "busy" until its lease runs out (a consumer that died), and a finished one
   * is "done".
   */
  async claim(itemId: string, stage: "snapshot" | "extract"): Promise<"claimed" | "done" | "busy"> {
    const at = now();
    const claimed = await this.db
      .prepare(
        `UPDATE jobs SET status = 'running', attempts = attempts + 1, updated_at = ?
         WHERE user_id = ? AND item_id = ? AND stage = ?
           AND (status = 'queued' OR (status = 'running' AND updated_at < ?)) RETURNING id`,
      )
      .bind(at, this.userId, itemId, stage, at - STAGE_LEASE_MS)
      .first();
    if (claimed) return "claimed";
    const job = await this.jobStatus(itemId, stage);
    return job === "done" ? "done" : "busy";
  }

  async jobStatus(itemId: string, stage: "snapshot" | "extract"): Promise<string | null> {
    const row = await this.db
      .prepare("SELECT status FROM jobs WHERE user_id = ? AND item_id = ? AND stage = ?")
      .bind(this.userId, itemId, stage)
      .first<{ status: string }>();
    return row?.status ?? null;
  }

  /** Releases a claimed stage after a failed attempt, so the queue's retry can claim it again. */
  async releaseAfterError(
    itemId: string,
    stage: "snapshot" | "extract",
    error: string,
  ): Promise<void> {
    await this.jobUpdate(itemId, stage, "queued", error, now()).run();
  }

  private itemUpdate(
    itemId: string,
    fields: Partial<
      Pick<
        Item,
        | "type"
        | "status"
        | "error"
        | "title"
        | "author"
        | "language"
        | "progress"
        | "readingOffset"
        | "readingFraction"
      >
    >,
    at: number,
  ): D1PreparedStatement[] {
    const columns = Object.keys(fields).map((name) =>
      name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
    );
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
  ): D1PreparedStatement {
    return this.db
      .prepare(
        "UPDATE jobs SET status = ?, error = ?, updated_at = ? WHERE user_id = ? AND item_id = ? AND stage = ?",
      )
      .bind(status, error, at, this.userId, itemId, stage);
  }
}

function parseCursor(cursor: string | undefined): [number, string] {
  if (!cursor) return [Number.MAX_SAFE_INTEGER, ""];
  const dot = cursor.indexOf(".");
  const at = Number(cursor.slice(0, dot));
  if (dot < 1 || !Number.isSafeInteger(at)) throw new RangeError("invalid cursor");
  return [at, cursor.slice(dot + 1)];
}

/** The host a URL belongs to, without "www.". */
export function siteOf(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}
