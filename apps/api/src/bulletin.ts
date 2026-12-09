/**
 * Acquisitions (docs/product-spec.md, "The Librarian"): what the Librarian suggests, each shown
 * as a Bulletin card (./cards.ts). The Librarian proposes through `LibrarianActions`; the owner
 * accepts or declines on the card, and outside assistants accept over MCP.
 */
import type { Acquisition, AcquisitionState } from "@library/schema";
import { Cards } from "./cards";
import { changeRow } from "./changes";
import { newId, now } from "./util";

/** How long an accept may hold a claim on its Acquisition before another may take it. */
const CLAIM_MS = 60_000;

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

  /**
   * Takes a pending Acquisition for one accept, so two quick taps cannot save it twice (issue
   * #88): `decided_at` marks it taken until `decide` records the outcome or `release` gives it
   * back. A claim older than a minute is a crashed request and may be taken again.
   */
  async claim(id: string, at = now()): Promise<boolean> {
    const result = await this.db
      .prepare(
        `UPDATE acquisitions SET decided_at = ? WHERE user_id = ? AND id = ? AND state = 'pending'
         AND (decided_at IS NULL OR decided_at < ?)`,
      )
      .bind(at, this.userId, id, at - CLAIM_MS)
      .run();
    return result.meta.changes === 1;
  }

  async release(id: string): Promise<void> {
    await this.db
      .prepare(
        "UPDATE acquisitions SET decided_at = NULL WHERE user_id = ? AND id = ? AND state = 'pending'",
      )
      .bind(this.userId, id)
      .run();
  }

  /** Records the owner's decision, with its behaviour event; its card leaves the board. */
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
    statements.push(
      ...(await new Cards(this.db, this.userId).settleSubjectStatements(
        "acquisition",
        id,
        state === "accepted" ? "accept" : "decline",
        at,
      )),
    );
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
