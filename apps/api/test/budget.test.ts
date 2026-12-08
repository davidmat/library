import { env } from "cloudflare:test";
import { BudgetRefused } from "@library/ai";
import { ItemEnrichment, LinkList, SearchResponse, UsageSummary } from "@library/schema";
import { beforeEach, describe, expect, it } from "vitest";
import { modelsFor } from "../src/ai";
import { Ledger } from "../src/ledger";
import { call, createUser, resetModels } from "./helpers";
import { article, clearQueue, highlightPassage, saveAndProcess } from "./intelligence";
import type { FakeGateway } from "./models";

let gateway: FakeGateway;
beforeEach(() => {
  gateway = resetModels();
  clearQueue();
});

/** Sets the user's monthly budget to 10 euros and records `share` of it as spent this month. */
async function spend(userId: string, share: number) {
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET monthly_budget_micro_eur = 10000000 WHERE id = ?").bind(
      userId,
    ),
    env.DB.prepare(
      "INSERT INTO usage (id, user_id, workload, priority, input_units, output_units, cost_micro_eur, created_at) VALUES (?, ?, 'relate', 'optional', 0, 0, ?, ?)",
    ).bind(crypto.randomUUID(), userId, Math.round(10_000_000 * share), Date.now()),
  ]);
}

const PAGE_A = article("Link rot", [
  "Archiving a snapshot of every saved page matters, because half of all cited links stop working.",
]);
const PAGE_B = article("Archives", [
  "Archiving a snapshot of every saved page is the defence against link rot in a library.",
]);

describe("the monthly budget", () => {
  it("meters every call per user, and only that user's calls count", async () => {
    const alice = await createUser("Alice");
    const bob = await createUser("Bob");
    await saveAndProcess(alice.cookie, "https://example.com/a", PAGE_A);
    const summary = UsageSummary.parse(
      await (await call("/usage", { cookie: alice.cookie })).json(),
    );
    expect(summary.budgetEur).toBe(50);
    expect(summary.spentEur).toBeGreaterThan(0);
    expect(summary.level).toBe("normal");
    expect(summary.workloads.map((w) => w.workload)).toEqual(
      expect.arrayContaining(["decide", "embed", "summarise"]),
    );
    expect(await new Ledger(env.DB, bob.id).spentThisMonth()).toBe(0);
  });

  it("at 80% refuses optional calls: no escalation, no links, no concept pages", async () => {
    const { id, cookie } = await createUser();
    const first = await saveAndProcess(cookie, "https://example.com/a", PAGE_A);
    const second = await saveAndProcess(cookie, "https://example.com/b", PAGE_B);
    await spend(id, 0.8);
    expect(UsageSummary.parse(await (await call("/usage", { cookie })).json()).level).toBe(
      "reduced",
    );

    const models = await modelsFor(env, id, gateway.runner);
    await expect(
      models.chat("relate", [{ role: "user", content: "hi" }], "optional"),
    ).rejects.toThrow(BudgetRefused);
    await expect(
      models.chat("summarise", [{ role: "user", content: "hi" }], "standard"),
    ).resolves.toBeTypeOf("string");

    const before = gateway.calls.length;
    await highlightPassage(cookie, first, "Archiving a snapshot of every saved page matters");
    const { highlight } = await highlightPassage(
      cookie,
      second,
      "Archiving a snapshot of every saved page is the defence",
    );
    const links = LinkList.parse(
      await (await call(`/highlights/${highlight.id}/links`, { cookie })).json(),
    );
    expect(links.links).toEqual([]);
    // Highlights were still embedded for search (standard), and nothing optional was called.
    const after = gateway.calls.slice(before);
    expect(after.map((c) => c.workload)).toEqual(["embed", "embed"]);

    // Enrichment of a new save still runs in full, with an uncertain answer kept rather than escalated.
    gateway.answers.queue = { noul: 0.55 };
    const third = await saveAndProcess(cookie, "https://example.com/c", PAGE_A);
    const enrichment = ItemEnrichment.parse(
      await (await call(`/items/${third}/enrichment`, { cookie })).json(),
    );
    expect(enrichment.summary).not.toBeNull();
    expect(
      gateway.calls.filter(
        (c) => c.workload === "summarise" && JSON.stringify(c.body).includes("bounded questions"),
      ),
    ).toEqual([]);
  });

  it("at 100% still summarises new saves (decision 230), and search falls back to keywords", async () => {
    const { id, cookie } = await createUser();
    await spend(id, 1);
    const item = await saveAndProcess(cookie, "https://example.com/a", PAGE_A);

    const enrichment = ItemEnrichment.parse(
      await (await call(`/items/${item}/enrichment`, { cookie })).json(),
    );
    // At the cap a save is still summarised: the summary is essential (decision 230).
    expect(enrichment.summary).not.toBeNull();
    expect(gateway.callsFor("summarise")).toHaveLength(1);
    // The essential parts still ran: decisions and the embedding.
    expect(gateway.callsFor("decide")).toHaveLength(1);
    expect(gateway.callsFor("embed")).toHaveLength(1);

    const search = SearchResponse.parse(
      await (await call("/search?q=archiving", { cookie })).json(),
    );
    expect(search.meaning).toBe(false);
    expect(search.results.map((r) => r.id)).toEqual([item]);
    expect(gateway.callsFor("embed")).toHaveLength(1); // the query was not embedded
  });

  it("starts again each calendar month", async () => {
    const { id } = await createUser();
    await env.DB.prepare(
      "INSERT INTO usage (id, user_id, workload, priority, input_units, output_units, cost_micro_eur, created_at) VALUES (?, ?, 'relate', 'optional', 0, 0, ?, ?)",
    )
      .bind(crypto.randomUUID(), id, 60_000_000, Date.UTC(2026, 10, 30, 23, 0))
      .run();
    expect(await new Ledger(env.DB, id, () => Date.UTC(2026, 10, 30, 23, 30)).level()).toBe(
      "essential-only",
    );
    expect(await new Ledger(env.DB, id, () => Date.UTC(2026, 11, 1, 0, 30)).level()).toBe("normal");
  });
});
