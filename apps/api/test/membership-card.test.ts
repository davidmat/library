import { env } from "cloudflare:test";
import { MembershipCard } from "@library/schema";
import { describe, expect, it } from "vitest";
import { Library } from "../src/library";
import { call, createUser } from "./helpers";

async function card(cookie: string) {
  const response = await call("/membership/card", { cookie });
  expect(response.status).toBe(200);
  return MembershipCard.parse(await response.json());
}

describe("membership card (decision 390)", () => {
  it("shows the member, their number and what the library holds", async () => {
    const { id, cookie } = await createUser("Ada Reader");
    const library = new Library(env.DB, id);
    const kept = await library.createItem("https://example.com/kept");
    const trashed = await library.createItem("https://example.com/trashed");
    const t = Date.now();
    for (const [hid, item, deleted] of [
      ["h-card-1", kept.id, null],
      ["h-card-2", kept.id, t],
      ["h-card-3", trashed.id, null],
    ] as const) {
      await env.DB.prepare(
        `INSERT INTO highlights (id, user_id, item_id, quote, prefix, suffix, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, 'q', '', '', ?, ?, ?)`,
      )
        .bind(hid, id, item, t, t, deleted)
        .run();
    }
    await env.DB.prepare("UPDATE items SET deleted_at = ? WHERE id = ?").bind(t, trashed.id).run();
    for (const [pid, revision, status] of [
      ["p-card-1", 1, "active"],
      ["p-card-2", 0, "active"],
      ["p-card-3", 2, "retired"],
    ] as const) {
      await env.DB.prepare(
        `INSERT INTO pages (id, user_id, kind, title, revision, status, created_at, updated_at)
         VALUES (?, ?, 'concept', ?, ?, ?, ?, ?)`,
      )
        .bind(pid, id, pid, revision, status, t, t)
        .run();
    }

    const first = await card(cookie);
    expect(first).toMatchObject({ name: "Ada Reader", items: 1, highlights: 1, pages: 1 });
    expect(first.memberSince).toBeLessThanOrEqual(Date.now());

    // A later account gets a later number.
    const later = await createUser("Later member");
    expect((await card(later.cookie)).memberNumber).toBeGreaterThan(first.memberNumber);
  });

  it("needs a session", async () => {
    expect((await call("/membership/card")).status).toBe(401);
  });
});
