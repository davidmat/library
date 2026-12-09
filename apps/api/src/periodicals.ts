/**
 * Periodicals (docs/product-spec.md, "Periodicals"): subscriptions to Sources and their Entries,
 * which are not items until saved. Everything here goes through the connector framework in
 * `@library/sources`; no code in this file knows one kind of source from another.
 *
 * Owner-facing reads and writes filter on the user and write change-log rows in the same batch.
 * The scheduler's two jobs (queueing due checks, expiring entries) run across users, as system
 * jobs, and still write each user's change-log rows.
 */
import type {
  Entry,
  EntryList,
  EntryQuery,
  EntryState,
  Source,
  SourceStatus,
} from "@library/schema";
import {
  type Checked,
  type Connector,
  connectorFor,
  type EntryDraft,
  readFields,
  SourceError,
  type SourceIo,
} from "@library/sources";
import { changeRow } from "./changes";
import { connectorAccount } from "./membership";
import { newId, now } from "./util";

/** Unread entries expire this long after they arrive (decision 53). */
export const ENTRY_LIFETIME_MS = 30 * 24 * 3600_000;
/** How often a working source is checked. */
export const CHECK_INTERVAL_MS = 3600_000;
/** The longest wait between checks of a failing source. */
const MAX_BACKOFF_MS = 24 * 3600_000;
/** A source that cannot recover (gone, or no feed at the address) is tried again this rarely. */
const GIVE_UP_BACKOFF_MS = 7 * 24 * 3600_000;
/** A check in progress holds its source for this long (Queue consumers stop after 15 minutes). */
const CHECK_LEASE_MS = 16 * 60_000;
/** At most this many new entries are taken from one check. */
const MAX_NEW_ENTRIES = 200;
/** Entries are written in JSON chunks under D1's statement size limit. */
const CHUNK_CHARS = 800_000;
/** Plain-text content kept per entry. */
const CONTENT_CHARS = 20_000;
/** Due sources queued per scheduler run, and entries expired per run. */
const SCHEDULE_LIMIT = 500;
/** A forced run leaves alone a source checked this recently. */
export const FORCED_CHECK_GAP_MS = 5 * 60_000;
const EXPIRE_LIMIT = 2000;

/** The queue message that checks one source. */
export interface CheckMessage {
  stage: "check";
  userId: string;
  sourceId: string;
}

interface SourceRow {
  id: string;
  kind: string;
  address: string;
  title: string | null;
  site_url: string | null;
  settings: string;
  cursor: string | null;
  status: SourceStatus;
  error: string | null;
  failures: number;
  last_checked_at: number | null;
  next_check_at: number;
  created_at: number;
  updated_at: number;
  unread_count?: number;
}

interface EntryRow {
  id: string;
  source_id: string;
  url: string;
  title: string | null;
  author: string | null;
  published_at: number | null;
  summary: string | null;
  state: EntryState;
  item_id: string | null;
  sort_at: number;
  expires_at: number;
  created_at: number;
  updated_at: number;
}

const SOURCE_COLUMNS =
  "id, kind, address, title, site_url, settings, cursor, status, error, failures, last_checked_at, next_check_at, created_at, updated_at";
const ENTRY_COLUMNS =
  "e.id, e.source_id, e.url, e.title, e.author, e.published_at, e.summary, e.state, e.item_id, e.sort_at, e.expires_at, e.created_at, e.updated_at";

/** States in which an entry still waits for the owner or the Librarian, and expires. */
const OPEN_STATES = "('unread', 'read')";

