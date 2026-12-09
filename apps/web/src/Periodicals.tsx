import type { ConnectorInfo, Entry, Source } from "@library/schema";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type { Api } from "./api";
import { Dialog, Empty, Failure, Loading, Menu, PageHeader } from "./Layout";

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
/** How often the page looks again while a new source is being checked for the first time. */
export const CHECK_POLL_MS = 3000;
/** How long the page keeps looking while a check is still pending. */
export const CHECK_POLL_LIMIT_MS = 2 * 60_000;

export function PeriodicalsPage({ api }: { api: Api }) {
  const [connectors, setConnectors] = useState<ConnectorInfo[]>([]);
  const [kind, setKind] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [sources, setSources] = useState<Source[] | null>(null);
  const [filter, setFilter] = useState("");
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [subscribing, setSubscribing] = useState(false);
  // Loading the entries (first, or for a new filter) fails on its own, with its own Try again.
  const [entriesError, setEntriesError] = useState<string | null>(null);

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
  // A new filter starts the list again, so a failure shows in place of the entries.
  const firstEntries = useCallback(async () => {
    setEntriesError(null);
    setEntries(null);
    try {
      await loadEntries();
    } catch (e) {
      setEntriesError((e as Error).message);
    }
  }, [loadEntries]);
  useEffect(() => {
    void firstEntries();
  }, [firstEntries]);

  // A source being checked for the first time fills in on its own: look again until it is done
  // (acceptance round 1: a new subscription showed nothing until a reload).
  const checking = sources?.some((s) => s.status === "pending") ?? false;
  useEffect(() => {
    if (!checking) return;
    const started = Date.now();
    const timer = setInterval(() => {
      // A check that never finishes stops being watched after a while; a reload looks again.
      if (Date.now() - started > CHECK_POLL_LIMIT_MS) return clearInterval(timer);
      void loadSources().catch(() => {});
    }, CHECK_POLL_MS);
    return () => clearInterval(timer);
  }, [checking, loadSources]);
  // The entries reload once, when the last check finishes, not on every look.
  const wasChecking = useRef(false);
  useEffect(() => {
    if (wasChecking.current && !checking) void loadEntries().catch(() => {});
    wasChecking.current = checking;
  }, [checking, loadEntries]);

  const connector = connectors.find((c) => c.kind === kind);

  async function subscribe(event: FormEvent) {
    event.preventDefault();
    if (!connector) return;
    await run(async () => {
      await api.subscribe(connector.kind, values);
      setValues({});
      setSubscribing(false);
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

  const subscribeForm = connector ? (
    <form onSubmit={subscribe} aria-label="Subscribe" className="stack-form">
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
        <label key={field.name}>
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
      {error && <p role="alert">{error}</p>}
      <div className="page-actions">
        <button type="submit" className="primary">
          Subscribe
        </button>
      </div>
    </form>
  ) : (
    <Loading rows={2} />
  );

  // Two panes, Feedbin's way (milestone 15): sources on the left, entries as quiet rows on the
  // right; on a phone the sources are a row of chips above the entries.
  return (
    <section className="periodicals">
      <PageHeader title="Periodicals">
        <button
          type="button"
          className="primary"
          onClick={() => {
            setError(null);
            setSubscribing(true);
          }}
        >
          Subscribe…
        </button>
      </PageHeader>
      {error && !subscribing && <p role="alert">{error}</p>}
      {subscribing ? (
        <Dialog
          title="Subscribe"
          onClose={() => {
            setError(null);
            setSubscribing(false);
          }}
        >
          {subscribeForm}
        </Dialog>
      ) : null}

      <div className="feed-panes">
        <nav className="feed-sources" aria-label="Sources">
          {sources === null ? (
            <Loading rows={3} label="Loading subscriptions…" />
          ) : sources.length === 0 ? (
            <p className="muted">No subscriptions yet.</p>
          ) : (
            <ul aria-label="Subscriptions" className="source-list">
              <li className={filter ? undefined : "current"}>
                <button
                  type="button"
                  className="source-pick"
                  aria-pressed={!filter}
                  onClick={() => setFilter("")}
                >
                  <span className="source-name">All entries</span>
                  <span className="count">{sources.reduce((n, s) => n + s.unreadCount, 0)}</span>
                </button>
              </li>
              {sources.map((source) => (
                <li key={source.id} className={filter === source.id ? "current" : undefined}>
                  <button
                    type="button"
                    className="source-pick"
                    aria-pressed={filter === source.id}
                    title={statusLine(source)}
                    onClick={() => setFilter(filter === source.id ? "" : source.id)}
                  >
                    {source.status === "failing" ? (
                      <span className="status-dot failing">
                        <span className="visually-hidden">Not working: </span>
                      </span>
                    ) : null}
                    <span className="source-name">{sourceName(source)}</span>
                    {source.unreadCount > 0 ? (
                      <span className="count chip-count" aria-hidden="true">
                        {source.unreadCount}
                      </span>
                    ) : null}
                    <small data-testid="source-status" className="source-status">
                      {statusLine(source)}
                    </small>
                  </button>
                  <Menu label={`More for ${sourceName(source)}`}>
                    {source.status === "failing" ? (
                      <p className="menu-note">{statusLine(source)}</p>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void run(() => api.checkSource(source.id))}
                    >
                      Check now
                    </button>
                    <button
                      type="button"
                      className="danger"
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
                  </Menu>
                </li>
              ))}
            </ul>
          )}
        </nav>

        <div className="feed-entries">
          {entries === null ? (
            entriesError ? (
              <Failure message={entriesError} onRetry={() => void firstEntries()} />
            ) : (
              <Loading rows={6} />
            )
          ) : entries.length === 0 && filter ? (
            <Empty>
              No entries from this source yet. New ones appear here after its next check.
            </Empty>
          ) : entries.length === 0 ? (
            <Empty
              action={
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setSubscribing(true);
                  }}
                >
                  Subscribe…
                </button>
              }
            >
              No entries. Subscribe to feeds and sites: the Librarian reads every entry and promotes
              its picks to Acquisitions, and you can save anything yourself. Unread entries leave
              after 30 days.
            </Empty>
          ) : (
            <ul aria-label="Entries" className="cards entry-rows">
              {entries.map((entry) => {
                const source = byId.get(entry.sourceId);
                return (
                  <li key={entry.id} className="entry-row">
                    <div className="grow">
                      <small className="meta">
                        {[
                          source && sourceName(source),
                          // A one-person site names its author as the source: say it once.
                          entry.author !== (source && sourceName(source)) && entry.author,
                          entry.publishedAt !== null && DATE.format(entry.publishedAt),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                      <a
                        className="item-title"
                        href={entry.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {entry.title ?? entry.url}
                      </a>
                      {entry.summary && <p className="summary">{entry.summary}</p>}
                    </div>
                    {entry.state === "saved" && entry.itemId ? (
                      <small data-testid="entry-saved" className="entry-saved">
                        Saved ·{" "}
                        <a href={`/items/${encodeURIComponent(entry.itemId)}`}>
                          Open in the library
                        </a>
                      </small>
                    ) : (
                      <button type="button" className="small" onClick={() => void save(entry)}>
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
        </div>
      </div>
    </section>
  );
}
