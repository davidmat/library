import type {
  CollectionList,
  ItemType,
  SearchKind,
  SearchResponse,
  TopicList,
} from "@library/schema";
import { useEffect, useState } from "react";
import type { Api } from "./api";
import { Empty, PageHeader } from "./Layout";
import { TYPE_LABEL } from "./Library";

/** Quiet time after typing before searching. */
export const SEARCH_DEBOUNCE_MS = 250;

const KIND_LABEL: Record<SearchKind, string> = {
  item: "Item",
  highlight: "Highlight",
  note: "Note",
  page: "Encyclopedia page",
};

export function hrefFor(result: { kind: SearchKind; id: string; itemId: string | null }): string {
  if (result.kind === "page") return `/encyclopedia/${encodeURIComponent(result.id)}`;
  // A note on a page (the owner's own) has no item: it opens the Encyclopedia.
  if (result.kind === "note" && !result.itemId) return "/encyclopedia";
  return `/items/${encodeURIComponent(result.itemId ?? result.id)}`;
}

/** One search box over items, highlights, notes and Encyclopedia pages, with filters. */
export function Search({ api }: { api: Api }) {
  const [q, setQ] = useState("");
  const [type, setType] = useState<ItemType | "">("");
  const [topic, setTopic] = useState("");
  const [collection, setCollection] = useState("");
  const [kind, setKind] = useState<SearchKind | "">("");
  const [topics, setTopics] = useState<TopicList["topics"]>([]);
  const [collections, setCollections] = useState<CollectionList["collections"]>([]);
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.topics().then(
      (list) => setTopics(list.topics),
      () => {},
    );
    api.listCollections().then(
      (list) => setCollections(list.collections),
      () => {},
    );
  }, [api]);

  useEffect(() => {
    if (!q.trim()) {
      setResponse(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .search({
          q,
          ...(type ? { type } : {}),
          ...(topic ? { topic } : {}),
          ...(collection ? { collection } : {}),
          ...(kind ? { kind } : {}),
        })
        .then((found) => {
          if (!cancelled) {
            setResponse(found);
            setError(null);
          }
        })
        .catch((e: Error) => !cancelled && setError(e.message));
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [api, q, type, topic, collection, kind]);

  return (
    <section>
      <PageHeader title="Search" />
      <input
        type="search"
        aria-label="Search the library"
        placeholder="Search items, highlights, notes and concept pages"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        className="search-box"
      />
      <div className="filters">
        <select
          aria-label="Kind"
          value={kind}
          onChange={(e) => setKind(e.target.value as SearchKind | "")}
        >
          <option value="">Everything</option>
          {Object.entries(KIND_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}s
            </option>
          ))}
        </select>
        <select
          aria-label="Type"
          value={type}
          onChange={(e) => setType(e.target.value as ItemType | "")}
        >
          <option value="">Any type</option>
          {Object.entries(TYPE_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select aria-label="Topic" value={topic} onChange={(e) => setTopic(e.target.value)}>
          <option value="">Any Topic</option>
          {topics.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Collection"
          value={collection}
          onChange={(e) => setCollection(e.target.value)}
        >
          <option value="">Any Collection</option>
          {collections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      {error && <p role="alert">{error}</p>}
      {response && !response.meaning && (
        <p>
          <small>
            Meaning-based search is paused while the monthly model budget is used up; keyword
            matches only.
          </small>
        </p>
      )}
      {response &&
        (response.results.length === 0 ? (
          <Empty>No matches. Try fewer words, or ask the Librarian on the Bulletin.</Empty>
        ) : (
          <ol aria-label="Search results" className="cards">
            {response.results.map((result) => (
              <li key={`${result.kind}:${result.id}`}>
                <div className="card-head">
                  <span className="chip">{KIND_LABEL[result.kind]}</span>
                </div>
                <div className="item-row" style={{ marginTop: 6 }}>
                  <a className="item-title" href={hrefFor(result)}>
                    {result.title ?? "(untitled)"}
                  </a>
                </div>
                {result.snippet && <p className="prose">{result.snippet}</p>}
                <small data-testid="matched-by">
                  {result.matchedBy
                    .map((m) => (m === "keyword" ? "keyword" : "meaning"))
                    .join(" and ")}{" "}
                  match
                </small>
              </li>
            ))}
          </ol>
        ))}
    </section>
  );
}
