import type { ConnectorInfo, Entry, Source } from "@library/schema";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { Api } from "./api";

const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

function sourceName(source: Source): string {
  return source.title ?? source.address;
}

function statusLine(source: Source): string {
  if (source.status === "pending") return "Checking for the first time…";
  if (source.status === "failing") return `Not working: ${source.error ?? "unknown error"}`;
  return `${source.unreadCount} unread`;
}

/**
 * Periodicals: subscriptions and their entries. Entries are not items; saving one adds it to the
 * library. The subscription form is built from the connector's description, so a new kind of
 * source needs no change here.
 */
export function PeriodicalsPage({ api }: { api: Api }) {
  const [connectors, setConnectors] = useState<ConnectorInfo[]>([]);
  const [kind, setKind] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [sources, setSources] = useState<Source[] | null>(null);
  const [filter, setFilter] = useState("");
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSources = useCallback(
    () => api.sources().then((list) => setSources(list.sources)),
    [api],
  );
  const loadEntries = useCallback(
    async (before?: string) => {
      const page = await api.entries({
        ...(filter ? { source: filter } : {}),
        ...(before ? { before } : {}),
      });
      setEntries((shown) => (before && shown ? [...shown, ...page.entries] : page.entries));
      setNext(page.next);
    },
    [api, filter],
  );

  const run = useCallback(async (action: () => Promise<unknown>) => {
    try {
      setError(null);
      await action();
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void run(async () => {
      const list = await api.connectors();
      setConnectors(list.connectors);
      setKind((current) => current || (list.connectors[0]?.kind ?? ""));
    });
    void run(loadSources);
  }, [api, run, loadSources]);
  useEffect(() => {
    void run(() => loadEntries());
  }, [run, loadEntries]);

  const connector = connectors.find((c) => c.kind === kind);

  async function subscribe(event: FormEvent) {
    event.preventDefault();
    if (!connector) return;
    await run(async () => {
      await api.subscribe(connector.kind, values);
      setValues({});
      await loadSources();
    });
  }

  async function save(entry: Entry) {
    await run(async () => {
      const saved = await api.saveEntry(entry.id);
      setEntries((shown) => shown?.map((e) => (e.id === entry.id ? saved.entry : e)) ?? null);
      await loadSources();
    });
  }

  const byId = new Map((sources ?? []).map((s) => [s.id, s]));

  return (
    <section>
      <h1>Periodicals</h1>
      {error && <p role="alert">{error}</p>}

      <h2>Subscribe</h2>
      {connector ? (
        <form
          onSubmit={subscribe}
          aria-label="Subscribe"
          style={{ display: "grid", gap: "0.5rem" }}
        >
          {connectors.length > 1 && (
            <label>
              Kind{" "}
              <select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value);
                  setValues({});
                }}
              >
                {connectors.map((c) => (
                  <option key={c.kind} value={c.kind}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <small>{connector.description}</small>
          {connector.fields.map((field) => (
            <label key={field.name} style={{ display: "grid" }}>
              {field.label}
              <input
                type="text"
                inputMode={field.type === "url" ? "url" : "text"}
                required={field.required}
                placeholder={field.placeholder}
                value={values[field.name] ?? ""}
                onChange={(e) => setValues({ ...values, [field.name]: e.target.value })}
              />
              {field.help && <small>{field.help}</small>}
            </label>
          ))}
          <button type="submit">Subscribe</button>
        </form>
      ) : (
        <p>Loading…</p>
      )}

      <h2>Subscriptions</h2>
      {sources === null ? (
        <p>Loading…</p>
      ) : sources.length === 0 ? (
        <p>No subscriptions yet.</p>
      ) : (
        <ul aria-label="Subscriptions" style={{ listStyle: "none", padding: 0 }}>
          {sources.map((source) => (
            <li key={source.id} style={{ padding: "0.4rem 0", borderBottom: "1px solid #ddd" }}>
              <strong>{sourceName(source)}</strong>
              <br />
              <small data-testid="source-status">{statusLine(source)}</small>
              <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.25rem" }}>
                <button
                  type="button"
                  aria-pressed={filter === source.id}
                  onClick={() => setFilter(filter === source.id ? "" : source.id)}
                >
                  {filter === source.id ? "Show all entries" : "Only this one"}
                </button>
                <button type="button" onClick={() => void run(() => api.checkSource(source.id))}>
                  Check now
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void run(async () => {
                      await api.unsubscribe(source.id);
                      if (filter === source.id) setFilter("");
                      await loadSources();
                      await loadEntries();
                    })
                  }
                >
                  Unsubscribe
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <h2>Entries</h2>
      {entries === null ? (
        <p>Loading…</p>
      ) : entries.length === 0 ? (
        <p>
          No entries. New ones arrive as subscriptions are checked; unread ones leave after 30 days.
        </p>
      ) : (
        <ul aria-label="Entries" style={{ listStyle: "none", padding: 0 }}>
          {entries.map((entry) => {
            const source = byId.get(entry.sourceId);
            return (
              <li key={entry.id} style={{ padding: "0.5rem 0", borderBottom: "1px solid #ddd" }}>
                <a href={entry.url} target="_blank" rel="noopener noreferrer">
                  {entry.title ?? entry.url}
                </a>
                <br />
                <small>
                  {[
                    source && sourceName(source),
                    entry.author,
                    entry.publishedAt !== null && DATE.format(entry.publishedAt),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
                {entry.summary && <p style={{ margin: "0.25rem 0" }}>{entry.summary}</p>}
                {entry.state === "saved" && entry.itemId ? (
                  <small data-testid="entry-saved">
                    Saved ·{" "}
                    <a href={`/items/${encodeURIComponent(entry.itemId)}`}>Open in the library</a>
                  </small>
                ) : (
                  <button type="button" onClick={() => void save(entry)}>
                    Save
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {next && (
        <button type="button" onClick={() => void run(() => loadEntries(next))}>
          More entries
        </button>
      )}
    </section>
  );
}
