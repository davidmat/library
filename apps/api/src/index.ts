import { anchor, anchorIgnoringWhitespace, contentText, describe } from "@library/reader/text";
import {
  AddToCollection,
  type CollectionDetail,
  type CollectionList,
  CollectionUpdate,
  type ConceptPageList,
  CreateCollection,
  CreateHighlight,
  CreateNote,
  type Health,
  ItemCollections,
  type ItemHighlights,
  ItemUpdate,
  type LinkList,
  LinkUpdate,
  Me,
  ProgressUpdate,
  SaveRequest,
  type SaveResponse,
  SearchQuery,
  type TopicList,
  UpdateNote,
} from "@library/schema";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { modelsFor } from "./ai";
import { type AppEnv, auth, requireUser, sameOrigin } from "./auth";
import { changesSince } from "./changes";
import { Collections } from "./collections";
import { itemEnrichment } from "./enrichment";
import { Highlights } from "./highlights";
import { Knowledge } from "./knowledge";
import { Ledger } from "./ledger";
import { Library } from "./library";
import { handleBatch, incomingKey, type PipelineMessage } from "./pipeline";
import { search } from "./search";

const app = new Hono<AppEnv>();

app.use("*", (c, next) => cors({ origin: c.env.WEB_ORIGIN, credentials: true })(c, next));
app.use("*", sameOrigin);

app.get("/health", (c) => {
  const body: Health = {
    status: "ok",
    commit: c.env.COMMIT,
    environment: c.env.ENVIRONMENT as Health["environment"],
  };
  return c.json(body);
});

app.route("/auth", auth);

const api = new Hono<AppEnv>();
api.use("*", requireUser);

api.get("/me", async (c) => {
  const user = await c.env.DB.prepare("SELECT id, name FROM users WHERE id = ?")
    .bind(c.var.userId)
    .first<Me>();
  return c.json(Me.parse(user));
});

/**
 * Save. Only the work needed to answer is on the request path: the client's page (if any) goes to
 * R2, the item row to D1, and a message to the pipeline queue. Snapshot and extraction follow.
 */
api.post("/items", async (c) => {
  const body = SaveRequest.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid request", issues: body.error.issues }, 400);
  const library = new Library(c.env.DB, c.var.userId);
  const item = await library.createItem(body.data.url);
  try {
    if (body.data.html !== undefined)
      await c.env.SNAPSHOTS.put(incomingKey(library.userId, item.id), body.data.html, {
        httpMetadata: { contentType: "text/html; charset=utf-8" },
      });
    await c.env.INGEST.send({
      stage: "snapshot",
      userId: library.userId,
      itemId: item.id,
    } satisfies PipelineMessage);
  } catch (error) {
    // The item exists but will never be processed: say so on the item instead of leaving it queued.
    const reason = `could not start processing: ${(error as Error).message}`;
    await library.recordFailure(item.id, "snapshot", reason);
    await c.env.SNAPSHOTS.delete(incomingKey(library.userId, item.id)).catch(() => {});
    return c.json({ error: reason, id: item.id }, 503);
  }
  return c.json({ id: item.id, type: item.type, status: item.status } satisfies SaveResponse, 202);
});

api.get("/items", async (c) => {
  const limit = Number(c.req.query("limit") ?? "100");
  if (!Number.isInteger(limit) || limit < 1 || limit > 500)
    return c.json({ error: "invalid limit" }, 400);
  try {
    return c.json(
      await new Library(c.env.DB, c.var.userId).listItems(limit, c.req.query("before")),
    );
  } catch (error) {
    if (error instanceof RangeError) return c.json({ error: error.message }, 400);
    throw error;
  }
});

api.get("/items/:id", async (c) => {
  const item = await new Library(c.env.DB, c.var.userId).getItem(c.req.param("id"));
  return item ? c.json(item) : c.json({ error: "not found" }, 404);
});

api.get("/items/:id/content", async (c) => {
  const content = await new Library(c.env.DB, c.var.userId).getContent(c.req.param("id"));
  return content ? c.json(content) : c.json({ error: "not found" }, 404);
});

/** Saves the reading position (and progress) of an item. */
api.put("/items/:id/progress", async (c) => {
  const body = ProgressUpdate.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid request", issues: body.error.issues }, 400);
  const item = await new Library(c.env.DB, c.var.userId).saveProgress(c.req.param("id"), body.data);
  return item ? c.json(item) : c.json({ error: "not found" }, 404);
});

