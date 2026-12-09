/**
 * Item actions that reach into the Encyclopedia: moving an item to Deleted and back (decision
 * 224), and the moves the Librarian makes only when the owner's own words tell it to, in a comment
 * or in Chat: Archive, Done, Delete and changing a Collection (decision 227), and keeping a
 * standing instruction in the Notes to the Librarian (decision 228). Each is logged as asked by
 * the owner, with the owner's words, and is undone with one tap. Nothing here deletes permanently.
 */
import type { ActivityOrigin, Item, Shelf } from "@library/schema";
import { Activities, type UndoStep } from "../activity";
import { changeRow } from "../changes";
import { Collections } from "../collections";
import { Deletion } from "../deletion";
import { type ActionResult, itemLabel } from "../librarian";
import { Library } from "../library";
import { Members } from "../membership";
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
const ASKS: Record<"archive" | "done" | "delete" | "collection", RegExp> = {
  // "drop", "retire" and "shelve" ask only with the item named ("retire the repo"), or with a bare
  // "it", "this" or "that" (see PRONOUN_ARCHIVE): "drop the second paragraph" is about the page.
  archive:
    /\b(archive|stacks?)\b|\b(drop|retire|shelve) (the|this|that) (repo|repository|item|article|video|pdf|paper|book)(?=\s*([.,;:!?)]|$))/i,
  done: /\b(done|finished|mark(ed)? (it |this )?as read)\b/i,
  delete: /\b(delete|remove|trash|bin|get rid of)\b/i,
  collection: /\bcollections?\b/i,
};

/**
 * "drop it", "retire this", "shelve that" with nothing after the pronoun. It names the item only when
 * a sentence of the comment or message has the item as its subject ("the request repo is
 * deprecated, drop it"; not "the repo link is dead, drop it"), and only on a comment about the
 * whole page or in Chat: on a quoted passage, "it" is the passage.
 */
const PRONOUN_ARCHIVE = /\b(drop|retire|shelve) (it|this|that)(?=\s*([.,;:!?)]|$))/i;
/** The verb of a move: a negation counts only right before it ("don't drop it", "never delete"). */
const MOVE_VERB =
  /\b(drop|retire|shelve|archive|stack|delete|remove|trash|bin|get rid of|mark|finish|move|add|put|file)\b/i;
/** A negation that ends right before the verb, with at most one word between ("do not ever drop"). */
const NEGATED = /(\bnot|\bnever|n['’]t|\bdont|\bno need to|\bcannot)\s+([\w'’]+\s+)?$/i;

