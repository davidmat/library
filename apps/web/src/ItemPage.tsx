import { ReaderView, type Selector } from "@library/reader";
import "@library/reader/reader.css";
import type { Highlight, Item, ItemContent, Note } from "@library/schema";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Api } from "./api";
import { ItemDetails } from "./ItemDetails";

/** Quiet time after scrolling before the reading position is saved. */
export const PROGRESS_SAVE_MS = 1000;

const PROGRESS_LABEL: Record<Item["progress"], string> = {
  unread: "Unread",
  in_progress: "In progress",
  done: "Done",
};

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

/** The reading view of one item, with its highlights and notes. */
export function ItemPage({ api, itemId }: { api: Api; itemId: string }) {
  const [item, setItem] = useState<Item | null>(null);
  const [content, setContent] = useState<ItemContent | null>(null);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selection, setSelection] = useState<Selector | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const articleRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<ReaderView | null>(null);

  const fail = useCallback((e: unknown) => setError((e as Error).message), []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.getItem(itemId), api.listHighlights(itemId)])
      .then(async ([loaded, annotations]) => {
        if (cancelled) return;
        setItem(loaded);
        setHighlights(annotations.highlights);
        setNotes(annotations.notes);
        if (loaded.status === "ready") {
          const body = await api.getContent(itemId);
          if (!cancelled) setContent(body);
        }
      })
      .catch(fail);
    api.opened(itemId).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [api, itemId, fail]);

  // Render the content once, then restore the reading position.
  const restoreOffset = item?.readingOffset ?? null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: restore only when the content first renders
  useEffect(() => {
    const root = articleRef.current;
    if (!root || !content) return;
    const view = new ReaderView(root, content.blocks, {
      onHighlightClick: (id) => setActive(id),
    });
    viewRef.current = view;
    if (restoreOffset) view.scrollToOffset(restoreOffset);
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [content]);

  // Show highlights; those with a note are marked. Runs again once the content is rendered.
  // biome-ignore lint/correctness/useExhaustiveDependencies: content is when the view exists
  useEffect(() => {
    const noted = new Set(notes.filter((n) => n.targetType === "highlight").map((n) => n.targetId));
    viewRef.current?.setHighlights(
      highlights.flatMap((h) =>
        h.position ? [{ id: h.id, position: h.position, hasNote: noted.has(h.id) }] : [],
      ),
    );
  }, [highlights, notes, content]);

  // Offer to highlight whatever the reader selects in the content.
  useEffect(() => {
    const update = () => setSelection(viewRef.current?.currentSelection() ?? null);
    document.addEventListener("selectionchange", update);
    return () => document.removeEventListener("selectionchange", update);
  }, []);

  // Save the reading position after scrolling stops, and when the page is hidden.
  const loaded = item !== null;
  useEffect(() => {
    if (!content || !loaded) return;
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
          { offset: view.offsetAtTop(), fraction: fractionRead(article) },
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
  }, [api, itemId, content, loaded]);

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

  async function markProgress(progress: Item["progress"]) {
    const view = viewRef.current;
    const article = articleRef.current;
    try {
      setItem(
        await api.saveProgress(itemId, {
          offset: view?.offsetAtTop() ?? 0,
          fraction: article ? fractionRead(article) : 0,
          progress,
        }),
      );
    } catch (e) {
      fail(e);
    }
  }

  const activeHighlight = highlights.find((h) => h.id === active) ?? null;

  return (
    <article>
      <p>
        <a href="/">← Library</a>
      </p>
      {error && <p role="alert">{error}</p>}
      {!item ? (
        !error && <p>Loading…</p>
      ) : (
        <>
          <header>
            <h1>{item.title ?? item.url}</h1>
            <p>
              <a href={item.url} rel="noopener noreferrer">
                {item.site ?? item.url}
              </a>
              {item.author ? ` · ${item.author}` : ""} ·{" "}
              <span data-testid="progress">{PROGRESS_LABEL[item.progress]}</span>{" "}
              <button
                type="button"
                onClick={() => void markProgress(item.progress === "done" ? "unread" : "done")}
              >
                {item.progress === "done" ? "Mark unread" : "Mark done"}
              </button>
            </p>
          </header>
          {item.status === "ready" && <ItemDetails api={api} item={item} onItem={setItem} />}
          {item.status !== "ready" && (
            <p>
              {item.status === "failed"
                ? `Processing failed: ${item.error ?? ""}`
                : "Still processing…"}
            </p>
          )}
          <div ref={articleRef} data-testid="reader" />
        </>
      )}

      {selection && (
        <div
          role="toolbar"
          aria-label="Selection"
          style={{
            position: "fixed",
            bottom: "1.5rem",
            left: "50%",
            transform: "translateX(-50%)",
            background: "Canvas",
            border: "1px solid GrayText",
            borderRadius: 8,
            padding: "0.4rem",
            display: "flex",
            gap: "0.4rem",
          }}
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
          style={{
            position: "fixed",
            bottom: "1rem",
            left: "50%",
            transform: "translateX(-50%)",
            width: "min(36rem, calc(100% - 2rem))",
            background: "Canvas",
            border: "1px solid GrayText",
            borderRadius: 8,
            padding: "0.75rem",
          }}
        >
          <blockquote style={{ whiteSpace: "pre-wrap", margin: "0 0 0.5rem" }}>
            {activeHighlight.quote}
          </blockquote>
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

      <section aria-label="Highlights and notes" style={{ marginTop: "3rem" }}>
        <h2>Highlights and notes</h2>
        <h3>Notes on this item</h3>
        <ul aria-label="Item notes" style={{ listStyle: "none", padding: 0 }}>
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
          <ol aria-label="Highlights" style={{ paddingLeft: "1.2rem" }}>
            {highlights.map((h) => {
              const note = noteFor(h.id);
              return (
                <li key={h.id} style={{ marginBottom: "1rem" }}>
                  <blockquote style={{ whiteSpace: "pre-wrap", margin: 0 }}>{h.quote}</blockquote>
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