/** Records that the owner opened an item in the reader (a behaviour event). */
api.post("/items/:id/opened", async (c) => {
  const found = await new Library(c.env.DB, c.var.userId).recordOpened(c.req.param("id"));
  return found ? c.body(null, 204) : c.json({ error: "not found" }, 404);
});

/** All of an item's highlights and notes, together. */
api.get("/items/:id/highlights", async (c) => {
  const id = c.req.param("id");
  if (!(await new Library(c.env.DB, c.var.userId).getItem(id)))
    return c.json({ error: "not found" }, 404);
  const highlights = new Highlights(c.env.DB, c.var.userId);
  const body: ItemHighlights = {
    highlights: await highlights.list(id),
    notes: await highlights.notes(id),
  };
  return c.json(body);
});

/**
 * Creates a highlight. The quote must be in the item's canonical content: at the given position,
 * or found by quote and context when there is none (a client without the text model).
 */
api.post("/items/:id/highlights", async (c) => {
  const body = CreateHighlight.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid request", issues: body.error.issues }, 400);
  const itemId = c.req.param("id");
  const library = new Library(c.env.DB, c.var.userId);
  const content = await library.getContent(itemId);
  if (!content) {
    const item = await library.getItem(itemId);
    if (!item) return c.json({ error: "not found" }, 404);
    return c.json({ error: "the item is still being processed", status: item.status }, 409);
  }
  const text = contentText(content.blocks);
  const { quote, prefix, suffix, position, note } = body.data;
  const selector = { quote, prefix, suffix, position: position ?? null };
  // A selection on the live page differs from the content in whitespace only, so a quote that
  // is not found as written is looked for again ignoring whitespace (decision 121).
  const found =
    position && text.slice(position.start, position.end) === quote
      ? position
      : (anchor(text, selector) ?? anchorIgnoringWhitespace(text, selector));
  if (!found) return c.json({ error: "quote not found in the item's content" }, 422);
  const created = await new Highlights(c.env.DB, c.var.userId).create(
    itemId,
    { ...describe(text, found), position: found },
    note,
  );
  // Linking runs in the pipeline; the highlight is saved whether or not the queue takes it now.
  await c.env.INGEST.send({
    stage: "connect",
    userId: c.var.userId,
    itemId,
    highlightId: created.highlight.id,
  } satisfies PipelineMessage).catch(() => {});
  return c.json(created, 201);
});

api.delete("/highlights/:id", async (c) => {
  const removed = await new Highlights(c.env.DB, c.var.userId).remove(c.req.param("id"));
  return removed ? c.body(null, 204) : c.json({ error: "not found" }, 404);
});

api.post("/notes", async (c) => {
  const body = CreateNote.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid request", issues: body.error.issues }, 400);
  const library = new Library(c.env.DB, c.var.userId);
  const note = await new Highlights(c.env.DB, c.var.userId).addNote(
    body.data.targetType,
    body.data.targetId,
    body.data.body,
    async (id) => (await library.getItem(id)) !== null,
  );
  if (note === "missing") return c.json({ error: "not found" }, 404);
  if (note === "exists") return c.json({ error: "this highlight already has a note" }, 409);
  await indexNoteLater(c.env, c.var.userId, note.id);
  return c.json(note, 201);
});

api.patch("/notes/:id", async (c) => {
  const body = UpdateNote.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid request", issues: body.error.issues }, 400);
  const note = await new Highlights(c.env.DB, c.var.userId).editNote(
    c.req.param("id"),
    body.data.body,
  );
  if (note) await indexNoteLater(c.env, c.var.userId, note.id);
  return note ? c.json(note) : c.json({ error: "not found" }, 404);
});

api.delete("/notes/:id", async (c) => {
  const removed = await new Highlights(c.env.DB, c.var.userId).removeNote(c.req.param("id"));
  if (removed) await indexNoteLater(c.env, c.var.userId, c.req.param("id"));
  return removed ? c.body(null, 204) : c.json({ error: "not found" }, 404);
});

/** Collections, most recently used first (the save confirmation offers them as chips). */
api.get("/collections", async (c) => {
  const body: CollectionList = {
    collections: await new Collections(c.env.DB, c.var.userId).list(),
  };
  return c.json(body);
});

