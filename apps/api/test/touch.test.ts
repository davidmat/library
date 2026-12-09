/** A touch writes a change row only when it moves `touched_at` (issue #88). */
import { env } from "cloudflare:test";
import { expect, it } from "vitest";
import { touchStatements } from "../src/touch";
import { newId } from "../src/util";
import { createUser } from "./helpers";

it("records a change for a newer touch and none for an older one", async () => {
  const { id: userId } = await createUser();
  const itemId = newId();
  const at = Date.now();
  await env.DB.prepare(
    `INSERT INTO items (id, user_id, type, url, title, status, shelf, shelf_changed_at, touched_at, created_at, updated_at)
     VALUES (?, ?, 'article', ?, 'Touched', 'ready', 'reading', ?, ?, ?, ?)`,
  )
    .bind(itemId, userId, `https://example.com/${itemId}`, at, at, at, at)
    .run();
  const changes = async () =>
    (
      await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM changes WHERE user_id = ? AND entity = 'item' AND entity_id = ?",
      )
        .bind(userId, itemId)
        .first<{ n: number }>()
    )?.n;
  await env.DB.batch(touchStatements(env.DB, userId, itemId, at - 1_000));
  expect(await changes()).toBe(0);
  await env.DB.batch(touchStatements(env.DB, userId, itemId, at + 1_000));
  expect(await changes()).toBe(1);
});
