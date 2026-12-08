/**
 * The Bulletin and Acquisitions as the owner sees them (docs/product-spec.md, "The Librarian").
 * The Librarian writes to both through `LibrarianActions`; the owner reads, replies, accepts and
 * declines here.
 */
import type {
  Acquisition,
  AcquisitionState,
  BulletinEntry,
  BulletinKind,
  BulletinList,
  BulletinRef,
} from "@library/schema";
import { changeRow } from "./changes";
import { newId, now } from "./util";

interface BulletinRow {
  id: string;
  kind: BulletinKind;
  body: string;
  refs: string;
  reply: string | null;
  replied_at: number | null;
  created_at: number;
}

interface AcquisitionRow {
  id: string;
  url: string;
  title: string | null;
  reason: string;
  origin: Acquisition["origin"];
  entry_id: string | null;
  highlight_id: string | null;
  state: AcquisitionState;
  item_id: string | null;
  decided_at: number | null;
  created_at: number;
}

const ACQUISITION_COLUMNS =
  "id, url, title, reason, origin, entry_id, highlight_id, state, item_id, decided_at, created_at";

function toAcquisition(row: AcquisitionRow): Acquisition {
  return {
    id: row.id,
    url: row.url,
    title: row.title,
    reason: row.reason,
    origin: row.origin,
    entryId: row.entry_id,
    highlightId: row.highlight_id,
    state: row.state,
    itemId: row.item_id,
    decidedAt: row.decided_at,
    createdAt: row.created_at,
  };
}

export class Bulletin {
  constructor(
    private readonly db: D1Database,
    readonly userId: string,
  ) {}

  /** Newest first, with a label for each reference. */
  async list(limit = 30, before?: string): Promise<BulletinList> {
    const [at, id] = before ? cursorParts(before) : [Number.MAX_SAFE_INTEGER, ""];
    const { results } = await this.db
      .prepare(
        `SELECT id, kind, body, refs, reply, replied_at, created_at FROM bulletin_entries
         WHERE user_id = ? AND deleted_at IS NULL AND (created_at < ? OR (created_at = ? AND id > ?))
         ORDER BY created_at DESC, id LIMIT ?`,
      )
      .bind(this.userId, at, at, id, limit + 1)
      .all<BulletinRow>();
    const page = await Promise.all(results.slice(0, limit).map((row) => this.toEntry(row)));
    const last = page.at(-1);
    return {
      entries: page,
      next: results.length > limit && last ? `${last.createdAt}.${last.id}` : null,
    };
  }

  async get(id: string): Promise<BulletinEntry | null> {
    const row = await this.db
      .prepare(
        "SELECT id, kind, body, refs, reply, replied_at, created_at FROM bulletin_entries WHERE user_id = ? AND id = ? AND deleted_at IS NULL",
      )
      .bind(this.userId, id)
      .first<BulletinRow>();
    return row ? this.toEntry(row) : null;
  }

  private async toEntry(row: BulletinRow): Promise<BulletinEntry> {
    const refs = JSON.parse(row.refs) as BulletinRef[];
    return {
      id: row.id,
      kind: row.kind,
      body: row.body,
      refs: await Promise.all(refs.map(async (ref) => ({ ...ref, label: await this.label(ref) }))),
      reply: row.reply,
      repliedAt: row.replied_at,
      createdAt: row.created_at,
    };
  }

  private async label(ref: BulletinRef): Promise<string | null> {
    const query: Record<BulletinRef["type"], string> = {
      item: "SELECT COALESCE(title, url) AS label FROM items WHERE user_id = ? AND id = ?",
      highlight: "SELECT quote AS label FROM highlights WHERE user_id = ? AND id = ?",
      topic: "SELECT name AS label FROM topics WHERE user_id = ? AND id = ?",
      acquisition:
        "SELECT COALESCE(title, url) AS label FROM acquisitions WHERE user_id = ? AND id = ?",
      activity: "SELECT summary AS label FROM activities WHERE user_id = ? AND id = ?",
      entry: "SELECT COALESCE(title, url) AS label FROM entries WHERE user_id = ? AND id = ?",
      page: "SELECT title AS label FROM pages WHERE user_id = ? AND id = ?",
    };
    const row = await this.db
      .prepare(query[ref.type])
      .bind(this.userId, ref.id)
      .first<{ label: string | null }>();
    return row?.label ?? null;
  }

