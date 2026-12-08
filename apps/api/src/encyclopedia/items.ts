/**
 * Item actions that reach into the Encyclopedia: moving an item to Deleted and back (decision
 * 224), and the moves the Librarian makes only when the owner's own comment tells it to: Archive,
 * Done and Delete (decision 227). Each instructed move is logged as asked by the owner, with the
 * owner's words, and is undone with one tap. Nothing here deletes permanently.
 */
import type { Item, Shelf } from "@library/schema";
import { Activities, type UndoStep } from "../activity";
import { Deletion } from "../deletion";
import { type ActionResult, itemLabel } from "../librarian";
import { Library } from "../library";
import { newId, now } from "../util";
import { restoreItemPages, withdrawItem } from "./lifecycle";
import { pendingStatements } from "./pending";

/** The owner's Delete: the item goes to Deleted and the Encyclopedia stops citing it. */
export async function deleteItem(
  db: D1Database,
  userId: string,
  itemId: string,
): Promise<Item | null> {
  const item = await new Deletion(db, userId).softDelete(itemId);
  if (item) await withdrawItem(db, userId, item);
  return item;
}

/** The owner's Restore: the item comes back from Deleted, and so do the pages it changed. */
export async function restoreItem(
  db: D1Database,
  userId: string,
  itemId: string,
): Promise<Item | "missing" | "not deleted"> {
  const result = await new Deletion(db, userId).restore(itemId);
  if (typeof result !== "string") await restoreItemPages(db, userId, itemId);
  return result;
}

/** What the owner's words must say for each move (decision 227: only on explicit instruction). */
const ASKS: Record<"archive" | "done" | "delete", RegExp> = {
  archive: /\b(archive|stacks?)\b/i,
  done: /\b(done|finished|mark(ed)? (it |this )?as read)\b/i,
  delete: /\b(delete|remove|trash|bin|get rid of)\b/i,
};

/**
 * Moves the Librarian makes on the owner's instruction in a comment. `instruction` is the
 * owner's words that ask for it, which must be in the comment as written: a comment that does not
 * ask can only be answered with an offer, and a comment from an outside assistant never moves
 * anything (decision 227).
 */
export class InstructedActions {
  constructor(
    private readonly db: D1Database,
    readonly userId: string,
    private readonly runId: string | null,
    private readonly comment: {
      id: string;
      pageId: string;
      body: string;
      author: "owner" | "assistant";
    },
  ) {}

  private check(kind: keyof typeof ASKS, instruction: string): string | null {
    if (this.comment.author !== "owner")
      return "an outside assistant's comment is a question only: offer the move to the owner instead";
    const words = instruction.trim();
    if (words.length < 3 || !this.comment.body.toLowerCase().includes(words.toLowerCase()))
      return "quote the owner's words that ask for this exactly as they wrote them in the comment";
    if (!ASKS[kind].test(words))
      return `the owner's words do not ask for this; offer it in your reply instead`;
    return null;
  }

  private async item(itemId: string) {
    return this.db
      .prepare(
        "SELECT id, title, url, shelf, shelf_changed_at, shelf_changed_by, resurfaced_at, touched_at FROM items WHERE user_id = ? AND id = ? AND deleted_at IS NULL",
      )
      .bind(this.userId, itemId)
      .first<{
        id: string;
        title: string | null;
        url: string;
        shelf: Shelf;
        shelf_changed_at: number;
        shelf_changed_by: string;
        resurfaced_at: number | null;
        touched_at: number;
      }>();
  }

  private record(
    action: string,
    itemId: string,
    summary: string,
    instruction: string,
    undo: UndoStep[],
    at: number,
  ) {
    return new Activities(this.db, this.userId).record(
      {
        role: "librarian",
        origin: { via: "comment", commentId: this.comment.id, pageId: this.comment.pageId },
        action,
        targetType: "item",
        targetId: itemId,
        summary,
        reason: `Asked by the owner in a comment: “${instruction.trim()}”`,
        undo,
        runId: this.runId,
      },
      at,
    );
  }

  /** Archive or Done: the item moves shelf as if the owner had moved it. */
  async moveToShelf(
    itemId: string,
    shelf: "stacks" | "done",
    instruction: string,
  ): Promise<ActionResult> {
    const refused = this.check(shelf === "stacks" ? "archive" : "done", instruction);
    if (refused) return { error: refused };
    const item = await this.item(itemId);
    if (!item) return { error: "no such item" };
    if (item.shelf === shelf)
      return { error: `the item is already ${shelf === "done" ? "Done" : "in the Stacks"}` };
    const at = now();
    const summary =
      shelf === "done"
        ? `Marked “${itemLabel(item)}” Done`
        : `Archived “${itemLabel(item)}” to the Stacks`;
    const { id, statements } = this.record(
      shelf === "done" ? "mark_done" : "archive_item",
      itemId,
      summary,
      instruction,
      [
        {
          op: "set",
          table: "items",
          id: itemId,
          values: {
            shelf: item.shelf,
            shelf_changed_at: item.shelf_changed_at,
            shelf_changed_by: item.shelf_changed_by,
            resurfaced_at: item.resurfaced_at,
            touched_at: item.touched_at,
          },
        },
      ],
      at,
    );
    await this.db.batch([
      ...new Library(this.db, this.userId).shelfStatements(itemId, shelf, "owner", at),
      this.db
        .prepare(
          "INSERT INTO events (id, user_id, kind, target_type, target_id, data, created_at) VALUES (?, ?, ?, 'item', ?, ?, ?)",
        )
        .bind(
          newId(),
          this.userId,
          shelf === "done" ? "done" : "archived",
          itemId,
          JSON.stringify({ from: item.shelf, via: "comment" }),
          at,
        ),
      ...(shelf === "done"
        ? pendingStatements(this.db, this.userId, "item", itemId, "marked Done", at)
        : []),
      ...statements,
    ]);
    return { ok: true, activityId: id, summary };
  }

  /** Delete: the item moves to Deleted, where the owner can restore it or empty it for good. */
  async moveToDeleted(itemId: string, instruction: string): Promise<ActionResult> {
    const refused = this.check("delete", instruction);
    if (refused) return { error: refused };
    const item = await this.item(itemId);
    if (!item) return { error: "no such item" };
    const at = now();
    const summary = `Moved “${itemLabel(item)}” to Deleted`;
    const { id, statements } = this.record(
      "move_to_deleted",
      itemId,
      summary,
      instruction,
      [{ op: "restore_item", table: "items", id: itemId }],
      at,
    );
    await deleteItem(this.db, this.userId, itemId);
    await this.db.batch(statements);
    return { ok: true, activityId: id, summary };
  }
}
