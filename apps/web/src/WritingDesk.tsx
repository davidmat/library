/**
 * The Writing desk (docs/product-spec.md, "The Publicist"): the Publicist's pitches, checked by
 * the Librarian, and the owner's drafts. A starter draft is written only when the owner asks.
 * Drafts leave by copy; marking one published records the owner's link and sends nothing.
 */
import {
  type Draft,
  type DraftCitation,
  exportDraft,
  FORMAT_LABEL,
  formatProblem,
  type Pitch,
  type PitchFormat,
  type ResolvedSource,
} from "@library/schema";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { Api } from "./api";
import { Empty, PageHeader } from "./Layout";

const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

const itemHref = (itemId: string) => `/items/${encodeURIComponent(itemId)}`;
const draftHref = (id: string) => `/desk/drafts/${encodeURIComponent(id)}`;

/** Runs an action and keeps its error for the page to show. */
function useAction(): [string | null, (action: () => Promise<unknown>) => Promise<void>] {
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (action: () => Promise<unknown>) => {
    try {
      setError(null);
      await action();
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  return [error, run];
}

function SourceLine({ source }: { source: ResolvedSource }) {
  return (
    <li>
      {source.quote ? <q>{source.quote}</q> : null}
      {source.note ? (
        <>
          {source.quote ? " " : null}
          <em>Your note: {source.note}</em>
        </>
      ) : null}{" "}
      <small>
        in <a href={itemHref(source.itemId)}>{source.title}</a>
      </small>
    </li>
  );
}

function PitchCard({ pitch, api, onChange }: { pitch: Pitch; api: Api; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, run] = useAction();
  async function draft() {
    setBusy(true);
    await run(async () => {
      const written = await api.requestDraft(pitch.id);
      window.location.assign(draftHref(written.id));
    });
    setBusy(false);
  }
  return (
    <article aria-label={`Pitch: ${pitch.topic}`} className="card pitch">
      <div className="card-head">
        <span className="chips" style={{ margin: 0 }}>
          <span className="chip filled">{FORMAT_LABEL[pitch.format]}</span>
          <span className="chip">{pitch.topic}</span>
        </span>
        <small>
          {DATE.format(pitch.createdAt)}
          {pitch.state === "published" ? " · published" : null}
        </small>
      </div>
      <h3 className="pitch-angle">{pitch.angle}</h3>
      <p className="prose">
        <strong>Why now:</strong> {pitch.whyNow}
      </p>
      <details>
        <summary>Claims, checked by the Librarian</summary>
        <ol>
          {pitch.claims.map((claim) => (
            <li key={claim.text}>
              {claim.text}
              <ul>
                {claim.sources.map((s) => (
                  <SourceLine key={`${s.type}:${s.id}`} source={s} />
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </details>
      <section aria-label="Supporting highlights and notes">
        <strong>From your reading</strong>
        <ul>
          {pitch.support.map((s) => (
            <SourceLine key={`${s.type}:${s.id}`} source={s} />
          ))}
        </ul>
      </section>
      {pitch.draftId ? (
        <a href={draftHref(pitch.draftId)}>Open the draft</a>
      ) : (
        <div className="row-actions">
          <button type="button" className="primary" disabled={busy} onClick={() => void draft()}>
            {busy ? "Writing a starter draft…" : "Write a starter draft"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await api.dismissPitch(pitch.id);
                onChange();
              })
            }
          >
            Not interested
          </button>
        </div>
      )}
      {error ? <p role="alert">{error}</p> : null}
    </article>
  );
}

function NewDraft({ api }: { api: Api }) {
  const [title, setTitle] = useState("");
  const [format, setFormat] = useState<PitchFormat>("linkedin");
  const [error, run] = useAction();
  async function create(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    await run(async () => {
      const draft = await api.createDraft({ format, title: title.trim(), body: "" });
      window.location.assign(draftHref(draft.id));
    });
  }
  return (
    <form onSubmit={create} aria-label="New draft" className="card stack-form">
      <input
        aria-label="Title"
        placeholder="Title of a new draft"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <FormatSelect value={format} onChange={setFormat} />
      <button type="submit" disabled={!title.trim()}>
        New draft
      </button>
      {error ? <p role="alert">{error}</p> : null}
    </form>
  );
}

function FormatSelect({
  value,
  onChange,
}: {
  value: PitchFormat;
  onChange: (format: PitchFormat) => void;
}) {
  return (
    <select
      aria-label="Format"
      value={value}
      onChange={(e) => onChange(e.target.value as PitchFormat)}
    >
      {(Object.keys(FORMAT_LABEL) as PitchFormat[]).map((f) => (
        <option key={f} value={f}>
          {FORMAT_LABEL[f]}
        </option>
      ))}
    </select>
  );
}

/** Pitches and drafts. */
export function WritingDeskPage({ api }: { api: Api }) {
  const [pitches, setPitches] = useState<Pitch[] | null>(null);
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [error, run] = useAction();
  const load = useCallback(
    () =>
      run(async () => {
        const [p, d] = await Promise.all([api.pitches(), api.drafts()]);
        setPitches(p.pitches);
        setDrafts(d.drafts);
      }),
    [api, run],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const open = pitches?.filter((p) => p.state === "ready") ?? [];
  return (
    <div>
      <PageHeader
        title="Writing desk"
        lede="The Publicist's pitches from what you have been reading, and your drafts. Nothing is ever posted for you."
      />
      {error ? <p role="alert">{error}</p> : null}
      <div className="split">
        <section aria-label="Pitches" className="split-main">
          <h2>Pitches</h2>
          {pitches && open.length === 0 ? (
            <Empty>
              No pitches right now. The Publicist pitches when you have been reading and
              highlighting.
            </Empty>
          ) : null}
          <div className="cards">
            {open.map((pitch) => (
              <PitchCard key={pitch.id} pitch={pitch} api={api} onChange={() => void load()} />
            ))}
          </div>
        </section>
        <section aria-label="Drafts" className="split-side">
          <h2>Drafts</h2>
          {drafts?.length === 0 ? <p className="meta">No drafts yet.</p> : null}
          <ul className="cards compact">
            {drafts?.map((d) => (
              <li key={d.id} className="item-row">
                <a className="item-title" href={draftHref(d.id)}>
                  {d.title}
                </a>
                <small className="meta">
                  {FORMAT_LABEL[d.format]} · {d.publishedAt ? "published" : "draft"}
                </small>
              </li>
            ))}
          </ul>
          <NewDraft api={api} />
        </section>
      </div>
    </div>
  );
}

function CitationLine({ citation }: { citation: DraftCitation }) {
  return (
    <li>
      <code>
        [{citation.type}:{citation.id.slice(0, 8)}]
      </code>{" "}
      {citation.owner ? "Your note" : "Source"}:{" "}
      {citation.quote && !citation.owner ? <q>{citation.quote}</q> : null}
      {citation.owner && citation.note ? <em>{citation.note}</em> : null}{" "}
      {citation.itemId ? (
        <small>
          in <a href={itemHref(citation.itemId)}>{citation.title}</a>
        </small>
      ) : null}
      {!citation.publishable ? (
        <strong role="alert">
          {" "}
          {citation.itemId ? 'Marked "not for publication": remove it.' : "Not in the library."}
        </strong>
      ) : null}
    </li>
  );
}

/** One draft: edit, copy out, mark published. */
export function DraftPage({ api, draftId }: { api: Api; draftId: string }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [format, setFormat] = useState<PitchFormat>("linkedin");
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, run] = useAction();
  const show = useCallback((d: Draft) => {
    setDraft(d);
    setTitle(d.title);
    setBody(d.body);
    setFormat(d.format);
    setUrl(d.publishedUrl ?? "");
  }, []);
  useEffect(() => {
    void run(async () => show(await api.draft(draftId)));
  }, [api, draftId, run, show]);

  if (!draft)
    return (
      <div>
        <h1>Draft</h1>
        {error ? <p role="alert">{error}</p> : <p>Loading…</p>}
      </div>
    );
  const changed = title !== draft.title || body !== draft.body || format !== draft.format;
  const blocked = draft.citations.filter((c) => !c.publishable);
  const problem = formatProblem(format, body);
  async function save(event?: FormEvent) {
    event?.preventDefault();
    await run(async () => {
      show(await api.updateDraft(draftId, { title, body, format }));
      setStatus("Saved.");
    });
  }
  async function copy() {
    await run(async () => {
      if (!draft) return;
      const current = changed ? await api.updateDraft(draftId, { title, body, format }) : draft;
      show(current);
      await navigator.clipboard.writeText(exportDraft(current));
      setStatus("Copied. Paste it where you publish.");
    });
  }
  async function publish(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      show(await api.publishDraft(draftId, url.trim()));
      setStatus("Marked published. The Publicist will not pitch this topic again.");
    });
  }
  return (
    <div>
      <p className="back">
        <a href="/desk">← Writing desk</a>
      </p>
      <div className="split">
        <form onSubmit={save} className="split-main draft-form">
          <input
            aria-label="Title"
            className="title-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <FormatSelect value={format} onChange={setFormat} />
          <textarea
            aria-label="Draft"
            className="draft-body"
            rows={18}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          <small>
            {format === "x" ? "Separate posts with a line holding only ---. " : null}
            Citation marks such as [highlight:…] link each claim to its source; they are left out
            when you copy.
          </small>
          {problem ? <p role="status">{problem}</p> : null}
          <div className="row-actions">
            <button type="submit" disabled={!changed}>
              Save
            </button>
            <button type="button" onClick={() => void copy()} disabled={blocked.length > 0}>
              Copy
            </button>
          </div>
        </form>
        <aside className="split-side">
          <section aria-label="Sources" className="card">
            <h2>Sources</h2>
            {draft.citations.length === 0 ? <p>No citations.</p> : null}
            <ul className="citations">
              {draft.citations.map((c) => (
                <CitationLine key={`${c.type}:${c.id}`} citation={c} />
              ))}
            </ul>
          </section>
          <section aria-label="Publishing" className="card">
            <h2>Published</h2>
            {draft.publishedAt ? (
              <p>
                Published {DATE.format(draft.publishedAt)}
                {draft.publishedUrl ? (
                  <>
                    {" "}
                    at <a href={draft.publishedUrl}>{draft.publishedUrl}</a>
                  </>
                ) : null}
                .{" "}
                <button
                  type="button"
                  onClick={() => void run(async () => show(await api.publishDraft(draftId, null)))}
                >
                  Not published
                </button>
              </p>
            ) : (
              <form onSubmit={publish} className="stack-form">
                <label>
                  Link to where you published it
                  <input type="url" required value={url} onChange={(e) => setUrl(e.target.value)} />
                </label>
                <button type="submit" disabled={!url.trim() || blocked.length > 0}>
                  Mark published
                </button>
              </form>
            )}
          </section>
        </aside>
      </div>
      {status ? <p role="status">{status}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}
