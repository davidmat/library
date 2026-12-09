/**
 * Two quick taps on Accept save a suggestion once (issue #88): the accept claims the Acquisition
 * before it saves, and the second tap finds it taken or already accepted.
 */
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { Acquisitions } from "../src/bulletin";
import { LibrarianActions } from "../src/librarian";
import { call, createUser } from "./helpers";

async function acquisitionOf(userId: string, proposed: unknown, url: string): Promise<string> {
  const row = await env.DB.prepare("SELECT id FROM acquisitions WHERE user_id = ? AND url = ?")
    .bind(userId, url)
    .first<{ id: string }>();
  if (!row) throw new Error(JSON.stringify(proposed));
  return row.id;
}

describe("accepting an Acquisition", () => {
  it("saves it once when Accept is pressed twice at the same time", async () => {
    const { id: userId, cookie } = await createUser();
    const proposed = await new LibrarianActions(env.DB, userId).proposeAcquisition({
      url: "https://twice.example/once",
      title: "Pressed twice",
      reason: "Test.",
      origin: "web_search",
    });
    const id = await acquisitionOf(userId, proposed, "https://twice.example/once");
    const [a, b] = await Promise.all([
      call(`/acquisitions/${id}/accept`, { method: "POST", cookie }),
      call(`/acquisitions/${id}/accept`, { method: "POST", cookie }),
    ]);
    expect([a.status, b.status].sort()).toContain(201);
    const items = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM items WHERE user_id = ? AND url = ?",
    )
      .bind(userId, "https://twice.example/once")
      .first<{ n: number }>();
    expect(items?.n).toBe(1);
  });

  it("gives the claim back when nothing was recorded, and lets a stale claim go", async () => {
    const { id: userId } = await createUser();
    const proposed = await new LibrarianActions(env.DB, userId).proposeAcquisition({
      url: "https://twice.example/claim",
      title: "Claimed",
      reason: "Test.",
      origin: "web_search",
    });
    const claimed = await acquisitionOf(userId, proposed, "https://twice.example/claim");
    const acquisitions = new Acquisitions(env.DB, userId);
    const at = Date.now();
    expect(await acquisitions.claim(claimed, at)).toBe(true);
    expect(await acquisitions.claim(claimed, at + 1_000)).toBe(false);
    expect(await acquisitions.claim(claimed, at + 61_000)).toBe(true);
    await acquisitions.release(claimed);
    expect(await acquisitions.claim(claimed, at + 62_000)).toBe(true);
  });
});