/** Creates a Collection; a name that exists already (in any letter case) returns that one. */
api.post("/collections", async (c) => {
  const body = CreateCollection.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid request", issues: body.error.issues }, 400);
  const { collection, created } = await new Collections(c.env.DB, c.var.userId).create(
    body.data.name,
  );
  return c.json(collection, created ? 201 : 200);
});

api.get("/items/:id/collections", async (c) => {
  const id = c.req.param("id");
  if (!(await new Library(c.env.DB, c.var.userId).getItem(id)))
    return c.json({ error: "not found" }, 404);
  const collectionIds = await new Collections(c.env.DB, c.var.userId).ofItem(id);
  return c.json({ collectionIds } satisfies ItemCollections);
});

/** Puts an item in exactly the given Collections. */
api.put("/items/:id/collections", async (c) => {
  const body = ItemCollections.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid request", issues: body.error.issues }, 400);
  const id = c.req.param("id");
  if (!(await new Library(c.env.DB, c.var.userId).getItem(id)))
    return c.json({ error: "not found" }, 404);
  const collectionIds = await new Collections(c.env.DB, c.var.userId).setForItem(
    id,
    body.data.collectionIds,
  );
  if (!collectionIds) return c.json({ error: "collection not found" }, 404);
  return c.json({ collectionIds } satisfies ItemCollections);
});

api.get("/collections/:id", async (c) => {
  const collections = new Collections(c.env.DB, c.var.userId);
  const collection = await collections.get(c.req.param("id"));
  if (!collection) return c.json({ error: "not found" }, 404);
  return c.json({
    collection,
    items: await collections.items(collection.id),
  } satisfies CollectionDetail);
});

/** Renames a Collection or sets its "not for publication" flag. */
api.patch("/collections/:id", async (c) => {
  const body = CollectionUpdate.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid request", issues: body.error.issues }, 400);
  const result = await new Collections(c.env.DB, c.var.userId).update(c.req.param("id"), body.data);
  if (result === "missing") return c.json({ error: "not found" }, 404);
  if (result === "taken") return c.json({ error: "another Collection has that name" }, 409);
  return c.json(result);
});

/** Removes a Collection. Its items stay in the library. */
api.delete("/collections/:id", async (c) => {
  const removed = await new Collections(c.env.DB, c.var.userId).remove(c.req.param("id"));
  return removed ? c.body(null, 204) : c.json({ error: "not found" }, 404);
});

api.post("/collections/:id/items", async (c) => {
  const body = AddToCollection.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid request", issues: body.error.issues }, 400);
  const collections = new Collections(c.env.DB, c.var.userId);
  if (
    !(await collections.get(c.req.param("id"))) ||
    !(await new Library(c.env.DB, c.var.userId).getItem(body.data.itemId))
  )
    return c.json({ error: "not found" }, 404);
  await collections.addItem(c.req.param("id"), body.data.itemId);
  return c.body(null, 204);
});

api.delete("/collections/:id/items/:itemId", async (c) => {
  const removed = await new Collections(c.env.DB, c.var.userId).removeItem(
    c.req.param("id"),
    c.req.param("itemId"),
  );
  return removed ? c.body(null, 204) : c.json({ error: "not found" }, 404);
});

/** Sets item properties the owner controls: queued, "not for publication", "do not process". */
api.patch("/items/:id", async (c) => {
  const body = ItemUpdate.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid request", issues: body.error.issues }, 400);
  const item = await new Library(c.env.DB, c.var.userId).update(c.req.param("id"), body.data);
  return item ? c.json(item) : c.json({ error: "not found" }, 404);
});

/** Summary, key points, "why this matters to you", tags and Topics of an item. */
api.get("/items/:id/enrichment", async (c) => {
  const id = c.req.param("id");
  if (!(await new Library(c.env.DB, c.var.userId).getItem(id)))
    return c.json({ error: "not found" }, 404);
  return c.json(await itemEnrichment(c.env.DB, c.var.userId, id));
});

