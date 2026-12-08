/**
 * What an external assistant can do to one user's library over MCP (docs/product-spec.md,
 * "External assistants"; decision 44): read, save, tag, highlight, annotate and add to Collections.
 * Nothing here archives, dismisses or deletes, and there is no method that could.
 *
 * Every change is written to the activity log in the same transaction, with the role `assistant`,
 * its origin (the MCP client the owner authorised) and the steps that undo it (decision 172).
 */
import type { ActivityOrigin, Highlight, Item, Note } from "@library/schema";
import { highlightQuote, type QuoteSelection, startProcessing } from "./actions";
import { Activities, type ActivityDraft } from "./activity";
import { Collections } from "./collections";
import { Highlights } from "./highlights";
import { type ActionResult, itemLabel, LibrarianActions } from "./librarian";
import { Library } from "./library";
import { now } from "./util";

export type AssistantResult<T> = ({ ok: true; activityId: string | null } & T) | { error: string };

/** Keeps a quote short enough for a one-line activity summary. */
function clip(text: string, length = 80): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat;
}

export class AssistantActions {
  private readonly activities: Activities;
  private readonly library: Library;

  constructor(
    private readonly env: Env,
    readonly userId: string,
    readonly origin: ActivityOrigin,
  ) {
    this.activities = new Activities(env.DB, userId);
    this.library = new Library(env.DB, userId);
  }

  /** The reason recorded when the assistant gave none. */
  private reasonOf(reason: string | undefined): string {
    return reason?.trim() || `Asked in ${this.origin.clientName}`;
  }

  private log(draft: Omit<ActivityDraft, "role" | "origin">, at: number) {
    return this.activities.record({ ...draft, role: "assistant", origin: this.origin }, at);
  }

  /**
   * Saves a URL. A URL already in the library returns that item, unchanged and unlogged, so an
   * assistant that saves the same page twice adds no clutter.
   */
  async save(
    url: string,
    reason?: string,
  ): Promise<AssistantResult<{ item: Item; existing: boolean }>> {
    const found = await this.env.DB.prepare(
      "SELECT id FROM items WHERE user_id = ? AND url = ? AND deleted_at IS NULL",
    )
      .bind(this.userId, url)
      .first<{ id: string }>();
    if (found) {
      const item = await this.library.getItem(found.id);
      if (item) return { ok: true, activityId: null, item, existing: true };
    }
    let activityId = "";
    const item = await this.library.createItem(url, {
      origin: { from: "mcp", clientId: this.origin.clientId },
      extra: (created) => {
        const { id, statements } = this.log(
          {
            action: "save",
            targetType: "item",
            targetId: created.id,
            summary: `Saved “${url}”`,
            reason: this.reasonOf(reason),
            undo: [{ op: "remove", table: "items", id: created.id }],
          },
          created.createdAt,
        );
        activityId = id;
        return statements;
      },
    });
    const failed = await startProcessing(this.env, this.library, item.id);
    if (failed) return { error: failed };
    return { ok: true, activityId, item, existing: false };
  }

  /** Adds tags to an item, creating tags that do not exist yet. Tags are never taken off here. */
  async tag(itemId: string, tags: string[], reason?: string): Promise<ActionResult> {
    return new LibrarianActions(this.env.DB, this.userId, null, {
      role: "assistant",
      origin: this.origin,
    }).setGroups("tag", itemId, tags, [], this.reasonOf(reason));
  }

  /** Highlights a passage, found in the item's text by its quote, with an optional note. */
  async highlight(
    itemId: string,
    selection: QuoteSelection,
    reason?: string,
  ): Promise<AssistantResult<{ highlight: Highlight; note: Note | null }>> {
    const item = await this.library.getItem(itemId);
    if (!item) return { error: "no such item" };
    let activityId = "";
    const created = await highlightQuote(this.env, this.library, itemId, selection, (h, note) => {
      const { id, statements } = this.log(
        {
          action: "highlight",
          targetType: "highlight",
          targetId: h.id,
          summary: `Highlighted “${clip(h.quote)}” in “${itemLabel(item)}”`,
          reason: this.reasonOf(reason),
          undo: [
            { op: "remove", table: "highlights", id: h.id },
            ...(note ? [{ op: "remove" as const, table: "notes" as const, id: note.id }] : []),
          ],
        },
        h.createdAt,
      );
      activityId = id;
      return statements;
    });
    if ("error" in created) {
      if (created.error === "missing") return { error: "no such item" };
      if (created.error === "processing")
        return { error: "the item is still being processed; try again in a minute" };
      return { error: "the quote is not in the item's text; quote it exactly" };
    }
    return { ok: true, activityId, ...created };
  }

  /** Adds a note to an item or to a highlight (a highlight has at most one note). */
  async annotate(
    target: { type: "item" | "highlight"; id: string },
    body: string,
    reason?: string,
  ): Promise<AssistantResult<{ note: Note }>> {
    let activityId = "";
    const note = await new Highlights(this.env.DB, this.userId).addNote(
      target.type,
      target.id,
      body,
      async (id) => (await this.library.getItem(id)) !== null,
      (created) => {
        const { id, statements } = this.log(
          {
            action: "annotate",
            targetType: "note",
            targetId: created.id,
            summary: `Added a note to ${target.type === "item" ? "an item" : "a highlight"}: “${clip(body)}”`,
            reason: this.reasonOf(reason),
            undo: [{ op: "remove", table: "notes", id: created.id }],
          },
          created.createdAt,
        );
        activityId = id;
        return statements;
      },
    );
    if (note === "missing") return { error: `no such ${target.type}` };
    if (note === "exists")
      return { error: "this highlight already has a note; add a note to the item instead" };
    await this.env.INGEST.send({ stage: "index", userId: this.userId, noteId: note.id }).catch(
      () => {},
    );
    return { ok: true, activityId, note };
  }

  /**
   * Adds an item to a Collection, named by ID or by name. A name that is no Collection yet
   * creates it. Adding an item that is already there changes nothing.
   */
  async addToCollection(
    itemId: string,
    collection: string,
    reason?: string,
  ): Promise<AssistantResult<{ collectionId: string; created: boolean }>> {
    const item = await this.library.getItem(itemId);
    if (!item) return { error: "no such item" };
    const collections = new Collections(this.env.DB, this.userId);
    const wanted = collection.trim();
    if (!wanted) return { error: "name a Collection" };
    const all = await collections.list();
    const found =
      all.find((c) => c.id === wanted) ??
      all.find((c) => c.name.toLowerCase() === wanted.toLowerCase());
    if (found && (await collections.ofItem(itemId)).includes(found.id))
      return { ok: true, activityId: null, collectionId: found.id, created: false };
    const at = now();
    const create = found ? null : collections.createStatements(wanted.slice(0, 200), at);
    const target = found ?? create?.collection;
    if (!target) return { error: "no such Collection" };
    const added = collections.addStatements(target.id, itemId, at);
    const { id, statements } = this.log(
      {
        action: "add_to_collection",
        targetType: "item",
        targetId: itemId,
        summary: `Added “${itemLabel(item)}” to ${create ? "a new " : ""}Collection “${target.name}”`,
        reason: this.reasonOf(reason),
        undo: [
          { op: "remove", table: "collection_items", id: added.id },
          ...(create
            ? [{ op: "remove" as const, table: "collections" as const, id: target.id }]
            : []),
        ],
      },
      at,
    );
    await this.env.DB.batch([...(create?.statements ?? []), ...added.statements, ...statements]);
    return { ok: true, activityId: id, collectionId: target.id, created: create !== null };
  }
}
