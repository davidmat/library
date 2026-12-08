import { env } from "cloudflare:test";
import { ChangePage, Item, ItemEnrichment, TopicList } from "@library/schema";
import { beforeEach, describe, expect, it } from "vitest";
import { workloadConfig } from "../src/ai";
import { call, createUser, drainQueue, resetModels, vectors } from "./helpers";
import { article, clearQueue, saveAndProcess } from "./intelligence";
import type { FakeGateway } from "./models";

const PAGE = article("Keeping what you read", [
  "Saving a page should take one click and ask nothing, because any question at save time means fewer saves.",
  "A snapshot of the page as the reader saw it protects against link rot and lets extraction run again later.",
  "Snapshots in a personal library are kept beside every derived form, so nothing is lost when tools improve.",
]);

let gateway: FakeGateway;
beforeEach(() => {
  gateway = resetModels();
  clearQueue();
});

describe("enrichment of a saved item", () => {
  it("adds summary, key points, why it matters, tags, Topics, an embedding, a queue default and a triage score", async () => {
    const { id: userId, cookie } = await createUser();
    const id = await saveAndProcess(cookie, "https://example.com/keeping", PAGE);

    const enrichment = ItemEnrichment.parse(
      await (await call(`/items/${id}/enrichment`, { cookie })).json(),
    );
    expect(enrichment.summary).toBe("An article about saving things to a library.");
    expect(enrichment.keyPoints).toHaveLength(2);
    expect(enrichment.whyItMatters).toMatch(/You save/);
    // Tags are normalised keywords; Topics are created when none exist yet.
    expect(enrichment.tags.map((t) => t.name)).toEqual(["saving", "snapshots", "web-archiving"]);
    expect(enrichment.topics.map((t) => t.name)).toEqual(["Personal Knowledge Management"]);

    const item = Item.parse(await (await call(`/items/${id}`, { cookie })).json());
    expect(item).toMatchObject({ enrichment: "done", queued: true, triageScore: 0.75 });

    // The item's vector is in the user's namespace.
    expect(vectors.vectors.has(`${userId}|item:${id}`)).toBe(true);

    // The summary call went to the summarise alias; decisions to decide; the vector to embed.
    expect(gateway.callsFor("summarise").map((c) => c.model)).toEqual([
      workloadConfig(env).summarise?.model,
    ]);
    expect(gateway.callsFor("decide")).toHaveLength(1);
    expect(gateway.callsFor("embed")).toHaveLength(1);

    // Every call is in the usage ledger, with a cost.
    const { results } = await env.DB.prepare(
      "SELECT workload, priority, cost_micro_eur FROM usage WHERE user_id = ? ORDER BY created_at, workload",
    )
      .bind(userId)
      .all<{ workload: string; priority: string; cost_micro_eur: number }>();
    expect(results.map((r) => `${r.workload}:${r.priority}`).sort()).toEqual([
      "decide:essential",
      "embed:essential",
      "summarise:standard",
    ]);
    expect(results.every((r) => r.cost_micro_eur > 0)).toBe(true);

    // Renditions, tags and Topics reach clients through the change log.
    const page = ChangePage.parse(
      await (await call("/changes?cursor=0&limit=1000", { cookie })).json(),
    );
    const entities = new Set(page.changes.map((c) => c.entity));
    for (const entity of ["rendition", "tag", "item_tag", "topic", "item_topic"])
      expect(entities.has(entity as never), entity).toBe(true);
  });

  it("reuses an existing Topic the decision model says fits, instead of creating one", async () => {
    const { cookie } = await createUser();
    await saveAndProcess(cookie, "https://example.com/one", PAGE);
    gateway.renditions = { ...gateway.renditions, topics: ["Digital Preservation"] };
    const second = await saveAndProcess(cookie, "https://example.com/two", PAGE);
    const enrichment = ItemEnrichment.parse(
      await (await call(`/items/${second}/enrichment`, { cookie })).json(),
    );
    expect(enrichment.topics.map((t) => t.name)).toEqual(["Personal Knowledge Management"]);
    const topics = TopicList.parse(await (await call("/topics", { cookie })).json());
    expect(topics.topics).toEqual([
      expect.objectContaining({ name: "Personal Knowledge Management", items: 2 }),
    ]);
  });

  it("sets the queue default from content, and leaves an owner's choice alone", async () => {
    const { cookie } = await createUser();
    gateway.answers.queue = { noul: 0.1 }; // a reference page: keep, do not queue
    const id = await saveAndProcess(cookie, "https://example.com/reference", PAGE);
    expect(Item.parse(await (await call(`/items/${id}`, { cookie })).json()).queued).toBe(false);

    await call(`/items/${id}`, { method: "PATCH", cookie, body: JSON.stringify({ queued: true }) });
    await call(`/items/${id}/enrich`, { method: "POST", cookie });
    await drainQueue();
    expect(Item.parse(await (await call(`/items/${id}`, { cookie })).json()).queued).toBe(true);
  });

  it("asks the decision model for the type of an unrecognised page", async () => {
    const { cookie } = await createUser();
    gateway.answers.type = { choice: "tool", confidence: 0.97, probabilities: { tool: 0.97 } };
    gateway.answers.queue = { noul: 0.05 };
    const id = await saveAndProcess(cookie, "https://example.com/app", PAGE);
    const item = Item.parse(await (await call(`/items/${id}`, { cookie })).json());
    expect(item).toMatchObject({ type: "tool", queued: false });
  });

  it("sends nothing to a model for an item marked do not process", async () => {
    const { cookie } = await createUser();
    const response = await call("/items", {
      method: "POST",
      cookie,
      body: JSON.stringify({ url: "https://example.com/private", html: PAGE }),
    });
    const { id } = (await response.json()) as { id: string };
    await call(`/items/${id}`, {
      method: "PATCH",
      cookie,
      body: JSON.stringify({ doNotProcess: true }),
    });
    await drainQueue();
    const item = Item.parse(await (await call(`/items/${id}`, { cookie })).json());
    expect(item).toMatchObject({ status: "ready", enrichment: "skipped", doNotProcess: true });
    expect(gateway.calls).toHaveLength(0);
  });
});
