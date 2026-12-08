import type { Collection, CollectionDetail } from "@library/schema";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { Api } from "./api";
import { ItemRow } from "./ItemRow";

/** Every Collection, most recently used first, and a form to create one. */
export function CollectionsPage({ api }: { api: Api }) {
  const [collections, setCollections] = useState<Collection[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(
    () =>
      api.listCollections().then(
        (list) => setCollections(list.collections),
        (e: Error) => setError(e.message),
      ),
    [api],
  );
  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    try {
      await api.createCollection(name.trim());
      setName("");
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section>
      <h1>Collections</h1>
      <form onSubmit={create} style={{ display: "flex", gap: "0.5rem" }}>
        <input
          aria-label="New Collection name"
          placeholder="New Collection"
          value={name}
          onChange={(e) => setName(e.target.value)}
          style={{ flex: 1 }}
        />
        <button type="submit">Create</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {collections === null ? (
        <p>Loading…</p>
      ) : collections.length === 0 ? (
        <p>No Collections yet.</p>
      ) : (
        <ul aria-label="Collections" style={{ listStyle: "none", padding: 0 }}>
          {collections.map((c) => (
            <li key={c.id} style={{ padding: "0.4rem 0" }}>
              <a href={`/collections/${encodeURIComponent(c.id)}`}>{c.name}</a>
              {c.notForPublication && (
                <small data-testid="not-for-publication"> · Not for publication</small>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** One Collection: its items, renaming, the "not for publication" switch and removal. */
export function CollectionPage({ api, collectionId }: { api: Api; collectionId: string }) {
  const [detail, setDetail] = useState<CollectionDetail | null>(null);
  const [name, setName] = useState("");
  const [removed, setRemoved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(
    () =>
      api.getCollection(collectionId).then(
        (loaded) => {
          setDetail(loaded);
          setName(loaded.collection.name);
        },
        (e: Error) => setError(e.message),
      ),
    [api, collectionId],
  );
  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function act(action: () => Promise<unknown>) {
    try {
      setError(null);
      await action();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (removed)
    return (
      <p>
        Collection removed. Its items are still in the library.{" "}
        <a href="/collections">All Collections</a>
      </p>
    );
  return (
    <section>
      <p>
        <a href="/collections">← Collections</a>
      </p>
      {error && <p role="alert">{error}</p>}
      {!detail ? (
        !error && <p>Loading…</p>
      ) : (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim() && name.trim() !== detail.collection.name)
                void act(() => api.updateCollection(collectionId, { name: name.trim() }));
            }}
            style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}
          >
            <input
              aria-label="Collection name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              style={{ fontSize: "1.4rem", flex: 1 }}
            />
            <button type="submit">Rename</button>
          </form>
          <label style={{ display: "block", margin: "0.5rem 0" }}>
            <input
              type="checkbox"
              checked={detail.collection.notForPublication}
              onChange={(e) =>
                void act(() =>
                  api.updateCollection(collectionId, { notForPublication: e.target.checked }),
                )
              }
            />{" "}
            Not for publication (the Publicist never uses these items)
          </label>
          <button
            type="button"
            onClick={async () => {
              try {
                await api.deleteCollection(collectionId);
                setRemoved(true);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Remove Collection
          </button>
          {detail.items.length === 0 ? (
            <p>No items in this Collection yet.</p>
          ) : (
            <ul aria-label="Items in Collection" style={{ listStyle: "none", padding: 0 }}>
              {detail.items.map((item) => (
                <li key={item.id} style={{ padding: "0.5rem 0", borderBottom: "1px solid #ddd" }}>
                  <ItemRow item={item} />
                  <button
                    type="button"
                    onClick={() => void act(() => api.removeFromCollection(collectionId, item.id))}
                  >
                    Remove from Collection
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
