import type { Item } from "@library/schema";
import { useCallback, useEffect, useState } from "react";
import type { Api } from "./api";
import { ItemRow } from "./ItemRow";

/**
 * Deleted items (decision 197): restore one, or delete it permanently, which also removes its
 * stored copy. Permanent deletion asks once more before it happens.
 */
export function DeletedPage({ api }: { api: Api }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const run = useCallback(async (action: () => Promise<unknown>) => {
    try {
      setError(null);
      await action();
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void run(async () => setItems((await api.listItems({ view: "deleted", limit: 200 })).items));
  }, [api, run]);

  const drop = (ids: string[]) =>
    setItems((shown) => shown?.filter((i) => !ids.includes(i.id)) ?? null);

  const restore = (item: Item) =>
    run(async () => {
      await api.restoreItem(item.id);
      drop([item.id]);
    });

  const purge = (ids: string[]) =>
    run(async () => {
      for (const id of ids) {
        await api.deleteItemPermanently(id);
        drop([id]);
      }
      setConfirming(null);
    });

  return (
    <div>
      <h1>Deleted</h1>
      <p>
        <small>
          Deleted items are out of the library, search and the agents' reach. Restore one to bring
          it back with its highlights and notes, or delete it permanently.
        </small>
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {items === null ? <p>Loading…</p> : null}
      {items?.length === 0 ? <p>Nothing deleted.</p> : null}
      {items && items.length > 1 ? (
        <p>
          {confirming === "all" ? (
            <>
              Delete all {items.length} permanently?{" "}
              <button
                type="button"
                className="danger"
                onClick={() => void purge(items.map((i) => i.id))}
              >
                Yes, delete all
              </button>{" "}
              <button type="button" onClick={() => setConfirming(null)}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirming("all")}>
              Empty Deleted
            </button>
          )}
        </p>
      ) : null}
      <ul aria-label="Deleted items" className="cards">
        {items?.map((item) => (
          <li key={item.id}>
            <ItemRow item={item} link={false} />
            <p className="row-actions">
              <button type="button" onClick={() => void restore(item)}>
                Restore
              </button>{" "}
              {confirming === item.id ? (
                <>
                  <button type="button" className="danger" onClick={() => void purge([item.id])}>
                    Yes, delete permanently
                  </button>{" "}
                  <button type="button" onClick={() => setConfirming(null)}>
                    Cancel
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => setConfirming(item.id)}>
                  Delete permanently
                </button>
              )}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
