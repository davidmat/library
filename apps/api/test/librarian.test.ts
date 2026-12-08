/**
 * Milestone 8: the Librarian. The model is replaced by recorded runs (test/agent.ts), so each test
 * shows what the Librarian does with a given reply from the model, offline.
 */
import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import {
  Acquisition,
  AcquisitionAccepted,
  AcquisitionList,
  Activity,
  ActivityList,
  BulletinEntry,
  BulletinList,
  InterestProfile,
  Item,
  ItemList,
  LibrarianAnswer,
  Membership,
} from "@library/schema";
import { registerConnector } from "@library/sources";
import { counterConnector } from "@library/sources/testing";
import { beforeEach, describe, expect, it } from "vitest";
import pkg from "../package.json";
import { Activities } from "../src/activity";
import { agentRuntime } from "../src/agent/runtime";
import { isoWeek, librarianSchedule } from "../src/agent/schedule";
import { librarianTools, SEARCHES_PER_RUN } from "../src/agent/tools";
import { LibrarianActions } from "../src/librarian";
import { Periodicals } from "../src/periodicals";
import { STACKS_AFTER_MS } from "../src/review";
import { newId } from "../src/util";
import { faux, type RecordedTurn, replay } from "./agent";
import { call, createUser, drainQueue, gateway, queued, resetModels, testEnv } from "./helpers";
import { article, highlightPassage, saveAndProcess } from "./intelligence";

const DAY = 24 * 3600_000;
const runtime = agentRuntime(testEnv);
const librarian = (userId: string) => env.LIBRARIAN.get(env.LIBRARIAN.idFromName(userId));

async function json<T>(
  path: string,
  cookie: string,
  parse: { parse(v: unknown): T },
  init: RequestInit = {},
) {
  const response = await call(path, { cookie, ...init });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return parse.parse(await response.json());
}

/** Runs a recorded run to its end: what the model answers, in order. */
async function recorded(turns: RecordedTurn[], requests: string[] = []): Promise<string[]> {
  faux.setResponses(replay(turns, requests));
  return requests;
}

/** Waits until every run the user's Librarian started has settled. */
async function settleAll(userId: string) {
  const stub = librarian(userId);
  const results = [];
  for (const run of await stub.runs()) results.push(await stub.settle(run.id));
  return results;
}

/** An item saved directly in the database, queued, with an optional age. */
async function addItem(
  userId: string,
  title: string,
  options: { ageDays?: number; url?: string; queued?: boolean } = {},
): Promise<string> {
  const id = newId();
  const at = Date.now() - (options.ageDays ?? 0) * DAY;
  await env.DB.prepare(
    `INSERT INTO items (id, user_id, type, url, title, status, queued, created_at, updated_at)
     VALUES (?, ?, 'article', ?, ?, 'ready', ?, ?, ?)`,
  )
    .bind(
      id,
      userId,
      options.url ?? `https://example.com/${id}`,
      title,
      options.queued === false ? 0 : 1,
      at,
      at,
    )
    .run();
  return id;
}

