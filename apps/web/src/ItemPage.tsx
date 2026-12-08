import { contentText, formatTime, ReaderView, type Selector } from "@library/reader";
import "@library/reader/reader.css";
import type { Highlight, Item, ItemContent, Note } from "@library/schema";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Api } from "./api";
import { ItemDetails } from "./ItemDetails";
import { movesFor, ProgressBar, SHELF_LABEL } from "./Library";
import { type MediaHandle, MediaPanel } from "./Media";
import { type PageRenderer, PdfView, pdfRenderer } from "./PdfView";

/** Quiet time after scrolling before the reading position is saved. */
export const PROGRESS_SAVE_MS = 1000;
/** How often an item that is still being processed is checked again. */
export const PROCESSING_POLL_MS = 3000;

const PROGRESS_LABEL: Record<Item["progress"], string> = {
  unread: "Unread",
  in_progress: "In progress",
  finished: "Read to the end",
};

/** How often the playback position of video and audio is saved while it plays. */
export const POSITION_SAVE_MS = 5000;

/** Share of the article the reader has scrolled past, from 0 to 1. */
function fractionRead(article: HTMLElement): number {
  const rect = article.getBoundingClientRect();
  if (rect.height <= 0) return 0;
  const seen = (window.innerHeight - rect.top) / rect.height;
  return Math.min(1, Math.max(0, seen));
}

/** Adds, edits and removes one note. */
export function NoteEditor({
  note,
  label,
  onSave,
  onRemove,
}: {
  note: Note | null;
  label: string;
  onSave: (body: string) => Promise<void>;
  onRemove?: (() => Promise<void>) | undefined;
}) {
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(note?.body ?? "");

  useEffect(() => setBody(note?.body ?? ""), [note]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!body.trim()) return;
    await onSave(body.trim());
    setEditing(false);
  }

  if (!editing)
    return (
      <div>
        {note && <p className="note-body">{note.body}</p>}
        <button type="button" onClick={() => setEditing(true)}>
          {note ? "Edit note" : label}
        </button>
        {note && onRemove && (
          <button type="button" onClick={() => void onRemove()}>
            Remove note
          </button>
        )}
      </div>
    );
  return (
    <form onSubmit={submit}>
      <textarea
        aria-label="Note"
        value={body}
        rows={3}
        onChange={(e) => setBody(e.target.value)}
        style={{ width: "100%", font: "inherit" }}
      />
      <button type="submit">Save note</button>
      <button
        type="button"
        onClick={() => {
          setBody(note?.body ?? "");
          setEditing(false);
        }}
      >
        Cancel
      </button>
    </form>
  );
}

/**
 * The reading view of one item, with its highlights and notes. A PDF shows its original pages; a
 * video or audio item its player above the transcript. `renderPdf` draws PDF pages (replaced in
 * tests, where there is no canvas).
 */
