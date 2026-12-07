import { type Health, Me, SaveRequest, type SaveResponse } from "@library/schema";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { type AppEnv, auth, requireUser, sameOrigin } from "./auth";
import { changesSince } from "./changes";
import { Library } from "./library";
import { handleBatch, incomingKey, type PipelineMessage } from "./pipeline";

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
  return c.json({ id: item.id, status: item.status } satisfies SaveResponse, 202);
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

/** Sync pull: every change after `cursor`, oldest first. */
api.get("/changes", async (c) => {
  const cursor = Number(c.req.query("cursor") ?? "0");
  const limit = Math.min(Number(c.req.query("limit") ?? "500"), 1000);
  if (!Number.isInteger(cursor) || cursor < 0 || !Number.isInteger(limit) || limit < 1)
    return c.json({ error: "invalid cursor or limit" }, 400);
  return c.json(await changesSince(c.env.DB, c.var.userId, cursor, limit));
});

app.route("/", api);

export default {
  fetch: app.fetch,
  queue: (batch, env) => handleBatch(batch as MessageBatch<PipelineMessage>, env),
} satisfies ExportedHandler<Env>;

export { app };