/** A subscription with entries, stored directly. Returns the entry ids by title. */
async function addEntries(
  userId: string,
  entries: { title: string; url: string; summary?: string; author?: string }[],
): Promise<Record<string, string>> {
  const sourceId = newId();
  const at = Date.now();
  await env.DB.prepare(
    `INSERT INTO sources (id, user_id, kind, address, title, status, next_check_at, created_at, updated_at)
     VALUES (?, ?, 'feed', ?, 'Field Notes', 'ok', ?, ?, ?)`,
  )
    .bind(sourceId, userId, `https://fieldnotes.example.org/${sourceId}/feed`, at + DAY, at, at)
    .run();
  const ids: Record<string, string> = {};
  for (const entry of entries) {
    const id = newId();
    ids[entry.title] = id;
    await env.DB.prepare(
      `INSERT INTO entries (id, user_id, source_id, key, url, title, author, summary, sort_at, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        userId,
        sourceId,
        entry.url,
        entry.url,
        entry.title,
        entry.author ?? null,
        entry.summary ?? null,
        at,
        at + 30 * DAY,
        at,
        at,
      )
      .run();
  }
  return ids;
}

async function setSpent(userId: string, share: number) {
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET monthly_budget_micro_eur = 10000000 WHERE id = ?").bind(
      userId,
    ),
    env.DB.prepare(
      "INSERT INTO usage (id, user_id, workload, priority, input_units, output_units, cost_micro_eur, created_at) VALUES (?, ?, 'relate', 'optional', 0, 0, ?, ?)",
    ).bind(newId(), userId, Math.round(10_000_000 * share), Date.now()),
  ]);
}

async function undo(cookie: string, activityId: string) {
  return json(`/activity/${activityId}/undo`, cookie, Activity, { method: "POST" });
}

const itemRow = (id: string) =>
  env.DB.prepare("SELECT queued, queue_rank, dismissed, deleted_at FROM items WHERE id = ?")
    .bind(id)
    .first<{
      queued: number;
      queue_rank: number | null;
      dismissed: number;
      deleted_at: number | null;
    }>();

beforeEach(() => {
  queued.length = 0;
  resetModels();
  faux.setResponses([]);
});

describe("the agent runtime", () => {
  it("is Pi Durable on PiHarness behind AgentRuntime, with exact versions pinned", () => {
    const deps = pkg.dependencies as Record<string, string>;
    for (const name of [
      "agents",
      "@earendil-works/pi-durable",
      "@earendil-works/pi-ai",
      "@earendil-works/pi-schema",
      "@earendil-works/chord",
    ])
      expect(deps[name], name).toMatch(/^\d+\.\d+\.\d+$/);
    // Only the runtime's implementation and its tools know the runtime: everything else uses
    // the AgentRuntime interface.
    const sources: Record<string, string> = import.meta.glob("../src/**/*.ts", {
      query: "?raw",
      import: "default",
      eager: true,
    });
    for (const [file, text] of Object.entries(sources)) {
      if (/\/agent\/(pi|tools|publicist|host)\.ts$/.test(file) || file.endsWith("/index.ts"))
        continue;
      expect(text, file).not.toMatch(/from "(agents|@earendil-works\/[a-z-]+)(\/[^"]*)?"/);
    }
    expect(sources["../src/index.ts"]).toMatch(/export \{ Librarian \} from "\.\/agent\/pi"/);
  });

  it("gives each user one object, which belongs to that user only", async () => {
    const alice = await createUser();
    const bob = await createUser();
    expect(env.LIBRARIAN.idFromName(alice.id).equals(env.LIBRARIAN.idFromName(alice.id))).toBe(
      true,
    );
    expect(env.LIBRARIAN.idFromName(alice.id).equals(env.LIBRARIAN.idFromName(bob.id))).toBe(false);
    await addEntries(alice.id, [{ title: "Queues", url: "https://a.example/queues" }]);
    await recorded([{ text: "Nothing worth suggesting." }]);
    await runtime.run(alice.id, { kind: "periodicals" }, "p1");
    await settleAll(alice.id);
    // The same operation again is the same run.
    expect((await runtime.run(alice.id, { kind: "periodicals" }, "p1")).reason).toMatch(
      /already|no new/,
    );
    const refused = await librarian(alice.id)
      .run(bob.id, { kind: "periodicals" })
      .then(
        () => null,
        (error: Error) => error.message,
      );
    expect(refused).toMatch(/another user/);
  });

  it("resumes unfinished work after an interruption", async () => {
    const { id: userId } = await createUser();
    const ids = await addEntries(userId, [
      { title: "Durable execution in practice", url: "https://b.example/durable" },
    ]);
    let release = () => {};
    const stuck = new Promise<void>((resolve) => {
      release = resolve;
    });
    const requests: string[] = [];
    faux.setResponses([
      // The first request never answers before the object is evicted.
      async () => {
        await stuck;
        throw new Error("the object was evicted");
      },
      ...replay(
        [
          {
            tools: [
              {
                name: "propose_acquisition",
                arguments: {
                  entryId: "@entry(Durable execution)",
                  reason: "Matches the queue papers.",
                },
              },
            ],
          },
          { text: "Suggested one entry." },
        ],
        requests,
      ),
    ]);
    const receipt = await runtime.run(userId, { kind: "periodicals" }, "interrupted");
    expect(receipt.status).toBe("submitted");
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect((await librarian(userId).runs())[0]?.busy).toBe(true);

    // Evict the object mid-run, as a deploy or a crash would.
    await runInDurableObject(librarian(userId), (_instance, state) => {
      try {
        state.abort("evicted");
      } catch {}
    }).catch(() => {});
    release();
    // Its alarm brings it back, and Pi picks the run up where it stopped.
    for (let i = 0; i < 40; i++) {
      await runDurableObjectAlarm(librarian(userId)).catch(() => false);
      const runs = await librarian(userId).runs();
      if (runs.every((r) => !r.busy)) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(await settleAll(userId)).toEqual([{ status: "done", text: "Suggested one entry." }]);
    const acquisition = await env.DB.prepare(
      "SELECT entry_id, reason FROM acquisitions WHERE user_id = ?",
    )
      .bind(userId)
      .first();
    expect(acquisition).toEqual({
      entry_id: ids["Durable execution in practice"],
      reason: "Matches the queue papers.",
    });
  });
});

describe("the activity log and undo", () => {
  it("logs every library-changing tool call with its reason, from a recorded run", async () => {
    const { id: userId, cookie } = await createUser();
    const a = await addItem(userId, "Queues, a field guide");
    const b = await addItem(userId, "Old notes on cron", { queued: true });
    await addEntries(userId, [{ title: "A new feed entry", url: "https://c.example/new" }]);
    const requests = await recorded([
      {
        tools: [
          {
            name: "set_tags",
            arguments: { itemId: a, add: ["queues"], reason: "It is about queues." },
          },
          {
            name: "set_topics",
            arguments: { itemId: a, add: ["Distributed systems"], reason: "Fits the Topic." },
          },
          {
            name: "move_to_stacks",
            arguments: { itemId: b, reason: "Superseded by the field guide." },
          },
          {
            name: "adjust_interest",
            arguments: {
              kind: "topic",
              key: "Distributed systems",
              adjustment: 0.5,
              reason: "Three saves this week.",
            },
          },
          {
            name: "propose_acquisition",
            arguments: {
              entryId: "@entry(A new feed entry)",
              reason: "Follows up the field guide.",
            },
          },
          { name: "list_queue", arguments: {} },
        ],
      },
      { text: "Done." },
    ]);
    await runtime.run(userId, { kind: "periodicals" }, "logged");
    await settleAll(userId);
    expect(requests).toHaveLength(2);
    const log = await json("/activity", cookie, ActivityList);
    expect(log.activities.map((x) => x.action).sort()).toEqual(
      ["adjust_interest", "move_to_stacks", "propose_acquisition", "set_tags", "set_topics"].sort(),
    );
    for (const activity of log.activities) {
      expect(activity.reason.length).toBeGreaterThan(3);
      expect(activity.role).toBe("librarian");
    }
    expect(log.activities.find((x) => x.action === "move_to_stacks")?.reason).toBe(
      "Superseded by the field guide.",
    );
  });

  it("undoes moving to the Stacks, returning to the queue and dismissing", async () => {
    const { id: userId, cookie } = await createUser();
    const actions = new LibrarianActions(env.DB, userId);
    const item = await addItem(userId, "Something to read");
    await env.DB.prepare("UPDATE items SET queue_rank = 3 WHERE id = ?").bind(item).run();

    const moved = await actions.moveToStacks(item, "Untouched for 90 days.");
    if (!("ok" in moved)) throw new Error(moved.error);
    expect(await itemRow(item)).toMatchObject({ queued: 0, queue_rank: null });
    const stacks = await json("/items?view=stacks", cookie, ItemList);
    expect(stacks.items.map((i) => i.id)).toContain(item);
    await undo(cookie, moved.activityId);
    expect(await itemRow(item)).toMatchObject({ queued: 1, queue_rank: 3 });
    // An action is undone once.
    expect(
      (await call(`/activity/${moved.activityId}/undo`, { method: "POST", cookie })).status,
    ).toBe(409);

    await env.DB.prepare("UPDATE items SET queued = 0 WHERE id = ?").bind(item).run();
    const back = await actions.returnToQueue(item, "The owner highlighted a reply to it.");
    if (!("ok" in back)) throw new Error(back.error);
    expect(await itemRow(item)).toMatchObject({ queued: 1 });
    await undo(cookie, back.activityId);
    expect(await itemRow(item)).toMatchObject({ queued: 0 });

    const dismissed = await actions.dismiss(item, "A duplicate of a saved item.");
    if (!("ok" in dismissed)) throw new Error(dismissed.error);
    expect(await itemRow(item)).toMatchObject({ dismissed: 1, deleted_at: null });
    // Dismissed items stay in the library.
    expect(Item.parse(await (await call(`/items/${item}`, { cookie })).json()).dismissed).toBe(
      true,
    );
    await undo(cookie, dismissed.activityId);
    expect(await itemRow(item)).toMatchObject({ dismissed: 0, queued: 0 });
  });

  it("undoes a re-ranking", async () => {
    const { id: userId, cookie } = await createUser();
    const [x, y, z] = [
      await addItem(userId, "X"),
      await addItem(userId, "Y"),
      await addItem(userId, "Z"),
    ];
    const actions = new LibrarianActions(env.DB, userId);
    const first = await actions.rerankQueue(
      [x as string, y as string, z as string],
      "First order.",
    );
    if (!("ok" in first)) throw new Error(first.error);
    const second = await actions.rerankQueue(
      [z as string, x as string, y as string],
      "Second order.",
    );
    if (!("ok" in second)) throw new Error(second.error);
    const order = async () =>
      (await json("/items?view=queue", cookie, ItemList)).items.map((i) => i.title);
    expect(await order()).toEqual(["Z", "X", "Y"]);
    await undo(cookie, second.activityId);
    expect(await order()).toEqual(["X", "Y", "Z"]);
  });

  it("undoes tag and Topic changes, merges and renames", async () => {
    const { id: userId, cookie } = await createUser();
    const actions = new LibrarianActions(env.DB, userId);
    const one = await addItem(userId, "One");
    const two = await addItem(userId, "Two");
    const names = async (kind: "tag" | "topic", itemId: string) => {
      const table = kind === "tag" ? "item_tags" : "item_topics";
      const groups = kind === "tag" ? "tags" : "topics";
      const column = kind === "tag" ? "tag_id" : "topic_id";
      const { results } = await env.DB.prepare(
        `SELECT g.name FROM ${table} j JOIN ${groups} g ON g.id = j.${column} WHERE j.item_id = ? AND j.deleted_at IS NULL AND g.deleted_at IS NULL ORDER BY g.name`,
      )
        .bind(itemId)
        .all<{ name: string }>();
      return results.map((r) => r.name);
    };

    const tagged = await actions.setGroups("tag", one, ["queues", "cron"], [], "About both.");
    if (!("ok" in tagged)) throw new Error(tagged.error);
    const untagged = await actions.setGroups("tag", one, [], ["cron"], "Not really about cron.");
    if (!("ok" in untagged)) throw new Error(untagged.error);
    expect(await names("tag", one)).toEqual(["queues"]);
    await undo(cookie, untagged.activityId);
    expect(await names("tag", one)).toEqual(["cron", "queues"]);
    await undo(cookie, tagged.activityId);
    expect(await names("tag", one)).toEqual([]);

    for (const [item, topic] of [
      [one, "Queueing"],
      [two, "Queues"],
      [one, "Queues"],
    ] as const) {
      const r = await actions.setGroups("topic", item, [topic], [], "Fits.");
      if (!("ok" in r)) throw new Error(r.error);
    }
    const topicId = async (name: string) =>
      (
        await env.DB.prepare(
          "SELECT id FROM topics WHERE user_id = ? AND name = ? AND deleted_at IS NULL",
        )
          .bind(userId, name)
          .first<{ id: string }>()
      )?.id as string;
    const merged = await actions.mergeTopics(
      await topicId("Queueing"),
      await topicId("Queues"),
      "Same subject.",
    );
    if (!("ok" in merged)) throw new Error(merged.error);
    expect(await names("topic", one)).toEqual(["Queues"]);
    expect(await topicId("Queueing")).toBeUndefined();
    await undo(cookie, merged.activityId);
    expect(await names("topic", one)).toEqual(["Queueing", "Queues"]);
    expect(await names("topic", two)).toEqual(["Queues"]);

    const renamed = await actions.renameTopic(
      await topicId("Queues"),
      "Message queues",
      "Clearer.",
    );
    if (!("ok" in renamed)) throw new Error(renamed.error);
    expect(await names("topic", two)).toEqual(["Message queues"]);
    await undo(cookie, renamed.activityId);
    expect(await names("topic", two)).toEqual(["Queues"]);
  });

  it("undoes a suggestion and an interest adjustment", async () => {
    const { id: userId, cookie } = await createUser();
    const actions = new LibrarianActions(env.DB, userId);
    const ids = await addEntries(userId, [{ title: "Backpressure", url: "https://d.example/bp" }]);
    const proposed = await actions.proposeAcquisition({
      url: "https://d.example/bp",
      title: "Backpressure",
      reason: "You highlighted three passages on it.",
      origin: "periodicals",
      entryId: ids.Backpressure ?? null,
    });
    if (!("ok" in proposed)) throw new Error(proposed.error);
    const entryState = () =>
      env.DB.prepare("SELECT state FROM entries WHERE id = ?")
        .bind(ids.Backpressure)
        .first<{ state: string }>();
    expect(await entryState()).toEqual({ state: "promoted" });
    await undo(cookie, proposed.activityId);
    expect(await entryState()).toEqual({ state: "unread" });
    expect((await json("/acquisitions", cookie, AcquisitionList)).acquisitions).toEqual([]);

    const adjusted = await actions.adjustInterest(
      "topic",
      "Kubernetes",
      -1,
      "The owner said: less of it.",
    );
    if (!("ok" in adjusted)) throw new Error(adjusted.error);
    const weight = async () =>
      (await json("/interests", cookie, InterestProfile)).interests.find(
        (i) => i.key === "Kubernetes",
      )?.weight;
    expect(await weight()).toBe(-1);
    await undo(cookie, adjusted.activityId);
    expect(await weight()).toBe(0);
  });

  it("has no tool that can delete permanently", () => {
    const tools = librarianTools({
      env: () => testEnv,
      userId: () => "nobody",
      run: () => null,
    });
    expect(tools.map((t) => t.name).filter((n) => /delete|remove|purge|erase/.test(n))).toEqual([]);
    // The tools, the actions they call and undo never delete a row or a stored object.
    const sources: Record<string, string> = import.meta.glob(
      [
        "../src/agent/*.ts",
        "../src/librarian.ts",
        "../src/activity.ts",
        "../src/review.ts",
        "../src/membership.ts",
        "../src/bulletin.ts",
      ],
      { query: "?raw", import: "default", eager: true },
    );
    expect(Object.keys(sources).length).toBeGreaterThanOrEqual(10);
    for (const [file, text] of Object.entries(sources)) {
      expect(text, file).not.toMatch(/DELETE\s+FROM/i);
      expect(text, file).not.toMatch(/SNAPSHOTS\.delete|VECTORS\.deleteByIds/);
    }
  });
});

describe("the daily queue review", () => {
  it("re-ranks the queue, moves items untouched for 90 days to the Stacks and reports it", async () => {
    const { id: userId, cookie } = await createUser();
    const fresh = await addItem(userId, "Fresh and wanted");
    const old = await addItem(userId, "Old but opened last week", { ageDays: 200 });
    const stale = await addItem(userId, "Forgotten essay", { ageDays: 91 });
    await env.DB.prepare(
      "INSERT INTO events (id, user_id, kind, target_type, target_id, created_at) VALUES (?, ?, 'opened', 'item', ?, ?)",
    )
      .bind(newId(), userId, old, Date.now() - 7 * DAY)
      .run();
    await env.DB.prepare("UPDATE items SET triage_score = 0.9 WHERE id = ?").bind(fresh).run();

    // The cron trigger starts it; no model is needed, and the insights run after it is optional.
    await recorded([{ text: "Nothing to add." }]);
    const scheduled = await librarianSchedule(testEnv, runtime);
    expect(scheduled.reviews).toBeGreaterThanOrEqual(1);
    await settleAll(userId);

    expect(await itemRow(stale)).toMatchObject({ queued: 0, deleted_at: null });
    expect(await itemRow(old)).toMatchObject({ queued: 1 });
    const queue = await json("/items?view=queue", cookie, ItemList);
    expect(queue.items.map((i) => [i.title, i.queueRank])).toEqual([
      ["Fresh and wanted", 1],
      ["Old but opened last week", 2],
    ]);
    const bulletin = await json("/bulletin", cookie, BulletinList);
    const summary = bulletin.entries.find((e) => e.kind === "change_summary");
    expect(summary?.body).toMatch(/Forgotten essay/);
    expect(summary?.refs.find((r) => r.type === "item")?.label).toBe("Forgotten essay");
    const log = await json("/activity", cookie, ActivityList);
    expect(log.activities.find((a) => a.action === "move_to_stacks")?.reason).toMatch(/90 days/);
    // Not again the same day.
    expect((await librarianSchedule(testEnv, runtime)).reviews).toBe(0);
    expect(STACKS_AFTER_MS).toBe(90 * DAY);
  });
});

describe("Acquisitions", () => {
  it("come from Periodicals with a reason; accepting saves, declining is remembered", async () => {
    const { id: userId, cookie } = await createUser();
    const ids = await addEntries(userId, [
      {
        title: "Idempotent consumers",
        url: "https://e.example/idem",
        summary: "Queues deliver twice.",
      },
      { title: "Celebrity gossip roundup", url: "https://e.example/gossip" },
      { title: "Exactly-once is a lie", url: "https://e.example/once" },
    ]);
    // Today's queue review is done, so the schedule starts only the Periodicals run.
    await env.DB.prepare("UPDATE users SET librarian_review_at = ? WHERE id = ?")
      .bind(Date.now() + DAY, userId)
      .run();
    const requests = await recorded([
      {
        tools: [
          {
            name: "propose_acquisition",
            arguments: {
              entryId: "@entry(Idempotent consumers)",
              reason: "Answers your note on duplicate deliveries.",
            },
          },
          {
            name: "propose_acquisition",
            arguments: { entryId: "@entry(Exactly-once)", reason: "The counterpoint to it." },
          },
        ],
      },
      { text: "Two suggestions." },
    ]);
    await librarianSchedule(testEnv, runtime);
    await settleAll(userId);
    expect(requests[0]).toMatch(/Celebrity gossip roundup/); // the model read every new entry

    const list = await json("/acquisitions", cookie, AcquisitionList);
    expect(list.acquisitions.map((a) => [a.title, a.reason, a.origin, a.state]).sort()).toEqual(
      [
        ["Exactly-once is a lie", "The counterpoint to it.", "periodicals", "pending"],
        [
          "Idempotent consumers",
          "Answers your note on duplicate deliveries.",
          "periodicals",
          "pending",
        ],
      ].sort(),
    );
    const entries = await new Periodicals(env.DB, userId).listEntries({ limit: 50 } as never);
    expect(Object.fromEntries(entries.entries.map((e) => [e.title, e.state]))).toEqual({
      "Idempotent consumers": "promoted",
      "Exactly-once is a lie": "promoted",
      "Celebrity gossip roundup": "read",
    });

    const accept = list.acquisitions.find((a) => a.title === "Idempotent consumers") as Acquisition;
    const accepted = await json(`/acquisitions/${accept.id}/accept`, cookie, AcquisitionAccepted, {
      method: "POST",
    });
    expect(accepted.acquisition.state).toBe("accepted");
    const item = Item.parse(await (await call(`/items/${accepted.itemId}`, { cookie })).json());
    expect(item.url).toBe("https://e.example/idem");
    // Through the normal pipeline: the snapshot stage is queued, as for any save.
    expect(queued).toContainEqual({ stage: "snapshot", userId, itemId: accepted.itemId });
    expect(
      (await new Periodicals(env.DB, userId).getEntry(ids["Idempotent consumers"] as string))
        ?.state,
    ).toBe("saved");

    const decline = list.acquisitions.find(
      (a) => a.title === "Exactly-once is a lie",
    ) as Acquisition;
    const declined = await json(`/acquisitions/${decline.id}/decline`, cookie, Acquisition, {
      method: "POST",
    });
    expect(declined.state).toBe("declined");
    // Remembered: never suggested again, and named to the model on later runs.
    const again = await new LibrarianActions(env.DB, userId).proposeAcquisition({
      url: "https://e.example/once",
      title: "Exactly-once is a lie",
      reason: "Still good.",
      origin: "periodicals",
    });
    expect(again).toEqual({ error: "the owner declined this before" });
    await addEntries(userId, [{ title: "Outbox pattern", url: "https://e.example/outbox" }]);
    const later = await recorded([{ text: "Nothing." }]);
    await runtime.run(userId, { kind: "periodicals" }, "later");
    await settleAll(userId);
    expect(later[0]).toMatch(/Recently declined Acquisitions.*Exactly-once is a lie/);
  });

  it("follows references cited in a highlighted passage and proposes them", async () => {
    const { id: userId, cookie } = await createUser();
    const html = article("Notes on delivery", [
      'Duplicate deliveries are normal; see <a href="https://papers.example/at-least-once">the at-least-once paper</a> for why consumers must be idempotent.',
      "Another paragraph with enough words to make the article pass the extraction check comfortably.",
      "A third paragraph, also long enough, about queues, retries and the dead letter queue.",
    ]);
    const itemId = await saveAndProcess(cookie, "https://blog.example/delivery", html);
    const requests = await recorded([
      {
        tools: [
          {
            name: "propose_acquisition",
            arguments: {
              url: "https://papers.example/at-least-once",
              title: "The at-least-once paper",
              reason: "Cited in the passage you highlighted on idempotent consumers.",
            },
          },
        ],
      },
      { text: "Suggested the cited paper." },
    ]);
    const { highlight } = await highlightPassage(cookie, itemId, "consumers must be idempotent");
    await settleAll(userId);
    expect(requests[0]).toMatch(/https:\/\/papers\.example\/at-least-once/);
    const [acquisition] = (await json("/acquisitions", cookie, AcquisitionList)).acquisitions;
    expect(acquisition).toMatchObject({
      url: "https://papers.example/at-least-once",
      origin: "reference",
      highlightId: highlight.id,
      state: "pending",
    });
    // A highlight that cites nothing new does not wake the Librarian.
    const runs = (await librarian(userId).runs()).length;
    await highlightPassage(cookie, itemId, "dead letter queue");
    expect((await librarian(userId).runs()).length).toBe(runs);
  });
});

/** A Topic holding the given items, stored directly. */
async function addTopic(userId: string, name: string, itemIds: string[]): Promise<string> {
  const id = newId();
  const at = Date.now();
  await env.DB.prepare(
    "INSERT INTO topics (id, user_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(id, userId, name, at, at)
    .run();
  for (const itemId of itemIds)
    await env.DB.prepare(
      "INSERT INTO item_topics (id, user_id, item_id, topic_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
      .bind(newId(), userId, itemId, id, at, at)
      .run();
  return id;
}

describe("web search", () => {
  it("searches the web on the owner's Topics once a week and suggests what it finds", async () => {
    const { id: userId, cookie } = await createUser();
    const saved = await addItem(userId, "Notes on delivery", {
      url: "https://blog.example/delivery",
    });
    const other = await addItem(userId, "Retry budgets");
    await addTopic(userId, "Message queues", [saved, other]);
    await addTopic(userId, "Celebrity gossip", [other]);
    await env.DB.prepare(
      "INSERT INTO interests (id, user_id, kind, key, learned, correction, created_at, updated_at) VALUES (?, ?, 'topic', 'Celebrity gossip', 0, -1, ?, ?)",
    )
      .bind(newId(), userId, Date.now(), Date.now())
      .run();
    const requests = await recorded([
      { tools: [{ name: "search_web", arguments: { query: "message queue backpressure" } }] },
      {
        tools: [
          {
            name: "propose_acquisition",
            arguments: {
              url: "https://queues.example/backpressure-in-practice",
              title: "Backpressure in practice: keeping queues healthy",
              reason: "A practical piece for your Message queues Topic: when to shed load.",
            },
          },
        ],
      },
      { text: "Suggested one article." },
    ]);
    const receipt = await runtime.run(userId, { kind: "discover" }, "discover:2026-W50");
    expect(receipt.status).toBe("submitted");
    await settleAll(userId);

    // The run names the Topics to search on, never one the owner avoids.
    expect(requests[0]).toMatch(/Topic: Message queues/);
    expect(requests[0]).not.toMatch(/Topic: Celebrity gossip/);
    // The search went to the gateway's Web Search API with the configured provider.
    const [search] = gateway.callsFor("websearch");
    expect(search).toMatchObject({
      model: "exa",
      body: { query: "message queue backpressure", limit: 8 },
    });
    // The model saw which results the library already holds; addresses that are not web pages
    // are left out.
    expect(requests[1]).toMatch(/blog\.example\/delivery[^}]*in the library/);
    expect(requests[1]).not.toMatch(/ftp:\/\//);

    const [acquisition] = (await json("/acquisitions", cookie, AcquisitionList)).acquisitions;
    expect(acquisition).toMatchObject({
      url: "https://queues.example/backpressure-in-practice",
      origin: "web_search",
      state: "pending",
    });
    // Each search is metered like a model call, at the configured price per search.
    const usage = await env.DB.prepare(
      "SELECT priority, input_units, cost_micro_eur FROM usage WHERE user_id = ? AND workload = 'websearch'",
    )
      .bind(userId)
      .all<{ priority: string; input_units: number; cost_micro_eur: number }>();
    expect(usage.results).toEqual([{ priority: "optional", input_units: 1, cost_micro_eur: 6020 }]);

    // The same week is the same run.
    expect((await runtime.run(userId, { kind: "discover" }, "discover:2026-W50")).reason).toBe(
      "already submitted",
    );
  });

  it("searches only in discovery runs, a few times a run, and not past 80% of the budget", async () => {
    const { id: userId } = await createUser();
    const tools = (kind: string) =>
      librarianTools({
        env: () => testEnv,
        userId: () => userId,
        run: () => ({ id: `run-${kind}`, kind: kind as never, highlightId: null }),
      });
    const search = (kind: string) => {
      const tool = tools(kind).find((t) => t.name === "search_web");
      if (!tool) throw new Error("no search_web tool");
      return tool;
    };
    const execute = (tool: ReturnType<typeof search>, query: string) =>
      tool.execute({ query } as never, { conversationId: "c" } as never, {} as never) as Promise<{
        output: { text: string }[];
        isError?: boolean;
      }>;

    // Answering a question relies on the library only.
    const asked = await execute(search("ask"), "anything");
    expect(asked).toMatchObject({ isError: true });
    expect(asked.output[0]?.text).toMatch(/only for discovery/);

    const discovery = search("discover");
    for (let i = 0; i < SEARCHES_PER_RUN; i++)
      expect((await execute(discovery, `query ${i}`)).isError).toBeUndefined();
    expect((await execute(discovery, "one more")).output[0]?.text).toMatch(
      new RegExp(`at most ${SEARCHES_PER_RUN} searches`),
    );

    // A provider error is told to the model, not thrown.
    gateway.webSearchStatus = 400;
    const failed = await execute(search("discover"), "provider down");
    expect(failed.output[0]?.text).toMatch(/search failed \(web search failed \(400\)/);

    gateway.webSearchStatus = 200;
    await setSpent(userId, 0.85);
    const refused = await execute(search("discover"), "too late");
    expect(refused.output[0]?.text).toMatch(/budget no longer allows discovery/);
    expect((await runtime.run(userId, { kind: "discover" }, "discover:budget")).reason).toMatch(
      /budget/,
    );
  });

  it("is started by the schedule with one operation a week, and skipped with nothing to search on", async () => {
    const { id: userId } = await createUser();
    expect(isoWeek(Date.parse("2026-12-08T12:00:00Z"))).toBe("2026-W50");
    expect(isoWeek(Date.parse("2027-01-01T12:00:00Z"))).toBe("2026-W53");
    expect(isoWeek(Date.parse("2027-01-04T00:00:00Z"))).toBe("2027-W01");
    const started: { userId: string; kind: string; operationId: string | undefined }[] = [];
    const watching = {
      ...runtime,
      run: async (id: string, task: { kind: string }, operationId?: string) => {
        started.push({ userId: id, kind: task.kind, operationId });
        return { runId: "", status: "skipped" as const };
      },
    };
    const at = Date.parse("2026-12-08T06:00:00Z");
    await librarianSchedule(testEnv, watching as never, at);
    expect(started.filter((s) => s.userId === userId)).toEqual([
      { userId, kind: "review", operationId: "review:2026-12-08" },
      { userId, kind: "discover", operationId: "discover:2026-W50" },
    ]);
    // A library with no Topics and no interests in Membership has nothing to search on.
    expect(await runtime.run(userId, { kind: "discover" }, "discover:empty")).toEqual({
      runId: "",
      status: "skipped",
      reason: "no Topics or interests to search on yet",
    });
    expect(gateway.callsFor("websearch")).toEqual([]);
  });
});

describe("the Bulletin", () => {
  it("shows entries; a reply reaches the Librarian and changes its next run", async () => {
    const { id: userId, cookie } = await createUser();
    const bulletinId = await new LibrarianActions(env.DB, userId).postBulletin(
      "insight",
      "You saved four pieces on crypto custody this week.",
      [],
    );
    const shown = await json("/bulletin", cookie, BulletinList);
    expect(shown.entries[0]).toMatchObject({ id: bulletinId, kind: "insight", reply: null });

    // The recorded run that answers the reply.
    const replyRun = await recorded([
      {
        tools: [
          {
            name: "adjust_interest",
            arguments: {
              kind: "topic",
              key: "crypto",
              adjustment: -2,
              reason: "The owner asked for no more crypto.",
            },
          },
        ],
      },
      { text: "Noted: no more crypto." },
    ]);
    const replied = await json(`/bulletin/${bulletinId}/reply`, cookie, BulletinEntry, {
      method: "POST",
      body: JSON.stringify({ body: "No more crypto, please. Distributed systems yes." }),
    });
    expect(replied.reply).toBe("No more crypto, please. Distributed systems yes.");
    await settleAll(userId);
    expect(replyRun[0]).toMatch(/Their reply:\nNo more crypto, please/);

    // The next run: the crypto entry never reaches the model, the reply is in its context, and
    // the recorded run suggests the other entry.
    await addEntries(userId, [
      {
        title: "Crypto custody explained",
        url: "https://f.example/crypto",
        summary: "All about crypto wallets.",
      },
      { title: "Raft in plain words", url: "https://f.example/raft" },
    ]);
    const next = await recorded([
      {
        tools: [
          {
            name: "propose_acquisition",
            arguments: { entryId: "@entry(Raft)", reason: "Distributed systems, as you asked." },
          },
        ],
      },
      { text: "One suggestion." },
    ]);
    await runtime.run(userId, { kind: "periodicals" }, "after-reply");
    await settleAll(userId);
    expect(next[0]).not.toMatch(/Crypto custody/);
    expect(next[0]).toMatch(/No more crypto, please/);
    expect(next[0]).toMatch(/topic "crypto": -1\.00/);
    const titles = (await json("/acquisitions", cookie, AcquisitionList)).acquisitions.map(
      (a) => a.title,
    );
    expect(titles).toEqual(["Raft in plain words"]);
  });
});

describe("asking the Librarian", () => {
  it("answers with citations of items and highlights", async () => {
    const { id: userId, cookie } = await createUser();
    const itemId = await saveAndProcess(
      cookie,
      "https://blog.example/retries",
      article("Retries and backoff", [
        "Retries need jitter, or every client retries at the same moment and the server falls over.",
        "Exponential backoff spreads the load over time, which matters for any queue consumer.",
        "Idempotency keys make a retried request safe to process twice.",
      ]),
    );
    const { highlight } = await highlightPassage(cookie, itemId, "Retries need jitter");
    await settleAll(userId);
    const requests = await recorded([
      { tools: [{ name: "search_library", arguments: { query: "jitter" } }] },
      {
        text: `Add jitter to retries [highlight:${highlight.id}], with exponential backoff [item:${itemId}]. See also [item:not-in-the-library].`,
      },
    ]);
    const answer = await json("/librarian/ask", cookie, LibrarianAnswer, {
      method: "POST",
      body: JSON.stringify({ question: "How should my consumers retry?" }),
    });
    expect(requests[0]).toMatch(/How should my consumers retry\?/);
    expect(requests[1]).toMatch(/Retries and backoff/); // the search tool's result reached the model
    expect(answer.citations).toEqual([
      {
        type: "highlight",
        id: highlight.id,
        itemId,
        title: "Retries and backoff",
        quote: "Retries need jitter",
      },
      { type: "item", id: itemId, itemId, title: "Retries and backoff", quote: null },
    ]);
    expect(answer.answer).not.toMatch(/not-in-the-library/);
  });
});

describe("Membership and the interest profile", () => {
  it("are editable and loaded on every run", async () => {
    const { id: userId, cookie } = await createUser();
    const membership = await json("/membership", cookie, Membership);
    expect(membership.settings).toMatchObject({
      boldness: "balanced",
      pushNotifications: false,
      bulletinFrequency: "daily",
    });
    expect(membership.budgetEur).toBe(50);
    const updated = await json("/membership", cookie, Membership, {
      method: "PATCH",
      body: JSON.stringify({
        settings: {
          interests: ["distributed systems"],
          exclusions: ["sponsored"],
          boldness: "cautious",
        },
        notes: "Prefer primary sources over blog summaries.",
        budgetEur: 30,
      }),
    });
    expect(updated).toMatchObject({
      notes: "Prefer primary sources over blog summaries.",
      budgetEur: 30,
    });
    const corrected = await call("/interests", {
      method: "PUT",
      cookie,
      body: JSON.stringify({ kind: "site", key: "news.example", correction: -0.8 }),
    });
    expect(corrected.status).toBe(200);
    expect((await json("/interests", cookie, InterestProfile)).interests[0]).toMatchObject({
      kind: "site",
      key: "news.example",
      correction: -0.8,
      weight: -0.8,
    });

    await addEntries(userId, [
      { title: "A sponsored post", url: "https://g.example/ad" },
      { title: "Consensus explained", url: "https://g.example/consensus" },
    ]);
    const requests = await recorded([
      { tools: [{ name: "list_queue", arguments: {} }] },
      { text: "Nothing to suggest." },
    ]);
    await runtime.run(userId, { kind: "periodicals" }, "with-membership");
    await settleAll(userId);
    // Both requests of the run carried Membership, the notes and the profile.
    expect(requests).toHaveLength(2);
    for (const request of requests) {
      expect(request).toMatch(/Interests: distributed systems/);
      expect(request).toMatch(/Exclusions \(never suggest\): sponsored/);
      expect(request).toMatch(/Boldness: cautious/);
      expect(request).toMatch(/Prefer primary sources over blog summaries\./);
      expect(request).toMatch(/site "news\.example": -0\.80 \(set by the owner\)/);
    }
    // The exclusion kept the sponsored entry from the model altogether.
    expect(requests[0]).not.toMatch(/A sponsored post/);
  });

  it("learns the profile from behaviour, and the owner's correction wins", async () => {
    const { id: userId, cookie } = await createUser();
    const itemId = await addItem(userId, "On Raft", { url: "https://raft.example/post" });
    const actions = new LibrarianActions(env.DB, userId);
    await actions.setGroups("topic", itemId, ["Consensus"], [], "Fits.");
    for (const kind of ["saved", "opened"])
      await env.DB.prepare(
        "INSERT INTO events (id, user_id, kind, target_type, target_id, created_at) VALUES (?, ?, ?, 'item', ?, ?)",
      )
        .bind(newId(), userId, kind, itemId, Date.now())
        .run();
    await recorded([{ text: "Nothing." }]);
    await runtime.run(userId, { kind: "review" }, "learn");
    await settleAll(userId);
    const learned = (await json("/interests", cookie, InterestProfile)).interests;
    expect(learned.find((i) => i.kind === "topic" && i.key === "Consensus")).toMatchObject({
      learned: 1,
      weight: 1,
      evidence: 2,
    });
    expect(learned.find((i) => i.kind === "site")).toMatchObject({
      key: "raft.example",
      weight: 1,
    });
    await call("/interests", {
      method: "PUT",
      cookie,
      body: JSON.stringify({ kind: "topic", key: "consensus", correction: 0.2 }),
    });
    const after = (await json("/interests", cookie, InterestProfile)).interests;
    expect(after.find((i) => i.key === "Consensus")).toMatchObject({
      learned: 1,
      correction: 0.2,
      weight: 0.2,
    });
  });

  it("holds connectors' account settings as their own section (decision 147)", async () => {
    const unregister = registerConnector(counterConnector);
    try {
      const { id: userId, cookie } = await createUser();
      const membership = await json("/membership", cookie, Membership);
      expect(membership.connectorSections).toEqual([
        { kind: "counter", label: "Counter", fields: counterConnector.accountFields },
      ]);
      await json("/membership", cookie, Membership, {
        method: "PATCH",
        body: JSON.stringify({
          settings: { connectors: { counter: { prefix: "№ ", other: "dropped" } } },
        }),
      });
      expect((await json("/membership", cookie, Membership)).settings.connectors).toEqual({
        counter: { prefix: "№ " },
      });
      const subscribed = await call("/sources", {
        method: "POST",
        cookie,
        body: JSON.stringify({ kind: "counter", settings: { base: "https://count.example" } }),
      });
      const source = (await subscribed.json()) as { id: string };
      await new Periodicals(env.DB, userId).check(source.id, { fetch: fetch, now: Date.now() });
      const entries = await new Periodicals(env.DB, userId).listEntries({ limit: 10 } as never);
      expect(entries.entries[0]?.title).toBe("№ Entry 1");
    } finally {
      unregister();
    }
  });
});

describe("the budget", () => {
  it("stops discovery and insights at 80%; replies and questions continue", async () => {
    const { id: userId, cookie } = await createUser();
    await setSpent(userId, 0.85);
    await addEntries(userId, [{ title: "Queues at scale", url: "https://h.example/q" }]);
    await addItem(userId, "Something queued");
    const before = faux.state.callCount;
    expect((await runtime.run(userId, { kind: "periodicals" }, "b1")).reason).toMatch(/budget/);
    const review = await runtime.run(userId, { kind: "review" }, "b2");
    expect(review).toMatchObject({ status: "done", reason: expect.stringMatching(/budget/) });
    expect(faux.state.callCount).toBe(before);
    // The queue review itself needs no model and still ran.
    expect(
      (await json("/activity", cookie, ActivityList)).activities.map((a) => a.action),
    ).toContain("rerank_queue");

    const id = await new LibrarianActions(env.DB, userId).postBulletin(
      "question",
      "More papers?",
      [],
    );
    await recorded([{ text: "Understood." }]);
    await call(`/bulletin/${id}/reply`, {
      method: "POST",
      cookie,
      body: JSON.stringify({ body: "Yes" }),
    });
    await settleAll(userId);
    expect(faux.state.callCount).toBe(before + 1);
    // Agent calls are metered like every other model call.
    const usage = await env.DB.prepare(
      "SELECT priority, input_units, output_units FROM usage WHERE user_id = ? AND workload = 'agent'",
    )
      .bind(userId)
      .all();
    expect(usage.results).toEqual([
      { priority: "standard", input_units: expect.any(Number), output_units: expect.any(Number) },
    ]);
    expect(usage.results[0]?.input_units).toBeGreaterThan(0);
  });

  it("at 100% only essential enrichment of new saves continues", async () => {
    const { id: userId, cookie } = await createUser();
    await setSpent(userId, 1);
    const id = await new LibrarianActions(env.DB, userId).postBulletin(
      "question",
      "More papers?",
      [],
    );
    const before = faux.state.callCount;
    await call(`/bulletin/${id}/reply`, {
      method: "POST",
      cookie,
      body: JSON.stringify({ body: "Yes" }),
    });
    const asked = await call("/librarian/ask", {
      method: "POST",
      cookie,
      body: JSON.stringify({ question: "What did I read on queues?" }),
    });
    expect(asked.status).toBe(429);
    expect(faux.state.callCount).toBe(before);
    // A new save is still enriched (its decision and embedding calls are essential).
    const itemId = await saveAndProcess(
      cookie,
      "https://blog.example/at-limit",
      article("Saved at the limit", [
        "A paragraph long enough for extraction to keep, about saving things at the budget limit.",
        "Another paragraph long enough for extraction to keep, about what still runs.",
      ]),
    );
    expect(Item.parse(await (await call(`/items/${itemId}`, { cookie })).json()).enrichment).toBe(
      "done",
    );
    await drainQueue();
  });
});

describe("activity records", () => {
  it("are kept per user", async () => {
    const alice = await createUser();
    const bob = await createUser();
    const item = await addItem(alice.id, "Alice's");
    const moved = await new LibrarianActions(env.DB, alice.id).moveToStacks(item, "Old.");
    if (!("ok" in moved)) throw new Error(moved.error);
    expect(
      (await call(`/activity/${moved.activityId}/undo`, { method: "POST", cookie: bob.cookie }))
        .status,
    ).toBe(404);
    expect((await new Activities(env.DB, bob.id).list()).activities).toEqual([]);
  });
});
