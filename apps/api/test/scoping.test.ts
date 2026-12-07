import { SaveResponse } from "@library/schema";
import { describe, expect, it } from "vitest";
import { ARTICLE, call, createUser, drainQueue, queued } from "./helpers";

describe("user scoping", () => {
  it("one user cannot read another user's item, content or changes", async () => {
    const alice = await createUser("Alice");
    const bob = await createUser("Bob");
    queued.length = 0;
    const saved = await call("/items", {
      method: "POST",
      cookie: alice.cookie,
      body: JSON.stringify({ url: "https://example.com/private", html: ARTICLE }),
    });
    const { id } = SaveResponse.parse(await saved.json());
    await drainQueue();

    // Alice sees her item.
    expect((await call(`/items/${id}`, { cookie: alice.cookie })).status).toBe(200);
    expect((await call(`/items/${id}/content`, { cookie: alice.cookie })).status).toBe(200);

    // Bob, knowing the identifier, gets nothing.
    expect((await call(`/items/${id}`, { cookie: bob.cookie })).status).toBe(404);
    expect((await call(`/items/${id}/content`, { cookie: bob.cookie })).status).toBe(404);
    const list = (await (await call("/items", { cookie: bob.cookie })).json()) as {
      items: unknown[];
    };
    expect(list.items).toEqual([]);
    const changes = (await (await call("/changes?cursor=0", { cookie: bob.cookie })).json()) as {
      changes: unknown[];
    };
    expect(changes.changes).toEqual([]);
  });

  it("a pipeline message cannot write into another user's item", async () => {
    const alice = await createUser("Alice");
    const bob = await createUser("Bob");
    queued.length = 0;
    const { id } = SaveResponse.parse(
      await (
        await call("/items", {
          method: "POST",
          cookie: alice.cookie,
          body: JSON.stringify({ url: "https://example.com/a", html: ARTICLE }),
        })
      ).json(),
    );
    // A message naming Alice's item under Bob's user finds nothing and does nothing.
    queued.length = 0;
    queued.push({ stage: "snapshot", userId: bob.id, itemId: id });
    await drainQueue();
    expect(await (await call(`/items/${id}`, { cookie: alice.cookie })).json()).toMatchObject({
      status: "queued",
    });
  });
});
