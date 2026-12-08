import type { Item, Me, Shelf, ShelfCounts, UpNextEntry } from "@library/schema";
import { useCallback, useEffect, useState } from "react";
import type { Api } from "./api";
import { DropZone } from "./DropZone";
import { Empty, PageHeader } from "./Layout";

const STATUS_LABEL: Record<Item["status"], string> = {
  queued: "Saving…",
  extracting: "Extracting…",
  ready: "Ready",
  failed: "Failed",
};

export const TYPE_LABEL: Record<Item["type"], string> = {
  article: "Article",
  video: "Video",
  audio: "Audio",
  tweet: "Thread",
  pdf: "PDF",
  epub: "EPUB",
  repo: "Repository",
  tool: "Tool",
};

export const SHELF_LABEL: Record<Shelf, string> = {
  reading: "Reading",
  reference: "Reference",
  done: "Done",
  stacks: "Stacks",
};

/** The Library's views, as tabs: a shelf each except Done, and All, which includes Done. */
export type LibraryView = "reading" | "reference" | "stacks" | "all";
const VIEWS: { view: LibraryView; label: string; lede: string }[] = [
  { view: "reading", label: "Reading", lede: "What you mean to read, watch or listen to." },
  {
    view: "reference",
    label: "Reference",
    lede: "Repos, tools and pages you use rather than read.",
  },
  {
    view: "stacks",
    label: "Stacks",
    lede: "What you archived or left untouched for 30 days. Kept and searchable.",
  },
  { view: "all", label: "All", lede: "Everything, finished items included." },
];

/** The view a Library address asks for: `?shelf=` names it, Reading by default. */
export function viewFrom(search: string): LibraryView {
  const shelf = new URLSearchParams(search).get("shelf");
  return VIEWS.some((v) => v.view === shelf) ? (shelf as LibraryView) : "reading";
}

const viewHref = (view: LibraryView) => (view === "reading" ? "/" : `/?shelf=${view}`);

/** How often the list refreshes while any item is still being processed. */
export const POLL_MS = 2000;
/** Items fetched per page. */
export const PAGE_SIZE = 50;

/** The move each row and the reader offer, by the shelf an item is on. */
export function movesFor(shelf: Shelf): { to: Shelf; label: string }[] {
  switch (shelf) {
    case "reading":
      return [
        { to: "done", label: "Done" },
        { to: "stacks", label: "Archive" },
        { to: "reference", label: "Keep as reference" },
      ];
    case "reference":
      return [
        { to: "reading", label: "Move to Reading" },
        { to: "stacks", label: "Archive" },
      ];
    case "stacks":
    case "done":
      return [{ to: "reading", label: "Move to Reading" }];
  }
}

const MOVED: Record<Shelf, string> = {
  done: "Marked “%” Done.",
  stacks: "Archived “%” to the Stacks.",
  reference: "Kept “%” as reference.",
  reading: "Moved “%” to Reading.",
};

