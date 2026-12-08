import type { Collection, Item, ItemEnrichment, Link } from "@library/schema";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { Api } from "./api";

/** How often the page checks for enrichment while it is still running. */
export const ENRICHMENT_POLL_MS = 3000;

/**
 * What the system and the owner add to an item: summary, key points, "why this matters to you",
 * tags and Topics; the queue, publication and processing switches; Collections; typed links.
 */
export function ItemDetails({
  api,
  item,
  onItem,
}: {
  api: Api;
  item: Item;
  onItem: (item: Item) => void;
}) {
  const [enrichment, setEnrichment] = useState<ItemEnrichment | null>(null);
  const [links, setLinks] = useState<Link[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [suggested, setSuggested] = useState<string[]>([]);
  const [memberOf, setMemberOf] = useState<string[]>([]);
  const [newCollection, setNewCollection] = useState("");
  const [error, setError] = useState<string | null>(null);
  const fail = useCallback((e: unknown) => setError((e as Error).message), []);

  const pending = item.enrichment === "pending" || item.enrichment === "running";
  useEffect(() => {
    api.getEnrichment(item.id).then(setEnrichment, fail);
    api.itemLinks(item.id).then((list) => setLinks(list.links), fail);
    if (!pending) return;
    const timer = setInterval(() => {
      api.getItem(item.id).then((latest) => {
        if (latest.enrichment !== item.enrichment) onItem(latest);
      }, fail);
    }, ENRICHMENT_POLL_MS);
    return () => clearInterval(timer);
  }, [api, item.id, item.enrichment, pending, onItem, fail]);

  useEffect(() => {
    api.listCollections(item.id).then((list) => {
      // Suggested Collections come first (decision 200).
      const suggested = list.suggested ?? [];
      setSuggested(suggested);
      setCollections(
        [...list.collections].sort(
          (a, b) =>
            (suggested.includes(b.id) ? 1 : 0) - (suggested.includes(a.id) ? 1 : 0) ||
            suggested.indexOf(a.id) - suggested.indexOf(b.id),
        ),
      );
    }, fail);
    api.itemCollections(item.id).then(setMemberOf, fail);
  }, [api, item.id, fail]);

  async function setFlag(update: Parameters<Api["updateItem"]>[1]) {
    try {
      onItem(await api.updateItem(item.id, update));
    } catch (e) {
      fail(e);
    }
  }

  async function toggleCollection(id: string) {
    const next = memberOf.includes(id) ? memberOf.filter((c) => c !== id) : [...memberOf, id];
    try {
      setMemberOf(await api.setItemCollections(item.id, next));
    } catch (e) {
      fail(e);
    }
  }

  async function addCollection(event: FormEvent) {
    event.preventDefault();
    if (!newCollection.trim()) return;
    try {
      const created = await api.createCollection(newCollection.trim());
      setCollections((list) => [created, ...list.filter((c) => c.id !== created.id)]);
      setMemberOf(await api.setItemCollections(item.id, [...new Set([...memberOf, created.id])]));
      setNewCollection("");
    } catch (e) {
      fail(e);
    }
  }

  async function dismiss(link: Link) {
    try {
      await api.dismissLink(link.id);
      setLinks((list) => list.filter((l) => l.id !== link.id));
    } catch (e) {
      fail(e);
    }
  }

  return (
    <section aria-label="About this item" style={{ margin: "1rem 0 2rem" }}>
      {error && <p role="alert">{error}</p>}
      {pending && <p>Summarising and organising…</p>}
      {enrichment?.summary && (
        <section aria-label="Summary">
          <p>{enrichment.summary}</p>
          {enrichment.keyPoints.length > 0 && (
            <ul aria-label="Key points">
              {enrichment.keyPoints.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          )}
          {enrichment.whyItMatters && (
            <p>
              <strong>Why this matters to you:</strong> {enrichment.whyItMatters}
            </p>
          )}
        </section>
      )}
      {enrichment && (enrichment.topics.length > 0 || enrichment.tags.length > 0) && (
        <p>
          {enrichment.topics.map((t) => (
            <a
              key={t.id}
              href={`/topics/${encodeURIComponent(t.id)}`}
              style={{ marginRight: "0.5rem" }}
            >
              {t.name}
            </a>
          ))}
          <small data-testid="tags">{enrichment.tags.map((t) => `#${t.name}`).join(" ")}</small>
        </p>
      )}

      <fieldset className="plain" style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
        <label>
          <input
            type="checkbox"
            checked={item.queued}
            onChange={(e) => void setFlag({ queued: e.target.checked })}
          />{" "}
          In the queue
        </label>
        <label>
          <input
            type="checkbox"
            checked={item.notForPublication}
            onChange={(e) => void setFlag({ notForPublication: e.target.checked })}
          />{" "}
          Not for publication
        </label>
        <label>
          <input
            type="checkbox"
            checked={item.doNotProcess}
            onChange={(e) => void setFlag({ doNotProcess: e.target.checked })}
          />{" "}
          Do not process
        </label>
      </fieldset>

      <fieldset className="plain" style={{ margin: "0.75rem 0" }}>
        <legend>Collections</legend>
        {collections.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={memberOf.includes(c.id)}
            onClick={() => void toggleCollection(c.id)}
            style={{
              marginRight: "0.4rem",
              fontWeight: memberOf.includes(c.id) ? "bold" : "normal",
            }}
          >
            {c.name}
            {suggested.includes(c.id) && !memberOf.includes(c.id) ? (
              <small className="suggested"> · suggested</small>
            ) : null}
          </button>
        ))}
        <form onSubmit={addCollection} style={{ display: "inline" }}>
          <input
            aria-label="Add to a new Collection"
            placeholder="New Collection"
            value={newCollection}
            onChange={(e) => setNewCollection(e.target.value)}
          />
        </form>
      </fieldset>

      {links.length > 0 && (
        <section aria-label="Links">
          <h2>Links</h2>
          <ul className="cards">
            {links.map((link) => {
              const other = link.source.itemId === item.id ? link.target : link.source;
              const href =
                other.type === "concept_page"
                  ? `/concepts/${encodeURIComponent(other.id)}`
                  : `/items/${encodeURIComponent(other.itemId ?? other.id)}`;
              return (
                <li key={link.id} style={{ marginBottom: "0.75rem" }}>
                  <div>
                    <em>
                      {other === link.source && link.relation.key === "links_to"
                        ? "linked from"
                        : link.relation.name}
                    </em>{" "}
                    <a href={href}>{other.title ?? "Untitled"}</a>
                  </div>
                  <div>{link.explanation}</div>
                  <small>
                    {[link.evidence.source, link.evidence.target]
                      .filter(Boolean)
                      .map((quote) => `“${quote}”`)
                      .join(" · ")}
                  </small>{" "}
                  <button type="button" onClick={() => void dismiss(link)}>
                    Dismiss
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </section>
  );
}
