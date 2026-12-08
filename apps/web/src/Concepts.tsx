import type { ConceptPage, ConceptPageList, Note } from "@library/schema";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import type { Api } from "./api";
import { NoteEditor } from "./ItemPage";
import { Empty, PageHeader } from "./Layout";

export function ConceptsPage({ api }: { api: Api }) {
  const [pages, setPages] = useState<ConceptPageList["conceptPages"] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.concepts().then(
      (list) => setPages(list.conceptPages),
      (e: Error) => setError(e.message),
    );
  }, [api]);
  return (
    <section>
      <PageHeader
        title="Concept pages"
        lede="Pages about one idea, written from your highlights and rewritten as new ones arrive."
      />
      {error && <p role="alert">{error}</p>}
      {pages === null ? (
        !error && <p>Loading…</p>
      ) : pages.length === 0 ? (
        <Empty>No concept pages yet. They appear once related highlights accumulate.</Empty>
      ) : (
        <ul aria-label="Concept pages" className="cards tiles">
          {pages.map((p) => (
            <li key={p.id}>
              <a className="tile-title" href={`/concepts/${encodeURIComponent(p.id)}`}>
                {p.title}
              </a>
              {p.description ? <span className="summary">{p.description}</span> : null}
              <small className="meta">{p.highlights} highlights</small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Renders the small Markdown subset concept pages are written in: ## headings, - lists and
 * paragraphs. Text is shown as text, never as HTML.
 */
export function renderBody(body: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length)
      nodes.push(
        <ul key={`l${nodes.length}`}>
          {list.map((entry, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static text
            <li key={i}>{entry}</li>
          ))}
        </ul>,
      );
    list = [];
  };
  for (const block of body.split(/\n{2,}/)) {
    for (const line of block.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (/^[-*] /.test(trimmed)) {
        list.push(trimmed.slice(2));
        continue;
      }
      flush();
      const heading = /^(#{1,6}) (.*)$/.exec(trimmed);
      if (heading) nodes.push(<h3 key={`h${nodes.length}`}>{heading[2]}</h3>);
      else nodes.push(<p key={`p${nodes.length}`}>{trimmed.replace(/\*\*(.+?)\*\*/g, "$1")}</p>);
    }
    flush();
  }
  return nodes;
}

/** A concept page: the generated body, the passages it cites, and the owner's own notes. */
export function ConceptPageView({ api, conceptId }: { api: Api; conceptId: string }) {
  const [page, setPage] = useState<ConceptPage | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(
    () => api.concept(conceptId).then(setPage, (e: Error) => setError(e.message)),
    [api, conceptId],
  );
  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function saveNote(existing: Note | null, body: string) {
    try {
      if (existing) await api.editNote(existing.id, body);
      else await api.addNote({ targetType: "concept_page", targetId: conceptId, body });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <article>
      <p className="back">
        <a href="/concepts">← Concept pages</a>
      </p>
      {error && <p role="alert">{error}</p>}
      {page && (
        <>
          <PageHeader title={page.title} lede={page.description || undefined} />
          <section aria-label="Your notes" className="card" style={{ marginBottom: 28 }}>
            <h2>Your notes</h2>
            <p>
              <small>Kept as you wrote them. Regenerating the page never changes them.</small>
            </p>
            {page.notes.map((note) => (
              <NoteEditor
                key={note.id}
                note={note}
                label="Add note"
                onSave={(body) => saveNote(note, body)}
                onRemove={async () => {
                  await api.deleteNote(note.id);
                  await refresh();
                }}
              />
            ))}
            <NoteEditor
              key={`new-${page.notes.length}`}
              note={null}
              label="Add a note to this page"
              onSave={(body) => saveNote(null, body)}
            />
          </section>
          <section aria-label="Generated page" className="generated">
            <p className="meta">
              <small>
                Generated from {page.passages.length} highlights · version {page.version}
              </small>
            </p>
            {renderBody(page.body)}
          </section>
          <section aria-label="Passages">
            <h2>Passages</h2>
            <ol className="cards">
              {page.passages.map((p) => (
                <li key={p.highlightId}>
                  <blockquote className="prose" style={{ margin: "0 0 6px" }}>
                    {p.quote}
                  </blockquote>
                  <small>
                    <a href={`/items/${encodeURIComponent(p.itemId)}`}>{p.itemTitle ?? "Item"}</a>
                  </small>
                </li>
              ))}
            </ol>
          </section>
        </>
      )}
    </article>
  );
}
