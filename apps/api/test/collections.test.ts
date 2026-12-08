import {
  Collection,
  CollectionDetail,
  CollectionList,
  ItemCollections,
  SaveResponse,
} from "@library/schema";
import { beforeEach, describe, expect, it } from "vitest";
import { call, createUser, queued } from "./helpers";

beforeEach(() => {
  queued.length = 0;
});

const json = (body: unknown) => ({ body: JSON.stringify(body) });

async function save(cookie: string, url: string) {
  const response = await call("/items", { method: "POST", cookie, ...json({ url }) });
  return SaveResponse.parse(await response.json()).id;
}

async function create(cookie: string, name: string) {
  const response = await call("/collections", { method: "POST", cookie, ...json({ name }) });
  return Collection.parse(await response.json());
}

describe("Collections end to end", () => {
  it("create, add, browse, remove an item, rename, flag not for publication, delete", async () => {
    const { cookie } = await createUser();
    const a = await save(cookie, "https://example.com/a");
    const b = await save(cookie, "https://example.com/b");
    const reading = await create(cookie, "Reading group");

    // Add (twice: the second changes nothing).
    for (const itemId of [a, b, a]) {
      const added = await call(`/collections/${reading.id}/items`, {
        method: "POST",
        cookie,
        ...json({ itemId }),
      });
      expect(added.status).toBe(204);
    }
    let detail = CollectionDetail.parse(
      await (await call(`/collections/${reading.id}`, { cookie })).json(),
    );
    expect(detail.items.map((i) => i.id)).toEqual([b, a]);

    // Remove one item: it leaves the Collection but stays in the library.
    expect(
      (await call(`/collections/${reading.id}/items/${a}`, { method: "DELETE", cookie })).status,
    ).toBe(204);
    expect(
      (await call(`/collections/${reading.id}/items/${a}`, { method: "DELETE", cookie })).status,
    ).toBe(404);
    detail = CollectionDetail.parse(
      await (await call(`/collections/${reading.id}`, { cookie })).json(),
    );
    expect(detail.items.map((i) => i.id)).toEqual([b]);
    expect((await call(`/items/${a}`, { cookie })).status).toBe(200);

    // Rename and mark not for publication.
    const patched = await call(`/collections/${reading.id}`, {
      method: "PATCH",
      cookie,
      ...json({ name: "Work reading", notForPublication: true }),
    });
    expect(Collection.parse(await patched.json())).toMatchObject({
      name: "Work reading",
      notForPublication: true,
    });
    const list = CollectionList.parse(await (await call("/collections", { cookie })).json());
    expect(list.collections).toEqual([
      expect.objectContaining({ id: reading.id, notForPublication: true }),
    ]);

    // A name another Collection has is refused.
    await create(cookie, "Other");
    expect(
      (
        await call(`/collections/${reading.id}`, {
          method: "PATCH",
          cookie,
          ...json({ name: "other" }),
        })
      ).status,
    ).toBe(409);

    // Delete: the Collection goes, its items stay, and they are no longer in it.
    expect((await call(`/collections/${reading.id}`, { method: "DELETE", cookie })).status).toBe(
      204,
    );
    expect((await call(`/collections/${reading.id}`, { cookie })).status).toBe(404);
    const memberships = ItemCollections.parse(
      await (await call(`/items/${b}/collections`, { cookie })).json(),
    );
    expect(memberships.collectionIds).toEqual([]);
    expect((await call(`/items/${b}`, { cookie })).status).toBe(200);
  });

  it("marks an item not for publication", async () => {
    const { cookie } = await createUser();
    const a = await save(cookie, "https://example.com/a");
    const response = await call(`/items/${a}`, {
      method: "PATCH",
      cookie,
      ...json({ notForPublication: true }),
    });
    expect(await response.json()).toMatchObject({ notForPublication: true });
    expect(await (await call(`/items/${a}`, { cookie })).json()).toMatchObject({
      notForPublication: true,
    });
  });

  it("keeps other users out", async () => {
    const alice = await createUser("Alice");
    const bob = await createUser("Bob");
    const collection = await create(alice.cookie, "Private");
    const bobsItem = await save(bob.cookie, "https://example.com/b");
    expect((await call(`/collections/${collection.id}`, { cookie: bob.cookie })).status).toBe(404);
    expect(
      (
        await call(`/collections/${collection.id}/items`, {
          method: "POST",
          cookie: bob.cookie,
          ...json({ itemId: bobsItem }),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call(`/collections/${collection.id}`, {
          method: "PATCH",
          cookie: bob.cookie,
          ...json({ notForPublication: true }),
        })
      ).status,
    ).toBe(404);
    expect(
      (await call(`/collections/${collection.id}`, { method: "DELETE", cookie: bob.cookie }))
        .status,
    ).toBe(404);
  });
});
