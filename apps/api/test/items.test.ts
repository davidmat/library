import { env } from "cloudflare:test";
import { ItemContent, SaveResponse } from "@library/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { snapshotKey } from "../src/pipeline";
import { sha256Hex } from "../src/util";
import { ARTICLE, call, createUser, drainQueue, queued } from "./helpers";

const save = (cookie: string, body: unknown) =>
  call("/items", { method: "POST", cookie, body: JSON.stringify(body) });

beforeEach(() => {
  queued.length = 0;
});

describe("saving", () => {
  it("returns an item identifier in under 300 ms, before any pipeline work", async () => {
    const { cookie } = await createUser();
    const started = performance.now();
    const response = await save(cookie, { url: "https://example.com/post", html: ARTICLE });
    const elapsed = performance.now() - started;
    expect(response.status).toBe(202);
    const body = SaveResponse.parse(await response.json());
    expect(body.status).toBe("queued");
    expect(elapsed).toBeLessThan(300);
    // Nothing was snapshotted or extracted yet: that happens when the queued message is consumed.
    expect(queued).toEqual([{ stage: "snapshot", userId: expect.any(String), itemId: body.id }]);
    const item = await (await call(`/items/${body.id}`, { cookie })).json();
    expect(item).toMatchObject({
      id: body.id,
      status: "queued",
      url: "https://example.com/post",
      site: "example.com",
    });
    expect((await call(`/items/${body.id}/content`, { cookie })).status).toBe(404);
  });

  it("uses client-supplied content and never fetches the page", async () => {
    const { id: userId, cookie } = await createUser();
    const fetchPage = vi.fn();
    const globalFetch = vi.spyOn(globalThis, "fetch");
    const { id } = SaveResponse.parse(
      await (await save(cookie, { url: "https://example.com/post", html: ARTICLE })).json(),
    );

    const outcomes = await drainQueue({ fetchPage });
    expect(outcomes.map((o) => [o.body.stage, o.result])).toEqual([
      ["snapshot", "ack"],
      ["extract", "ack"],
    ]);
    expect(fetchPage).not.toHaveBeenCalled();
    expect(globalFetch).not.toHaveBeenCalled();
    globalFetch.mockRestore();

    // The snapshot in R2 is exactly what the client sent, stored under its hash.
    const hash = await sha256Hex(ARTICLE);
    const object = await env.SNAPSHOTS.get(snapshotKey(userId, id, hash));
    expect(await object?.text()).toBe(ARTICLE);
    const snapshot = await env.DB.prepare(
      "SELECT capture_method, content_hash, size FROM snapshots WHERE item_id = ?",
    )
      .bind(id)
      .first();
    expect(snapshot).toEqual({
      capture_method: "client",
      content_hash: hash,
      size: new TextEncoder().encode(ARTICLE).length,
    });
    // The temporary upload is gone once the snapshot is stored.
    expect((await env.SNAPSHOTS.list({ prefix: `incoming/${userId}/` })).objects).toEqual([]);

    // Canonical content: structured blocks, with the extractor's name and version.
    const content = ItemContent.parse(
      await (await call(`/items/${id}/content`, { cookie })).json(),
    );
    expect(content.extractor).toEqual({
      name: "defuddle",
      version: expect.stringMatching(/^\d+\.\d+\.\d+$/),
    });
    expect(content.blocks[0]).toEqual({
      type: "heading",
      level: 1,
      content: [{ text: "On saving things" }],
    });
    expect(content.blocks).toContainEqual({
      type: "code",
      language: "ts",
      text: "const saved = await library.save(url);\nconsole.log(saved.id);",
    });
    const item = await (await call(`/items/${id}`, { cookie })).json();
    expect(item).toMatchObject({ status: "ready", title: "On saving things", language: "en" });
  });

  it("fetches the page on the server when the client sent only a URL", async () => {
    const { id: userId, cookie } = await createUser();
    const fetchPage = vi.fn(async () => ARTICLE);
    const { id } = SaveResponse.parse(
      await (await save(cookie, { url: "https://example.com/only-url" })).json(),
    );
    await drainQueue({ fetchPage });
    expect(fetchPage).toHaveBeenCalledExactlyOnceWith("https://example.com/only-url");
    const snapshot = await env.DB.prepare(
      "SELECT capture_method, r2_key FROM snapshots WHERE item_id = ?",
    )
      .bind(id)
      .first<{ capture_method: string; r2_key: string }>();
    expect(snapshot?.capture_method).toBe("server");
    expect(snapshot?.r2_key.startsWith(`snapshots/${userId}/${id}/`)).toBe(true);
    expect(await (await call(`/items/${id}`, { cookie })).json()).toMatchObject({
      status: "ready",
    });
  });

  it("is idempotent when a stage message is delivered twice", async () => {
    const { cookie } = await createUser();
    const { id } = SaveResponse.parse(
      await (await save(cookie, { url: "https://example.com/twice", html: ARTICLE })).json(),
    );
    queued.push({ ...(queued[0] as (typeof queued)[number]) });
    await drainQueue();
    const { n } = (await env.DB.prepare("SELECT COUNT(*) AS n FROM snapshots WHERE item_id = ?")
      .bind(id)
      .first<{ n: number }>()) ?? { n: 0 };
    expect(n).toBe(1);
    expect(await (await call(`/items/${id}`, { cookie })).json()).toMatchObject({
      status: "ready",
    });
  });

  it("retries a failing stage, then marks the item failed on the last attempt", async () => {
    const { cookie } = await createUser();
    const failing = { fetchPage: async () => Promise.reject(new Error("site unreachable")) };
    const { id } = SaveResponse.parse(
      await (await save(cookie, { url: "https://example.com/down" })).json(),
    );
    const message = queued[0];
    expect((await drainQueue(failing, 1))[0]?.result).toBe("retry");
    expect(await (await call(`/items/${id}`, { cookie })).json()).toMatchObject({
      status: "queued",
    });
    queued.push(message as (typeof queued)[number]);
    expect((await drainQueue(failing, 6))[0]?.result).toBe("ack");
    expect(await (await call(`/items/${id}`, { cookie })).json()).toMatchObject({
      status: "failed",
      error: "site unreachable",
    });
  });

  it("rejects what is not a web address", async () => {
    const { cookie } = await createUser();
    expect((await save(cookie, { url: "javascript:alert(1)" })).status).toBe(400);
    expect((await save(cookie, { url: "not a url" })).status).toBe(400);
    expect((await save(cookie, {})).status).toBe(400);
  });

  it("lists saved items with their processing state, newest first", async () => {
    const { cookie } = await createUser();
    await save(cookie, { url: "https://example.com/one", html: ARTICLE });
    await drainQueue();
    await save(cookie, { url: "https://example.com/two" });
    const { items } = (await (await call("/items", { cookie })).json()) as {
      items: { url: string; status: string }[];
    };
    expect(items.map((i) => [i.url, i.status])).toEqual([
      ["https://example.com/two", "queued"],
      ["https://example.com/one", "ready"],
    ]);
  });

  it("records a 'saved' behaviour event", async () => {
    const { id: userId, cookie } = await createUser();
    const { id } = SaveResponse.parse(
      await (await save(cookie, { url: "https://example.com/event" })).json(),
    );
    const event = await env.DB.prepare(
      "SELECT kind, target_type, target_id FROM events WHERE user_id = ?",
    )
      .bind(userId)
      .first();
    expect(event).toEqual({ kind: "saved", target_type: "item", target_id: id });
  });
});