/** Runs enrichment again (for an item enriched before a model or prompt changed, or one that failed). */
api.post("/items/:id/enrich", async (c) => {
  const library = new Library(c.env.DB, c.var.userId);
  const item = await library.getItem(c.req.param("id"));
  if (!item) return c.json({ error: "not found" }, 404);
  if (item.doNotProcess) return c.json({ error: "the item is marked do not process" }, 409);
  if (item.status !== "ready") return c.json({ error: "the item is still being processed" }, 409);
  const at = Date.now();
  await c.env.DB.batch([
    ...library.itemUpdate(item.id, { enrichment: "pending" }, at),
    library.jobRow(item.id, "enrich", "queued", at),
  ]);
  await c.env.INGEST.send({
    stage: "enrich",
    userId: c.var.userId,
    itemId: item.id,
  } satisfies PipelineMessage);
  return c.body(null, 202);
});

api.get("/items/:id/links", async (c) => {
  const id = c.req.param("id");
  if (!(await new Library(c.env.DB, c.var.userId).getItem(id)))
    return c.json({ error: "not found" }, 404);
  const links = await new Knowledge(c.env.DB, c.var.userId).itemLinks(id);
  return c.json({ links } satisfies LinkList);
});

api.get("/highlights/:id/links", async (c) => {
  const id = c.req.param("id");
  if (!(await new Highlights(c.env.DB, c.var.userId).get(id)))
    return c.json({ error: "not found" }, 404);
  const links = await new Knowledge(c.env.DB, c.var.userId).links([{ type: "highlight", id }]);
  return c.json({ links } satisfies LinkList);
});

/** Dismisses a link (or restores it). */
api.patch("/links/:id", async (c) => {
  const body = LinkUpdate.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid request", issues: body.error.issues }, 400);
  const found = await new Knowledge(c.env.DB, c.var.userId).setDismissed(
    c.req.param("id"),
    body.data.dismissed,
  );
  return found ? c.body(null, 204) : c.json({ error: "not found" }, 404);
});

/** The relationship catalogue. */
api.get("/relation-types", async (c) =>
  c.json({ relationTypes: await new Knowledge(c.env.DB, c.var.userId).relationTypes() }),
);

api.get("/topics", async (c) =>
  c.json({ topics: await new Knowledge(c.env.DB, c.var.userId).topics() } satisfies TopicList),
);

api.get("/topics/:id", async (c) => {
  const found = await new Knowledge(c.env.DB, c.var.userId).topicItems(c.req.param("id"));
  return found ? c.json(found) : c.json({ error: "not found" }, 404);
});

api.get("/concepts", async (c) =>
  c.json({
    conceptPages: await new Knowledge(c.env.DB, c.var.userId).conceptPages(),
  } satisfies ConceptPageList),
);

api.get("/concepts/:id", async (c) => {
  const page = await new Knowledge(c.env.DB, c.var.userId).conceptPage(c.req.param("id"));
  return page ? c.json(page) : c.json({ error: "not found" }, 404);
});

/** One search box: keyword and meaning-based matches, filtered by type, Topic and Collection. */
api.get("/search", async (c) => {
  const query = SearchQuery.safeParse(c.req.query());
  if (!query.success) return c.json({ error: "invalid query", issues: query.error.issues }, 400);
  const { q, type, topic, collection, kind, limit } = query.data;
  return c.json(
    await search(
      c.env.DB,
      c.env.VECTORS,
      modelsFor(c.env, c.var.userId),
      c.var.userId,
      q,
      { type, topic, collection, kind },
      limit,
    ),
  );
});

/** This month's model spend against the budget. */
api.get("/usage", async (c) => c.json(await new Ledger(c.env.DB, c.var.userId).summary()));

/** Sync pull: every change after `cursor`, oldest first. */
api.get("/changes", async (c) => {
  const cursor = Number(c.req.query("cursor") ?? "0");
  const limit = Math.min(Number(c.req.query("limit") ?? "500"), 1000);
  if (!Number.isInteger(cursor) || cursor < 0 || !Number.isInteger(limit) || limit < 1)
    return c.json({ error: "invalid cursor or limit" }, 400);
  return c.json(await changesSince(c.env.DB, c.var.userId, cursor, limit));
});

app.route("/", api);

/** Asks the pipeline to (re)embed a note for meaning-based search, or drop it when removed. */
async function indexNoteLater(env: Env, userId: string, noteId: string): Promise<void> {
  await env.INGEST.send({ stage: "index", userId, noteId } satisfies PipelineMessage).catch(
    () => {},
  );
}

export default {
  fetch: app.fetch,
  queue: (batch, env) => handleBatch(batch as MessageBatch<PipelineMessage>, env),
} satisfies ExportedHandler<Env>;

export { app };