function toSource(row: SourceRow): Source {
  return {
    id: row.id,
    kind: row.kind,
    address: row.address,
    title: row.title,
    siteUrl: row.site_url,
    settings: JSON.parse(row.settings) as Record<string, string>,
    status: row.status,
    error: row.error,
    lastCheckedAt: row.last_checked_at,
    nextCheckAt: row.next_check_at,
    unreadCount: row.unread_count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toEntry(row: EntryRow): Entry {
  return {
    id: row.id,
    sourceId: row.source_id,
    url: row.url,
    title: row.title,
    author: row.author,
    publishedAt: row.published_at,
    summary: row.summary,
    state: row.state,
    itemId: row.item_id,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Source fields as written to the change log (the API's names). */
function sourceFields(source: Omit<Source, "id" | "unreadCount">): Record<string, unknown> {
  return { ...source };
}

export class Periodicals {
  constructor(
    private readonly db: D1Database,
    readonly userId: string,
  ) {}

  /** Subscriptions, newest first, with how many of their entries are still open. */
  async listSources(): Promise<Source[]> {
    const { results } = await this.db
      .prepare(
        `SELECT ${SOURCE_COLUMNS},
           (SELECT COUNT(*) FROM entries e WHERE e.source_id = sources.id AND e.deleted_at IS NULL
              AND e.state IN ${OPEN_STATES}) AS unread_count
         FROM sources WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at DESC, id`,
      )
      .bind(this.userId)
      .all<SourceRow>();
    return results.map(toSource);
  }

  async getSource(id: string): Promise<Source | null> {
    const row = await this.db
      .prepare(
        `SELECT ${SOURCE_COLUMNS} FROM sources WHERE user_id = ? AND id = ? AND deleted_at IS NULL`,
      )
      .bind(this.userId, id)
      .first<SourceRow>();
    return row ? toSource(row) : null;
  }

  /**
   * Subscribes through a connector. The form's values are checked against the connector's fields
   * and prepared by it; nothing is fetched here, the first check follows in the queue. Subscribing
   * twice to the same address returns the existing source.
   */
  async subscribe(
    kind: string,
    values: Record<string, string>,
  ): Promise<{ source: Source; created: boolean } | { error: string }> {
    const connector = connectorFor(kind);
    if (!connector) return { error: `unknown kind of source: ${kind}` };
    const fields = readFields(connector, values);
    if (typeof fields === "string") return { error: fields };
    let prepared: { address: string; settings: Record<string, string> };
    try {
      prepared = connector.prepare(fields);
    } catch (error) {
      if (error instanceof SourceError) return { error: error.message };
      throw error;
    }
    const existing = await this.db
      .prepare(
        `SELECT ${SOURCE_COLUMNS} FROM sources WHERE user_id = ? AND kind = ? AND address = ? AND deleted_at IS NULL`,
      )
      .bind(this.userId, kind, prepared.address)
      .first<SourceRow>();
    if (existing) return { source: toSource(existing), created: false };
    const at = now();
    const source: Source = {
      id: newId(),
      kind,
      address: prepared.address,
      title: null,
      siteUrl: null,
      settings: prepared.settings,
      status: "pending",
      error: null,
      lastCheckedAt: null,
      nextCheckAt: at,
      unreadCount: 0,
      createdAt: at,
      updatedAt: at,
    };
    const { id, unreadCount: _count, ...stored } = source;
    await this.db.batch([
      this.db
        .prepare(
          "INSERT INTO sources (id, user_id, kind, address, settings, next_check_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(id, this.userId, kind, source.address, JSON.stringify(source.settings), at, at, at),
      changeRow(this.db, this.userId, "source", id, sourceFields(stored)),
    ]);
    return { source, created: true };
  }

  /**
   * Unsubscribes. Entries that were saved or promoted stay where they went; the others are
   * removed with the subscription.
   */
  async unsubscribe(id: string): Promise<boolean> {
    if (!(await this.getSource(id))) return false;
    const at = now();
    const open = `FROM entries WHERE user_id = ? AND source_id = ? AND deleted_at IS NULL AND state IN ${OPEN_STATES}`;
    await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO changes (user_id, entity, entity_id, op, fields, created_at)
           SELECT user_id, 'entry', id, 'delete', '{}', ? ${open} ORDER BY sort_at, id`,
        )
        .bind(at, this.userId, id),
      this.db
        .prepare(
          `UPDATE entries SET deleted_at = ?, updated_at = ? WHERE id IN (SELECT id ${open})`,
        )
        .bind(at, at, this.userId, id),
      this.db
        .prepare("UPDATE sources SET deleted_at = ?, updated_at = ? WHERE user_id = ? AND id = ?")
        .bind(at, at, this.userId, id),
      changeRow(this.db, this.userId, "source", id, {}, "delete"),
    ]);
    return true;
  }

  /**
   * Entries, newest first. Without a state: every entry still in Periodicals, which is an open
   * one, or a saved or promoted one for the 30 days it would have lived.
   */
  async listEntries(query: EntryQuery, at = now()): Promise<EntryList> {
    const [beforeAt, beforeId] = parseCursor(query.before);
    const conditions = ["e.user_id = ?", "e.deleted_at IS NULL", "s.deleted_at IS NULL"];
    const values: unknown[] = [this.userId];
    if (query.source) {
      conditions.push("e.source_id = ?");
      values.push(query.source);
    }
    if (query.state) {
      conditions.push("e.state = ?");
      values.push(query.state);
    } else {
      conditions.push(`(e.state IN ${OPEN_STATES} OR (e.state != 'expired' AND e.expires_at > ?))`);
      values.push(at);
    }
    conditions.push("(e.sort_at < ? OR (e.sort_at = ? AND e.id > ?))");
    values.push(beforeAt, beforeAt, beforeId);
    const { results } = await this.db
      .prepare(
        `SELECT ${ENTRY_COLUMNS} FROM entries e JOIN sources s ON s.id = e.source_id
         WHERE ${conditions.join(" AND ")} ORDER BY e.sort_at DESC, e.id LIMIT ?`,
      )
      .bind(...values, query.limit + 1)
      .all<EntryRow>();
    const page = results.slice(0, query.limit);
    const last = page.at(-1);
    return {
      entries: page.map(toEntry),
      next: results.length > query.limit && last ? `${last.sort_at}.${last.id}` : null,
    };
  }

  async getEntry(id: string): Promise<Entry | null> {
    const row = await this.db
      .prepare(
        `SELECT ${ENTRY_COLUMNS} FROM entries e WHERE e.user_id = ? AND e.id = ? AND e.deleted_at IS NULL`,
      )
      .bind(this.userId, id)
      .first<EntryRow>();
    return row ? toEntry(row) : null;
  }

  /** Records that the owner saved an entry as an item. */
  async markSaved(entryId: string, itemId: string): Promise<Entry | null> {
    const at = now();
    await this.db.batch([
      this.db
        .prepare(
          "UPDATE entries SET state = 'saved', item_id = ?, updated_at = ? WHERE user_id = ? AND id = ?",
        )
        .bind(itemId, at, this.userId, entryId),
      changeRow(this.db, this.userId, "entry", entryId, {
        state: "saved",
        itemId,
        updatedAt: at,
      }),
    ]);
    return this.getEntry(entryId);
  }

  /**
   * Runs one check of a source: asks its connector, maps what it found, stores the entries that
   * are new and moves the cursor on. A failing source records why and is checked again later,
   * less often each time; a malformed feed never loses the entries that could be read.
   */
  async check(
    sourceId: string,
    io: SourceIo,
  ): Promise<"checked" | "unchanged" | "failed" | "busy"> {
    const at = io.now;
    const row = await this.db
      .prepare(
        `UPDATE sources SET check_started_at = ?
         WHERE user_id = ? AND id = ? AND deleted_at IS NULL
           AND (check_started_at IS NULL OR check_started_at < ?)
         RETURNING ${SOURCE_COLUMNS}`,
      )
      .bind(at, this.userId, sourceId, at - CHECK_LEASE_MS)
      .first<SourceRow>();
    if (!row) return "busy";
    try {
      const connector = connectorFor(row.kind);
      if (!connector)
        return await this.recordFailure(
          row,
          at,
          new SourceError(`unknown kind of source: ${row.kind}`, false),
        );
      const state = {
        address: row.address,
        settings: JSON.parse(row.settings) as Record<string, string>,
        cursor: row.cursor === null ? null : (JSON.parse(row.cursor) as unknown),
        account: await connectorAccount(this.db, this.userId, row.kind),
      };
      let checked: Checked<unknown>;
      let drafts: EntryDraft[];
      try {
        checked = await connector.check(state, io);
        drafts = checked.unchanged ? [] : mapAll(connector, checked.raw, state);
      } catch (error) {
        return await this.recordFailure(row, at, error);
      }
      const cursor = connector.cursor(state.cursor, checked, drafts);
      await this.db.batch([
        ...this.insertEntries(row.id, drafts, at),
        ...this.recordSuccess(row, checked, cursor, at),
      ]);
      return checked.unchanged ? "unchanged" : "checked";
    } catch (error) {
      // Let the queue retry: the lease must not hold the source until it runs out.
      await this.db
        .prepare("UPDATE sources SET check_started_at = NULL WHERE user_id = ? AND id = ?")
        .bind(this.userId, sourceId)
        .run();
      throw error;
    }
  }

  /**
   * Statements that insert new entries and their change rows. An entry the source already had
   * (by key, including expired and removed ones) is left alone.
   */
  private insertEntries(sourceId: string, drafts: EntryDraft[], at: number): D1PreparedStatement[] {
    if (drafts.length === 0) return [];
    const rows = drafts.map((d) => ({
      id: newId(),
      key: d.key,
      url: d.url,
      title: d.title,
      author: d.author,
      published_at: d.publishedAt,
      summary: d.summary,
      content: d.content ? d.content.slice(0, CONTENT_CHARS) : null,
      sort_at: d.publishedAt !== null && d.publishedAt <= at ? d.publishedAt : at,
    }));
    const statements = chunks(rows).map((chunk) =>
      this.db
        .prepare(
          `INSERT INTO entries (id, user_id, source_id, key, url, title, author, published_at, summary, content, sort_at, expires_at, created_at, updated_at)
           SELECT json_extract(value, '$.id'), ?, ?, json_extract(value, '$.key'), json_extract(value, '$.url'),
             json_extract(value, '$.title'), json_extract(value, '$.author'), json_extract(value, '$.published_at'),
             json_extract(value, '$.summary'), json_extract(value, '$.content'), json_extract(value, '$.sort_at'), ?, ?, ?
           FROM json_each(?) WHERE true
           ON CONFLICT (source_id, key) DO NOTHING`,
        )
        .bind(this.userId, sourceId, at + ENTRY_LIFETIME_MS, at, at, JSON.stringify(chunk)),
    );
    // Rows this check inserted are the ones created at its time: the lease keeps checks of one
    // source apart. Bodies download on demand, so the change carries everything but the content.
    statements.push(
      this.db
        .prepare(
          `INSERT INTO changes (user_id, entity, entity_id, op, fields, created_at)
           SELECT user_id, 'entry', id, 'upsert', json_object('sourceId', source_id, 'url', url,
             'title', title, 'author', author, 'publishedAt', published_at, 'summary', summary,
             'state', state, 'itemId', item_id, 'expiresAt', expires_at, 'createdAt', created_at,
             'updatedAt', updated_at), ?
           FROM entries WHERE user_id = ? AND source_id = ? AND created_at = ? ORDER BY sort_at, id`,
        )
        .bind(at, this.userId, sourceId, at),
    );
    return statements;
  }

  private recordSuccess(
    row: SourceRow,
    checked: Checked<unknown>,
    cursor: unknown,
    at: number,
  ): D1PreparedStatement[] {
    const fields: Record<string, unknown> = {
      status: "ok",
      error: null,
      lastCheckedAt: at,
      nextCheckAt: at + CHECK_INTERVAL_MS,
      updatedAt: at,
    };
    if (!checked.unchanged) {
      fields.title = checked.title ?? row.title;
      fields.siteUrl = checked.siteUrl ?? row.site_url;
    }
    // A source found at a new address moves there, unless the owner already follows that one.
    const moved = !checked.unchanged && checked.address ? checked.address : null;
    return [
      this.db
        .prepare(
          `UPDATE sources SET status = 'ok', error = NULL, failures = 0, cursor = ?, last_checked_at = ?,
             next_check_at = ?, check_started_at = NULL, updated_at = ?,
             title = COALESCE(?, title), site_url = COALESCE(?, site_url),
             address = CASE WHEN ? IS NOT NULL AND NOT EXISTS (
               SELECT 1 FROM sources o WHERE o.user_id = sources.user_id AND o.kind = sources.kind
                 AND o.address = ? AND o.deleted_at IS NULL AND o.id != sources.id) THEN ? ELSE address END
           WHERE user_id = ? AND id = ?`,
        )
        .bind(
          JSON.stringify(cursor),
          at,
          at + CHECK_INTERVAL_MS,
          at,
          checked.unchanged ? null : checked.title,
          checked.unchanged ? null : checked.siteUrl,
          moved,
          moved,
          moved,
          this.userId,
          row.id,
        ),
      changeRow(this.db, this.userId, "source", row.id, fields),
      ...(moved
        ? [
            this.db
              .prepare(
                `INSERT INTO changes (user_id, entity, entity_id, op, fields, created_at)
                 SELECT user_id, 'source', id, 'upsert', json_object('address', address), ?
                 FROM sources WHERE user_id = ? AND id = ?`,
              )
              .bind(at, this.userId, row.id),
          ]
        : []),
    ];
  }

  private async recordFailure(row: SourceRow, at: number, error: unknown): Promise<"failed"> {
    const failures = row.failures + 1;
    const recoverable = !(error instanceof SourceError) || error.retry;
    const wait = recoverable
      ? Math.min(CHECK_INTERVAL_MS * 2 ** (failures - 1), MAX_BACKOFF_MS)
      : GIVE_UP_BACKOFF_MS;
    const message =
      error instanceof SourceError
        ? error.message
        : `the source could not be read (${error instanceof Error ? error.message : String(error)})`;
    await this.db.batch([
      this.db
        .prepare(
          `UPDATE sources SET status = 'failing', error = ?, failures = ?, last_checked_at = ?,
             next_check_at = ?, check_started_at = NULL, updated_at = ? WHERE user_id = ? AND id = ?`,
        )
        .bind(message, failures, at, at + wait, at, this.userId, row.id),
      changeRow(this.db, this.userId, "source", row.id, {
        status: "failing",
        error: message,
        lastCheckedAt: at,
        nextCheckAt: at + wait,
        updatedAt: at,
      }),
    ]);
    return "failed";
  }
}

/** Maps raw results to entries: ones that map to nothing are skipped, repeated keys kept once. */
function mapAll<C>(
  connector: Connector<unknown, C>,
  raw: unknown[],
  state: {
    address: string;
    settings: Record<string, string>;
    cursor: C | null;
  },
): EntryDraft[] {
  const seen = new Set<string>();
  const drafts: EntryDraft[] = [];
  for (const item of raw) {
    let draft: EntryDraft | null;
    try {
      draft = connector.map(item, state);
    } catch {
      continue; // one entry that cannot be read never loses the others
    }
    if (!draft || seen.has(draft.key) || !/^https?:\/\//i.test(draft.url)) continue;
    seen.add(draft.key);
    drafts.push(draft);
    if (drafts.length === MAX_NEW_ENTRIES) break;
  }
  return drafts;
}

function chunks<T>(rows: T[]): T[][] {
  const result: T[][] = [];
  let current: T[] = [];
  let size = 0;
  for (const row of rows) {
    const length = JSON.stringify(row).length;
    if (current.length && size + length > CHUNK_CHARS) {
      result.push(current);
      current = [];
      size = 0;
    }
    current.push(row);
    size += length;
  }
  if (current.length) result.push(current);
  return result;
}

function parseCursor(cursor: string | undefined): [number, string] {
  if (!cursor) return [Number.MAX_SAFE_INTEGER, ""];
  const dot = cursor.indexOf(".");
  const at = Number(cursor.slice(0, dot));
  if (dot < 1 || !Number.isSafeInteger(at)) throw new RangeError("invalid cursor");
  return [at, cursor.slice(dot + 1)];
}

/**
 * The scheduled run (every 15 minutes): queues a check for each source that is due, and expires
 * entries whose 30 days have passed. Checks are spread through the queue, so one slow or broken
 * source never holds up the others. `force` (the admin page's "Run now", decision 370) also checks
 * sources that are not due yet, except those checked in the last `FORCED_CHECK_GAP_MS` and
 * failing ones, whose back-off it would otherwise undo.
 */
export async function runSchedule(
  env: Pick<Env, "DB" | "INGEST">,
  at = now(),
  { force = false }: { force?: boolean } = {},
): Promise<{ queued: number; expired: number }> {
  const { results } = await env.DB.prepare(
    `SELECT id, user_id FROM sources WHERE deleted_at IS NULL
       AND (next_check_at <= ?1 OR (?2 = 1 AND failures = 0 AND COALESCE(last_checked_at, 0) <= ?1 - ?3))
     ORDER BY next_check_at LIMIT ?4`,
  )
    .bind(at, force ? 1 : 0, FORCED_CHECK_GAP_MS, SCHEDULE_LIMIT)
    .all<{ id: string; user_id: string }>();
  if (results.length) {
    // Queued sources are not queued again by the next run while they wait their turn.
    await env.DB.prepare(
      "UPDATE sources SET next_check_at = ? WHERE id IN (SELECT value FROM json_each(?))",
    )
      .bind(at + CHECK_INTERVAL_MS, JSON.stringify(results.map((r) => r.id)))
      .run();
    for (let i = 0; i < results.length; i += 100)
      await env.INGEST.sendBatch(
        results.slice(i, i + 100).map((r) => ({
          body: { stage: "check", userId: r.user_id, sourceId: r.id } satisfies CheckMessage,
        })),
      );
  }
  return { queued: results.length, expired: await expireEntries(env.DB, at) };
}

/**
 * Expires unread and read entries whose 30 days are over; saved and promoted ones stay. The
 * row stays (without its content) so the source does not deliver the entry again.
 */
export async function expireEntries(db: D1Database, at = now()): Promise<number> {
  const due = `SELECT id FROM entries WHERE state IN ${OPEN_STATES} AND expires_at <= ? AND deleted_at IS NULL ORDER BY expires_at LIMIT ${EXPIRE_LIMIT}`;
  const [, updated] = await db.batch([
    db
      .prepare(
        `INSERT INTO changes (user_id, entity, entity_id, op, fields, created_at)
         SELECT user_id, 'entry', id, 'upsert', json_object('state', 'expired', 'updatedAt', ?), ?
         FROM entries WHERE id IN (${due}) ORDER BY expires_at, id`,
      )
      .bind(at, at, at),
    db
      .prepare(
        `UPDATE entries SET state = 'expired', content = NULL, updated_at = ? WHERE id IN (${due})`,
      )
      .bind(at, at),
  ]);
  return updated?.meta.changes ?? 0;
}

/** The connectors' access to the internet. */
export function sourceIo(
  fetchImpl: SourceIo["fetch"] = (input, init) => fetch(input, init),
): SourceIo {
  return { fetch: fetchImpl, now: now() };
}