export function ItemPage({
  api,
  itemId,
  renderPdf = pdfRenderer,
}: {
  api: Api;
  itemId: string;
  renderPdf?: (data: ArrayBuffer) => Promise<PageRenderer>;
}) {
  const [item, setItem] = useState<Item | null>(null);
  const [deleted, setDeleted] = useState(false);
  const [moved, setMoved] = useState<{ from: Item["shelf"]; to: Item["shelf"] } | null>(null);
  const [content, setContent] = useState<ItemContent | null>(null);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selector | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const articleRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<ReaderView | PdfView | null>(null);
  const mediaRef = useRef<MediaHandle | null>(null);
  // The latest highlights, for click handlers set up once per render of the content.
  const highlightsRef = useRef<Highlight[]>([]);
  highlightsRef.current = highlights;

  const fail = useCallback((e: unknown) => setError((e as Error).message), []);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // An item opened while it is still being processed is checked again until it is ready or
    // has failed, then its content is loaded.
    const showWhenReady = async (loaded: Item) => {
      if (cancelled) return;
      setItem(loaded);
      if (loaded.status === "ready") {
        const body = await api.getContent(itemId);
        if (!cancelled) setContent(body);
      } else if (loaded.status !== "failed") {
        timer = setTimeout(
          () => void api.getItem(itemId).then(showWhenReady).catch(fail),
          PROCESSING_POLL_MS,
        );
      }
    };
    // Opening counts as a touch, and brings a Stacks item the Librarian resurfaced back to
    // Reading; the answer carries the shelf it is on now.
    const opening = api.opened(itemId).catch(() => null);
    Promise.all([api.getItem(itemId), api.listHighlights(itemId), opening])
      .then(async ([loaded, annotations, opened]) => {
        if (cancelled) return;
        setHighlights(annotations.highlights);
        setNotes(annotations.notes);
        await showWhenReady(
          opened ? { ...loaded, shelf: opened.shelf, resurfaced: opened.resurfaced } : loaded,
        );
      })
      .catch(fail);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [api, itemId, fail]);

  // Render the content once, then restore the reading position.
  const restoreOffset = item?.readingOffset ?? null;
  const isPdf = item?.type === "pdf";
  const [viewReady, setViewReady] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: restore only when the content first renders
  useEffect(() => {
    const root = articleRef.current;
    if (!root || !content) return;
    // Clicking a highlight opens it; on a transcript it also plays the media from there.
    const onHighlightClick = (id: string) => {
      setActive(id);
      const time = highlightsRef.current.find((h) => h.id === id)?.time;
      if (time) mediaRef.current?.seek(time.start);
    };
    let view: ReaderView | PdfView | null = null;
    let cancelled = false;
    if (isPdf) {
      Promise.all([api.layout(itemId), api.file(itemId)])
        .then(async ([layout, data]) => {
          const render = await renderPdf(data);
          if (cancelled) return;
          view = new PdfView(root, layout, contentText(content.blocks), render, {
            onHighlightClick,
          });
          viewRef.current = view;
          if (restoreOffset) view.scrollToOffset(restoreOffset);
          setViewReady((n) => n + 1);
        })
        .catch(fail);
    } else {
      view = new ReaderView(root, content.blocks, {
        onHighlightClick,
        onTimeClick: (seconds) => mediaRef.current?.seek(seconds),
      });
      viewRef.current = view;
      if (restoreOffset) view.scrollToOffset(restoreOffset);
      setViewReady((n) => n + 1);
    }
    return () => {
      cancelled = true;
      view?.destroy();
      viewRef.current = null;
    };
  }, [content, isPdf]);

  // Show highlights; those with a note are marked. Runs again once the content is rendered.
  // biome-ignore lint/correctness/useExhaustiveDependencies: viewReady is when the view exists
  useEffect(() => {
    const noted = new Set(notes.filter((n) => n.targetType === "highlight").map((n) => n.targetId));
    const view = viewRef.current;
    if (view instanceof PdfView)
      view.setHighlights(
        highlights.flatMap((h) =>
          h.rects ? [{ id: h.id, rects: h.rects, hasNote: noted.has(h.id) }] : [],
        ),
      );
    else
      view?.setHighlights(
        highlights.flatMap((h) =>
          h.position ? [{ id: h.id, position: h.position, hasNote: noted.has(h.id) }] : [],
        ),
      );
  }, [highlights, notes, content, viewReady]);

  // Offer to highlight whatever the reader selects in the content.
  useEffect(() => {
    const update = () => setSelection(viewRef.current?.currentSelection() ?? null);
    document.addEventListener("selectionchange", update);
    return () => document.removeEventListener("selectionchange", update);
  }, []);

  // Save the reading position after scrolling stops, and when the page is hidden. Video and audio
  // save their playback position instead (below).
  const loaded = item !== null;
  const isMedia = item?.type === "video" || item?.type === "audio";
  useEffect(() => {
    if (!content || !loaded || isMedia) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let dirty = false;
    const save = (keepalive: boolean) => {
      const view = viewRef.current;
      const article = articleRef.current;
      if (!view || !article || !dirty) return;
      dirty = false;
      api
        .saveProgress(
          itemId,
          {
            offset: view.offsetAtTop(),
            ...(view instanceof PdfView ? { page: view.pageAtTop() } : {}),
            fraction: fractionRead(article),
          },
          keepalive,
        )
        .then((saved) => setItem(saved))
        .catch(() => {});
    };
    const onScroll = () => {
      dirty = true;
      clearTimeout(timer);
      timer = setTimeout(() => save(false), PROGRESS_SAVE_MS);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") save(true);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onHide);
    return () => {
      clearTimeout(timer);
      save(true);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [api, itemId, content, loaded, isMedia]);

  // Save the playback position of video and audio while it plays, at most every few seconds.
  const lastPosition = useRef(0);
  const onPosition = useCallback(
    (seconds: number, duration: number) => {
      const now = Date.now();
      if (now - lastPosition.current < POSITION_SAVE_MS || !(duration > 0)) return;
      lastPosition.current = now;
      api
        .saveProgress(itemId, {
          position: Math.max(0, seconds),
          fraction: Math.min(1, Math.max(0, seconds / duration)),
        })
        .then((saved) => setItem(saved))
        .catch(() => {});
    },
    [api, itemId],
  );

  async function highlightSelection(withNote: boolean) {
    if (!selection) return;
    try {
      const created = await api.createHighlight(itemId, {
        quote: selection.quote,
        prefix: selection.prefix,
        suffix: selection.suffix,
        ...(selection.position ? { position: selection.position } : {}),
      });
      setHighlights((list) =>
        [...list, created.highlight].sort(
          (a, b) => (a.position?.start ?? Infinity) - (b.position?.start ?? Infinity),
        ),
      );
      document.getSelection()?.removeAllRanges();
      setSelection(null);
      if (withNote) setActive(created.highlight.id);
    } catch (e) {
      fail(e);
    }
  }

  const noteFor = useCallback(
    (highlightId: string) =>
      notes.find((n) => n.targetType === "highlight" && n.targetId === highlightId) ?? null,
    [notes],
  );
  const itemNotes = useMemo(() => notes.filter((n) => n.targetType === "item"), [notes]);

  async function saveNote(
    targetType: Note["targetType"],
    targetId: string,
    existing: Note | null,
    body: string,
  ) {
    try {
      const saved = existing
        ? await api.editNote(existing.id, body)
        : await api.addNote({ targetType, targetId, body });
      setNotes((list) => [...list.filter((n) => n.id !== saved.id), saved]);
    } catch (e) {
      fail(e);
    }
  }

  async function removeNote(note: Note) {
    try {
      await api.deleteNote(note.id);
      setNotes((list) => list.filter((n) => n.id !== note.id));
    } catch (e) {
      fail(e);
    }
  }

  async function removeHighlight(id: string) {
    try {
      await api.deleteHighlight(id);
      setHighlights((list) => list.filter((h) => h.id !== id));
      setNotes((list) => list.filter((n) => !(n.targetType === "highlight" && n.targetId === id)));
      setActive(null);
    } catch (e) {
      fail(e);
    }
  }

  async function removeItem() {
    try {
      await api.deleteItem(itemId);
      setDeleted(true);
    } catch (e) {
      fail(e);
    }
  }

  async function undoDelete() {
    try {
      await api.restoreItem(itemId);
      setDeleted(false);
      reloadContent();
    } catch (e) {
      fail(e);
    }
  }

  const isReadingOrReference = (shelf: Item["shelf"]) =>
    shelf === "reading" || shelf === "reference";

  /** Done, Archive, Keep as reference or Back to Reading; the undo notice moves it back. */
  async function moveTo(shelf: Item["shelf"]) {
    if (!item) return;
    const from = item.shelf;
    try {
      setItem(await api.moveToShelf(itemId, shelf));
      setMoved({ from, to: shelf });
    } catch (e) {
      fail(e);
    }
  }

  const activeHighlight = highlights.find((h) => h.id === active) ?? null;

  /** A transcript arrived: show it, with the item's new title and enrichment state. */
  const reloadContent = useCallback(() => {
    Promise.all([api.getItem(itemId), api.getContent(itemId), api.listHighlights(itemId)])
      .then(([loaded, body, annotations]) => {
        setItem(loaded);
        setContent(body);
        setHighlights(annotations.highlights);
      })
      .catch(fail);
  }, [api, itemId, fail]);

  const playButton = (h: Highlight) =>
    h.time && (
      <button
        type="button"
        aria-label={`Play from ${formatTime(h.time.start)}`}
        onClick={() => h.time && mediaRef.current?.seek(h.time.start)}
      >
        ▶ {formatTime(h.time.start)}
      </button>
    );

  return (
    <article>
      <p className="back">
        <a href="/">← Library</a>
      </p>
      {error && <p role="alert">{error}</p>}
      {deleted && item ? (
        <p className="undo-notice" role="status">
          <span>Deleted “{item.title ?? item.url}”.</span>
          <button type="button" onClick={() => void undoDelete()}>
            Undo
          </button>
          <a href="/deleted">Deleted items</a>
        </p>
      ) : !item ? (
        !error && <p>Loading…</p>
      ) : (
        <>
          <header className="item-header">
            <h1>{item.title ?? item.url}</h1>
            <p className="meta-line">
              {item.url.startsWith("upload:") ? (
                <span>Uploaded file</span>
              ) : (
                <a href={item.url} rel="noopener noreferrer">
                  {item.site ?? item.url}
                </a>
              )}
              {item.author ? ` · ${item.author}` : ""} ·{" "}
              <span data-testid="shelf">{SHELF_LABEL[item.shelf]}</span> ·{" "}
              <span data-testid="progress">{PROGRESS_LABEL[item.progress]}</span>{" "}
              <ProgressBar item={item} />
            </p>
            <div className="page-actions item-actions">
              {movesFor(item.shelf)
                // Reading and Reference swap from the More menu.
                .filter((m) => !(isReadingOrReference(item.shelf) && isReadingOrReference(m.to)))
                .map((m) => (
                  <button
                    key={m.to}
                    type="button"
                    className={m.to === "done" ? "primary" : undefined}
                    onClick={() => void moveTo(m.to)}
                  >
                    {m.label}
                  </button>
                ))}
              <details className="item-menu">
                <summary>More</summary>
                <div className="card">
                  {item.shelf !== "reference" && item.shelf !== "reading" ? null : (
                    <button
                      type="button"
                      onClick={() =>
                        void moveTo(item.shelf === "reading" ? "reference" : "reading")
                      }
                    >
                      {item.shelf === "reading" ? "Keep as reference" : "Move to Reading"}
                    </button>
                  )}
                  <button type="button" className="danger" onClick={() => void removeItem()}>
                    Delete
                  </button>
                </div>
              </details>
            </div>
            {moved ? (
              <p className="undo-notice" role="status">
                <span>Moved to {SHELF_LABEL[moved.to]}.</span>
                <button
                  type="button"
                  onClick={() => void moveTo(moved.from).then(() => setMoved(null))}
                >
                  Undo
                </button>
              </p>
            ) : null}
          </header>
          {item.status === "ready" && (item.type === "video" || item.type === "audio") && (
            <MediaPanel
              ref={mediaRef}
              api={api}
              item={item}
              onTranscript={reloadContent}
              onPosition={onPosition}
            />
          )}
          {item.status === "ready" && (
            <div className="item-about">
              <ItemDetails api={api} item={item} onItem={setItem} />
            </div>
          )}
          {item.status !== "ready" && (
            <p>
              {item.status === "failed"
                ? `Processing failed: ${item.error ?? ""}`
                : "Still processing…"}
            </p>
          )}
          <div ref={articleRef} data-testid="reader" />
          {item.progress === "finished" && item.shelf !== "done" ? (
            <p className="undo-notice end-of-item" role="status">
              <span>You reached the end. Finished with it?</span>
              <button type="button" className="primary" onClick={() => void moveTo("done")}>
                Done
              </button>
            </p>
          ) : null}
        </>
      )}

      {selection && (
        <div
          role="toolbar"
          aria-label="Selection"
          className="floating"
          style={{ bottom: "1.5rem", padding: "0.5rem", display: "flex", gap: "0.5rem" }}
        >
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void highlightSelection(false)}
          >
            Highlight
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void highlightSelection(true)}
          >
            Highlight and add note
          </button>
        </div>
      )}

      {activeHighlight && (
        <aside
          role="dialog"
          aria-label="Highlight"
          className="floating"
          style={{ bottom: "1rem", width: "min(36rem, calc(100% - 2rem))", padding: "0.9rem" }}
        >
          <blockquote style={{ whiteSpace: "pre-wrap", margin: "0 0 0.5rem" }}>
            {activeHighlight.quote}
          </blockquote>
          {playButton(activeHighlight)}
          <NoteEditor
            key={activeHighlight.id}
            note={noteFor(activeHighlight.id)}
            label="Add note"
            onSave={(body) =>
              saveNote("highlight", activeHighlight.id, noteFor(activeHighlight.id), body)
            }
            onRemove={async () => {
              const note = noteFor(activeHighlight.id);
              if (note) await removeNote(note);
            }}
          />
          <button type="button" onClick={() => void removeHighlight(activeHighlight.id)}>
            Delete highlight
          </button>
          <button type="button" onClick={() => setActive(null)}>
            Close
          </button>
        </aside>
      )}

      <section aria-label="Highlights and notes" className="item-marks">
        <h2>Highlights and notes</h2>
        <h3>Notes on this item</h3>
        <ul aria-label="Item notes" className="cards">
          {itemNotes.map((note) => (
            <li key={note.id}>
              <NoteEditor
                note={note}
                label="Add note"
                onSave={(body) => saveNote("item", itemId, note, body)}
                onRemove={() => removeNote(note)}
              />
            </li>
          ))}
        </ul>
        <NoteEditor
          key={`new-${itemNotes.length}`}
          note={null}
          label="Add a note to this item"
          onSave={(body) => saveNote("item", itemId, null, body)}
        />
        <h3>Highlights</h3>
        {highlights.length === 0 ? (
          <p>No highlights yet. Select text to highlight it.</p>
        ) : (
          <ol aria-label="Highlights" className="cards">
            {highlights.map((h) => {
              const note = noteFor(h.id);
              return (
                <li key={h.id}>
                  <blockquote style={{ whiteSpace: "pre-wrap", margin: 0 }}>{h.quote}</blockquote>
                  {playButton(h)}
                  {h.position === null && (
                    <p>
                      <small>Not found in the current text of this item.</small>
                    </p>
                  )}
                  <NoteEditor
                    note={note}
                    label="Add note"
                    onSave={(body) => saveNote("highlight", h.id, note, body)}
                    onRemove={note ? () => removeNote(note) : undefined}
                  />
                  {h.position && (
                    <button
                      type="button"
                      onClick={() =>
                        viewRef.current?.markOf(h.id)?.scrollIntoView({ block: "center" })
                      }
                    >
                      Show in text
                    </button>
                  )}
                  <button type="button" onClick={() => void removeHighlight(h.id)}>
                    Delete highlight
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </article>
  );
}