/** A thin bar of how far the owner is through an item; "Finished?" once at the end. */
export function ProgressBar({ item }: { item: Item }) {
  if (item.status !== "ready") return null;
  const percent = Math.round(item.readingFraction * 100);
  return (
    <span className="progress">
      <span
        className="progress-bar"
        role="progressbar"
        aria-label={`${percent}% through`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <span style={{ width: `${percent}%` }} />
      </span>
      {item.progress === "finished" && item.shelf !== "done" ? (
        <small className="finished">Finished?</small>
      ) : null}
    </span>
  );
}

/** Up next: the Librarian's five from the Reading shelf, each with its reason. */
function UpNextBlock({ entries }: { entries: UpNextEntry[] }) {
  if (!entries.length) return null;
  return (
    <section className="up-next split-side" aria-label="Up next">
      <h2>Up next</h2>
      <ol className="cards compact">
        {entries.map(({ item, reason, rank }) => (
          <li key={item.id}>
            <span className="rank">{rank}</span>
            <div className="grow item-row">
              <a className="item-title" href={`/items/${encodeURIComponent(item.id)}`}>
                {item.title ?? item.url}
              </a>
              <small className="meta">{reason}</small>
              <ProgressBar item={item} />
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * The signed-in home page: the Library, with a tab per view (Reading, Reference, Stacks, All),
 * newest save first, and Up next beside Reading. Rows carry their progress and the owner's moves.
 * Links and files dropped anywhere on the page are saved.
 */
export function Library({
  api,
  view = viewFrom(typeof window === "undefined" ? "" : window.location.search),
}: {
  api: Api;
  me?: Me;
  onSignOut?: () => void;
  view?: LibraryView;
}) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [counts, setCounts] = useState<ShelfCounts | null>(null);
  const [upNext, setUpNext] = useState<UpNextEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; undo: () => Promise<void> } | null>(null);

  const refresh = useCallback(async () => {
    try {
      // Refresh everything on screen in one request, so polling keeps pages already loaded.
      const [page, shelfCounts, ranked] = await Promise.all([
        api.listItems({ limit: shown, ...(view === "all" ? {} : { shelf: view }) }),
        api.shelves(),
        view === "reading" ? api.upNext() : Promise.resolve({ entries: [] }),
      ]);
      setItems(page.items);
      setNext(page.next);
      setCounts(shelfCounts);
      setUpNext(ranked.entries);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [api, shown, view]);

  useEffect(() => {
    void refresh();
    // A link saved from the Add dialog shows up here at once.
    const onSaved = () => void refresh();
    window.addEventListener("library:saved", onSaved);
    return () => window.removeEventListener("library:saved", onSaved);
  }, [refresh]);

  const processing =
    items?.some((item) => item.status === "queued" || item.status === "extracting") ?? false;
  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [processing, refresh]);

  async function act(action: () => Promise<void>) {
    setError(null);
    try {
      await action();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const move = (item: Item, to: Shelf) =>
    act(async () => {
      const from = item.shelf;
      await api.moveToShelf(item.id, to);
      setNotice({
        text: MOVED[to].replace("%", item.title ?? item.url),
        undo: async () => {
          await api.moveToShelf(item.id, from);
        },
      });
    });

  const remove = (item: Item) =>
    act(async () => {
      await api.deleteItem(item.id);
      setNotice({
        text: `Deleted “${item.title ?? item.url}”.`,
        undo: async () => {
          await api.restoreItem(item.id);
        },
      });
    });

  const current = VIEWS.find((v) => v.view === view) ?? VIEWS[0];
  return (
    <DropZone api={api} onSaved={() => void refresh()}>
      <section>
        <PageHeader title="Library" lede={current?.lede} />
        <nav className="view-tabs" aria-label="Library views">
          {VIEWS.map((v) => (
            <a
              key={v.view}
              href={viewHref(v.view)}
              aria-current={v.view === view ? "page" : undefined}
            >
              {v.label}
              {counts ? <span className="count"> {counts[v.view]}</span> : null}
            </a>
          ))}
        </nav>
        {error && <p role="alert">{error}</p>}
        {notice && (
          <p className="undo-notice" role="status">
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() =>
                void act(async () => {
                  await notice.undo();
                  setNotice(null);
                })
              }
            >
              Undo
            </button>
          </p>
        )}
        <div className={view === "reading" && upNext.length ? "split" : undefined}>
          <div>
            {items === null ? (
              <p>Loading…</p>
            ) : items.length === 0 ? (
              <Empty>
                {view === "reading"
                  ? "Nothing to read. Add a link or a file, drop one here, or use the browser extension."
                  : view === "stacks"
                    ? "Nothing in the Stacks."
                    : view === "reference"
                      ? "No reference items. Repos and tools you save go here."
                      : "Nothing saved yet. Add a link or a file, or drop one here."}
              </Empty>
            ) : (
              <ul aria-label="Saved items" className="cards">
                {items.map((item) => (
                  <li key={item.id} className="card-row">
                    <div className="grow item-row">
                      <a className="item-title" href={`/items/${encodeURIComponent(item.id)}`}>
                        {item.title ?? item.url}
                      </a>
                      <small className="meta">
                        {item.url.startsWith("upload:") ? (
                          "Uploaded file"
                        ) : (
                          <a href={item.url} rel="noopener noreferrer">
                            {item.site}
                          </a>
                        )}
                        {item.type !== "article" && (
                          <>
                            {" "}
                            · <span data-testid="type">{TYPE_LABEL[item.type]}</span>
                          </>
                        )}
                        {view === "all" && (
                          <>
                            {" "}
                            · <span data-testid="shelf">{SHELF_LABEL[item.shelf]}</span>
                          </>
                        )}
                        {item.status !== "ready" && (
                          <>
                            {" "}
                            · <span data-testid="status">{STATUS_LABEL[item.status]}</span>
                          </>
                        )}
                        {item.status === "failed" && item.error ? ` (${item.error})` : ""}
                      </small>
                      <ProgressBar item={item} />
                    </div>
                    <div className="row-actions small">
                      {movesFor(item.shelf).map((m) => (
                        <button
                          key={m.to}
                          type="button"
                          className="small"
                          aria-label={`${m.label}: ${item.title ?? item.url}`}
                          onClick={() => void move(item, m.to)}
                        >
                          {m.label}
                        </button>
                      ))}
                      {item.shelf === "stacks" ? (
                        <button
                          type="button"
                          className="small row-delete"
                          aria-label={`Delete ${item.title ?? item.url}`}
                          onClick={() => void remove(item)}
                        >
                          Delete
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {next && (
              <button type="button" onClick={() => setShown((n) => n + PAGE_SIZE)}>
                Show more
              </button>
            )}
          </div>
          {view === "reading" ? <UpNextBlock entries={upNext} /> : null}
        </div>
        <p className="meta">
          <a href="/deleted">Deleted items</a>
        </p>
      </section>
    </DropZone>
  );
}