  /** The owner replies to an entry. The reply reaches the Librarian (the caller starts the run). */
  async reply(id: string, body: string): Promise<BulletinEntry | null> {
    const at = now();
    const result = await this.db
      .prepare(
        "UPDATE bulletin_entries SET reply = ?, replied_at = ?, updated_at = ? WHERE user_id = ? AND id = ? AND deleted_at IS NULL",
      )
      .bind(body, at, at, this.userId, id)
      .run();
    if (!result.meta.changes) return null;
    await changeRow(this.db, this.userId, "bulletin_entry", id, {
      reply: body,
      repliedAt: at,
    }).run();
    return this.get(id);
  }

  /** The owner's latest replies, newest first: they steer every run. */
  async recentReplies(
    limit = 10,
  ): Promise<{ id: string; body: string; reply: string; at: number }[]> {
    const { results } = await this.db
      .prepare(
        `SELECT id, body, reply, replied_at AS at FROM bulletin_entries
         WHERE user_id = ? AND reply IS NOT NULL AND deleted_at IS NULL ORDER BY replied_at DESC LIMIT ?`,
      )
      .bind(this.userId, limit)
      .all<{ id: string; body: string; reply: string; at: number }>();
    return results;
  }
}

export class Acquisitions {
  constructor(
    private readonly db: D1Database,
    readonly userId: string,
  ) {}

  /** Pending suggestions first, newest first within each state. */
  async list(state?: AcquisitionState): Promise<Acquisition[]> {
    const { results } = await this.db
      .prepare(
        `SELECT ${ACQUISITION_COLUMNS} FROM acquisitions WHERE user_id = ? AND deleted_at IS NULL
         AND (? IS NULL AND state != 'withdrawn' OR state = ?)
         ORDER BY state = 'pending' DESC, created_at DESC LIMIT 200`,
      )
      .bind(this.userId, state ?? null, state ?? null)
      .all<AcquisitionRow>();
    return results.map(toAcquisition);
  }

  async get(id: string): Promise<Acquisition | null> {
    const row = await this.db
      .prepare(
        `SELECT ${ACQUISITION_COLUMNS} FROM acquisitions WHERE user_id = ? AND id = ? AND deleted_at IS NULL`,
      )
      .bind(this.userId, id)
      .first<AcquisitionRow>();
    return row ? toAcquisition(row) : null;
  }

  /** Records the owner's decision, with its behaviour event. */
  async decide(
    id: string,
    state: "accepted" | "declined",
    itemId: string | null,
  ): Promise<Acquisition | null> {
    const current = await this.get(id);
    if (!current) return null;
    const at = now();
    const statements = [
      this.db
        .prepare(
          "UPDATE acquisitions SET state = ?, item_id = ?, decided_at = ?, updated_at = ? WHERE user_id = ? AND id = ?",
        )
        .bind(state, itemId, at, at, this.userId, id),
      changeRow(this.db, this.userId, "acquisition", id, { state, itemId, decidedAt: at }),
      this.db
        .prepare(
          "INSERT INTO events (id, user_id, kind, target_type, target_id, data, created_at) VALUES (?, ?, ?, 'acquisition', ?, ?, ?)",
        )
        .bind(
          newId(),
          this.userId,
          state,
          id,
          JSON.stringify({ url: current.url, origin: current.origin }),
          at,
        ),
    ];
    // A declined entry goes back to Periodicals as read; it may still expire there.
    if (state === "declined" && current.entryId)
      statements.push(
        this.db
          .prepare(
            "UPDATE entries SET state = 'read', updated_at = ? WHERE user_id = ? AND id = ? AND state = 'promoted'",
          )
          .bind(at, this.userId, current.entryId),
        changeRow(this.db, this.userId, "entry", current.entryId, { state: "read", updatedAt: at }),
      );
    await this.db.batch(statements);
    return this.get(id);
  }
}

function cursorParts(cursor: string): [number, string] {
  const dot = cursor.indexOf(".");
  const at = Number(cursor.slice(0, dot));
  if (dot < 0 || !Number.isFinite(at)) throw new RangeError("invalid cursor");
  return [at, cursor.slice(dot + 1)];
}
