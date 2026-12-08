import type { Item, Me } from "@library/schema";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { Api } from "./api";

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

/** How often the list refreshes while any item is still being processed. */
export const POLL_MS = 2000;
/** Items fetched per page. */
export const PAGE_SIZE = 50;

/** The signed-in home page: save a URL, and the list of saved items with their processing state. */
export function Library({ api, me, onSignOut }: { api: Api; me: Me; onSignOut: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      // Refresh everything on screen in one request, so polling keeps pages already loaded.
      const page = await api.listItems({ limit: shown });
      setItems(page.items);
      setNext(page.next);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [api, shown]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const processing =
    items?.some((item) => item.status === "queued" || item.status === "extracting") ?? false;
  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [processing, refresh]);

  async function upload(files: FileList | null) {
    setError(null);
    try {
      for (const file of Array.from(files ?? [])) await api.upload(file);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await api.save(url.trim());
      setUrl("");
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section>
      <p>
        Signed in as {me.name}.{" "}
        <button
          type="button"
          onClick={async () => {
            await api.signOut();
            onSignOut();
          }}
        >
          Sign out
        </button>
      </p>
      <form onSubmit={save} style={{ display: "flex", gap: "0.5rem" }}>
        <input
          type="url"
          required
          placeholder="https://…"
          aria-label="Address to save"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          style={{ flex: 1 }}
        />
        <button type="submit">Save</button>
        <label style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
          <span>Upload PDF or EPUB</span>
          <input
            type="file"
            accept=".pdf,.epub,application/pdf,application/epub+zip"
            multiple
            aria-label="Upload a PDF or EPUB"
            onChange={(e) => {
              void upload(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
      </form>
      {error && <p role="alert">{error}</p>}
      {items === null ? (
        <p>Loading…</p>
      ) : items.length === 0 ? (
        <p>Nothing saved yet.</p>
      ) : (
        <ul aria-label="Saved items" style={{ listStyle: "none", padding: 0 }}>
          {items.map((item) => (
            <li key={item.id} style={{ padding: "0.5rem 0", borderBottom: "1px solid #ddd" }}>
              <div>
                <a href={`/items/${encodeURIComponent(item.id)}`}>{item.title ?? item.url}</a>
              </div>
              <small>
                <a href={item.url} rel="noopener noreferrer">
                  {item.site}
                </a>{" "}
                {item.type !== "article" && (
                  <>
                    {" "}
                    · <span data-testid="type">{TYPE_LABEL[item.type]}</span>
                  </>
                )}{" "}
                · <span data-testid="status">{STATUS_LABEL[item.status]}</span>
                {item.status === "ready" && item.progress !== "unread" && (
                  <>
                    {" "}
                    ·{" "}
                    {item.progress === "done"
                      ? "Done"
                      : `${Math.round(item.readingFraction * 100)}% read`}
                  </>
                )}
                {item.status === "failed" && item.error ? ` (${item.error})` : ""}
              </small>
            </li>
          ))}
        </ul>
      )}
      {next && (
        <button type="button" onClick={() => setShown((n) => n + PAGE_SIZE)}>
          Show more
        </button>
      )}
    </section>
  );
}
