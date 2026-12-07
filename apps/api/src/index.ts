import type { Health } from "@library/schema";
import { Hono } from "hono";
import { cors } from "hono/cors";

const app = new Hono<{ Bindings: Env }>();

app.use("*", (c, next) => cors({ origin: c.env.WEB_ORIGIN })(c, next));

app.get("/health", (c) => {
  const body: Health = {
    status: "ok",
    commit: c.env.COMMIT,
    environment: c.env.ENVIRONMENT as Health["environment"],
  };
  return c.json(body);
});

export default {
  fetch: app.fetch,
  // Pipeline stages arrive from milestone 2. Until then messages are acknowledged and dropped.
  async queue(batch: MessageBatch): Promise<void> {
    batch.ackAll();
  },
} satisfies ExportedHandler<Env>;

export { app };