/** A sentence whose subject is the item: "This repo is deprecated", "The old article was wrong". */
const ITEM_SUBJECT =
  /^(the|this|that)\s+([\w.'’-]+\s+){0,3}(repo|repository|item|article|video|pdf|paper|book)\s+(is|are|was|were|has|seems|looks|feels)\b/i;

/** The sentence of `body` that holds the character at `at`, trimmed. */
function sentenceAt(body: string, at: number): string {
  // A sentence ends at ".", "!" or "?" followed by a space: "Node.js" or "nodejs.org" do not end one.
  let start = 0;
  for (const end of body.slice(0, at).matchAll(/[.!?]+\s/g)) start = end.index + end[0].length;
  return body.slice(start).trim();
}

/** Where the owner's words came from: a comment on a page, or a message in Chat. */
export type Instruction =
  | {
      via: "comment";
      id: string;
      pageId: string;
      body: string;
      author: "owner" | "assistant";
      /** The comment is on a quoted passage rather than the whole page. */
      onPassage: boolean;
    }
  | { via: "chat"; id: string; body: string; author: "owner" | "assistant" };

/**
 * Moves the Librarian makes on the owner's instruction in a comment or in Chat. `instruction` is
 * the owner's words that ask for it, which must be in the comment or message as written: one that
 * does not ask can only be answered with an offer, and words from an outside assistant never move
 * anything (decision 227).
 */
export class InstructedActions {
  constructor(
    private readonly db: D1Database,
    readonly userId: string,
    private readonly runId: string | null,
    private readonly source: Instruction,
  ) {}

  private get where(): string {
    return this.source.via === "chat" ? "message" : "comment";
  }

  private get origin(): ActivityOrigin {
    return this.source.via === "chat"
      ? { via: "chat", messageId: this.source.id }
      : { via: "comment", commentId: this.source.id, pageId: this.source.pageId };
  }

  private check(kind: keyof typeof ASKS, instruction: string, also?: string): string | null {
    if (this.source.author !== "owner")
      return `an outside assistant's ${this.where} is a question only: offer the move to the owner instead`;
    const quoted = instruction.trim();
    const at = this.source.body.toLowerCase().indexOf(quoted.toLowerCase());
    if (quoted.length < 3 || at < 0)
      return `quote the owner's words that ask for this exactly as they wrote them in the ${this.where}`;
    // An archive ask is read to the end of its clause, so a quote cut short ("drop the paper" from
    // "drop the paper trail section") cannot name the item by itself.
    const words =
      kind === "archive"
        ? quoted + (this.source.body.slice(at + quoted.length).match(/^[^.,;:!?)]*/)?.[0] ?? "")
        : quoted;
    // "Don't drop it", "please do not delete the repo": a negation on the verb asks for the opposite.
    // Only right before the verb: "the repo is not maintained, archive it" still asks.
    const lead = `${this.source.body.slice(0, at)}${words}`;
    const verb = MOVE_VERB.exec(words);
    if (verb && NEGATED.test(lead.slice(0, at + verb.index)))
      return `the owner's words ask not to do this; leave the item where it is`;
    const pronoun =
      kind === "archive" &&
      PRONOUN_ARCHIVE.test(words) &&
      ITEM_SUBJECT.test(sentenceAt(this.source.body, at)) &&
      !(this.source.via === "comment" && this.source.onPassage);
    if (
      !ASKS[kind].test(words) &&
      !pronoun &&
      !(also && words.toLowerCase().includes(also.toLowerCase()))
    )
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
    targetType = "item",
  ) {
    return new Activities(this.db, this.userId).record(
      {
        role: "librarian",
        origin: this.origin,
        action,
        targetType,
        targetId: itemId,
        summary,
        reason: `Asked by the owner in ${this.source.via === "chat" ? "Chat" : "a comment"}: “${instruction.trim()}”`,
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
          JSON.stringify({ from: item.shelf, via: this.source.via }),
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
    // The record goes first: if the deletion fails part way, the log still shows the move and
    // its undo (Restore copes with an item that is not in Deleted), never the other way round.
    await this.db.batch(statements);
    await deleteItem(this.db, this.userId, itemId);
    return { ok: true, activityId: id, summary };
  }

  /**
   * Adds an item to one of the owner's Collections, or takes it out, because the owner said so.
   * The words must ask for it: they name a Collection, or this one by its name.
   */
  async changeCollection(
    itemId: string,
    collection: string,
    change: "add" | "take_out",
    instruction: string,
  ): Promise<ActionResult> {
    const collections = new Collections(this.db, this.userId);
    const wanted = collection.trim().toLowerCase();
    const target = (await collections.list()).find(
      (c) => c.id === collection.trim() || c.name.toLowerCase() === wanted,
    );
    if (!target) return { error: "no such Collection: the owner creates Collections" };
    const refused = this.check("collection", instruction, target.name);
    if (refused) return { error: refused };
    const item = await this.item(itemId);
    if (!item) return { error: "no such item" };
    const at = now();
    const label = itemLabel(item);
    if (change === "add") {
      if ((await collections.ofItem(itemId)).includes(target.id))
        return { error: `“${label}” is already in “${target.name}”` };
      const added = collections.addStatements(target.id, itemId, at);
      const summary = `Added “${label}” to the Collection “${target.name}”`;
      const { id, statements } = this.record(
        "add_to_collection",
        itemId,
        summary,
        instruction,
        [{ op: "remove", table: "collection_items", id: added.id }],
        at,
      );
      await this.db.batch([...added.statements, ...statements]);
      return { ok: true, activityId: id, summary };
    }
    const membership = await this.db
      .prepare(
        "SELECT id FROM collection_items WHERE user_id = ? AND collection_id = ? AND item_id = ? AND deleted_at IS NULL",
      )
      .bind(this.userId, target.id, itemId)
      .first<{ id: string }>();
    if (!membership) return { error: `“${label}” is not in “${target.name}”` };
    const summary = `Took “${label}” out of the Collection “${target.name}”`;
    const { id, statements } = this.record(
      "take_out_of_collection",
      itemId,
      summary,
      instruction,
      [{ op: "restore", table: "collection_items", id: membership.id }],
      at,
    );
    await this.db.batch([
      this.db
        .prepare(
          "UPDATE collection_items SET deleted_at = ?, updated_at = ? WHERE user_id = ? AND id = ?",
        )
        .bind(at, at, this.userId, membership.id),
      changeRow(this.db, this.userId, "collection_item", membership.id, {}, "delete"),
      ...statements,
    ]);
    return { ok: true, activityId: id, summary };
  }

  /**
   * Keeps a standing instruction from Chat in the Notes to the Librarian, so it outlives the
   * 7 days of scrollback and steers every later run (decision 228). Only the owner's own message
   * sets one.
   */
  async rememberInstruction(instruction: string, words: string): Promise<ActionResult> {
    if (this.source.via !== "chat")
      return { error: "standing instructions are kept from the owner's Chat messages" };
    if (this.source.author !== "owner")
      return { error: "an outside assistant cannot set the Librarian's instructions" };
    // Like every move made on the owner's words, it quotes them: text the Librarian read
    // elsewhere in the run (an article, a search result) never becomes a standing instruction.
    const quoted = words.trim();
    if (quoted.length < 3 || !this.source.body.toLowerCase().includes(quoted.toLowerCase()))
      return {
        error:
          "quote the owner's words that give this instruction exactly as they wrote them in the message",
      };
    // The quote must carry the instruction: most of the instruction's own words are in it.
    if (!sayTheSame(instruction, quoted))
      return {
        error:
          "the instruction must say what the owner's words say: quote the words that give it, and keep it to them",
      };
    const line = instruction.trim().replace(/\s+/g, " ");
    if (line.length < 3) return { error: "write the instruction out" };
    const members = new Members(this.db, this.userId);
    const membership = await members.get();
    if (membership.notes.toLowerCase().includes(line.toLowerCase()))
      return { error: "the Notes to the Librarian already say this" };
    const notes = `${membership.notes.trimEnd()}${membership.notes.trim() ? "\n" : ""}- ${line}`;
    if (notes.length > 20_000) return { error: "the Notes to the Librarian are full" };
    const at = now();
    const summary = `Kept a standing instruction in the Notes to the Librarian: “${line.slice(0, 200)}”`;
    const { id, statements } = this.record(
      "remember_instruction",
      this.userId,
      summary,
      this.source.body.slice(0, 400),
      [
        {
          op: "remove_line",
          table: "memberships",
          id: this.userId,
          column: "notes",
          line: `- ${line}`,
        },
      ],
      at,
      "membership",
    );
    await this.db.batch([
      ...members.writeStatements(membership.settings, notes, at),
      ...statements,
    ]);
    return { ok: true, activityId: id, summary };
  }
}

/** Words that carry meaning, for comparing an instruction with the owner's words. */
const LITTLE = new Set([
  "the",
  "and",
  "for",
  "you",
  "your",
  "from",
  "now",
  "with",
  "that",
  "this",
  "about",
  "anything",
  "always",
  "any",
  "are",
  "not",
  "all",
  "into",
  "out",
  "its",
  "it's",
  "me",
  "my",
  "on",
  "in",
  "of",
  "to",
  "a",
  "an",
  "or",
  "be",
  "is",
  "it",
]);
function meaningful(text: string): string[] {
  return (
    text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}.'-]*[\p{L}\p{N}]|[\p{L}\p{N}]/gu) ?? []
  ).filter((w) => [...w].length > 2 && !LITTLE.has(w));
}

/**
 * Whether an instruction keeps to the owner's words: at least half of its meaningful words (and
 * at least one) appear in the quote, by their first five letters so "suggest" and "suggestions"
 * match.
 */
export function sayTheSame(instruction: string, quote: string): boolean {
  const stem = (w: string) => [...w].slice(0, 5).join("");
  const said = new Set(meaningful(quote).map(stem));
  // Kept word for word (as in scripts written without spaces), it says what the owner said.
  const bare = (t: string) => t.toLowerCase().replace(/[\s\p{P}]+/gu, "");
  if (bare(instruction).length >= 3 && bare(quote).includes(bare(instruction))) return true;
  const asked = meaningful(instruction);
  if (!asked.length || !said.size) return false;
  const kept = asked.filter((w) => said.has(stem(w))).length;
  return kept >= 1 && kept * 2 >= asked.length;
}
