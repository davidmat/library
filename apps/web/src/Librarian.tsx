/**
 * The Librarian's surfaces: the Bulletin (with replies and questions), Acquisitions, the activity
 * log with undo, the queue and the Stacks.
 */
import type {
  Acquisition,
  Activity,
  BulletinEntry,
  BulletinRef,
  Item,
  LibrarianAnswer,
} from "@library/schema";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { Api } from "./api";
import { ItemRow } from "./ItemRow";
import { Empty, PageHeader } from "./Layout";

const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

const KIND_LABEL: Record<BulletinEntry["kind"], string> = {
  insight: "Insight",
  connection: "Connection",
  change_summary: "Changes",
  question: "Question",
  answer: "Answer",
};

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

function refHref(ref: BulletinRef): string | null {
  if (ref.type === "item") return `/items/${encodeURIComponent(ref.id)}`;
  if (ref.type === "topic") return `/topics/${encodeURIComponent(ref.id)}`;
  if (ref.type === "acquisition") return "/acquisitions";
  if (ref.type === "activity") return "/activity";
  if (ref.type === "entry") return "/periodicals";
  return null;
}

function Refs({ refs }: { refs: BulletinRef[] }) {
  const shown = refs.filter((ref) => ref.label || refHref(ref));
  if (shown.length === 0) return null;
  return (
    <ul aria-label="Referenced" className="chips">
      {shown.map((ref) => {
        const href = refHref(ref);
        const label = ref.label ?? ref.type;
        return (
          <li key={`${ref.type}:${ref.id}`}>
            {href ? (
              <a className="chip" href={href}>
                {label}
              </a>
            ) : (
              <q className="chip">{label}</q>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function BulletinCard({ entry, api }: { entry: BulletinEntry; api: Api }) {
  const [shown, setShown] = useState(entry);
  const [draft, setDraft] = useState("");
  const [error, run] = useAction();
  async function reply(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    await run(async () => {
      setShown(await api.reply(shown.id, draft.trim()));
      setDraft("");
    });
  }
  return (
    <article aria-label={KIND_LABEL[shown.kind]} className="card">
      <div className="card-head">
        <span className="chip filled">{KIND_LABEL[shown.kind]}</span>
        <time>{DATE.format(shown.createdAt)}</time>
      </div>
      <p className="prose">{shown.body}</p>
      <Refs refs={shown.refs} />
      {shown.reply ? (
        <p>
          <strong>You replied:</strong> {shown.reply}
        </p>
      ) : null}
      <form onSubmit={reply} className="inline-form">
        <input
          aria-label={shown.reply ? "Reply again" : "Reply"}
          placeholder={shown.reply ? "Reply again" : "Reply to steer the Librarian"}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" disabled={!draft.trim()}>
          Send
        </button>
      </form>
      {error ? <p role="alert">{error}</p> : null}
    </article>
  );
}

/** Asks the Librarian about the library; the answer cites items and highlights. */
function AskLibrarian({ api }: { api: Api }) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<LibrarianAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, run] = useAction();
  async function ask(event: FormEvent) {
    event.preventDefault();
    if (!question.trim()) return;
    setBusy(true);
    await run(async () => setAnswer(await api.ask(question.trim())));
    setBusy(false);
  }
  return (
    <section aria-label="Questions" className="ask">
      <form onSubmit={ask}>
        <label htmlFor="ask-librarian">Ask the Librarian</label>
        <div className="inline-form" style={{ marginTop: 0 }}>
          <input
            id="ask-librarian"
            placeholder="What have I saved about…"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button type="submit" disabled={busy || !question.trim()}>
            {busy ? "Asking…" : "Ask"}
          </button>
        </div>
      </form>
      {error ? <p role="alert">{error}</p> : null}
      {answer ? (
        <div>
          <p className="prose">{answer.answer}</p>
          {answer.citations.length > 0 ? (
            <ol aria-label="Sources">
              {answer.citations.map((c) => (
                <li key={`${c.type}:${c.id}`}>
                  <a href={`/items/${encodeURIComponent(c.itemId)}`}>{c.title ?? "Untitled"}</a>
                  {c.quote ? (
                    <>
                      {": "}
                      <q>{c.quote}</q>
                    </>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** The Bulletin: what the Librarian found and did. The owner replies here to steer it. */
export function BulletinPage({ api }: { api: Api }) {
  const [entries, setEntries] = useState<BulletinEntry[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, run] = useAction();
  const load = useCallback(
    async (before?: string) => {
      const page = await api.bulletin(before);
      setEntries((shown) => (before && shown ? [...shown, ...page.entries] : page.entries));
      setNext(page.next);
    },
    [api],
  );
  useEffect(() => {
    void run(() => load());
  }, [run, load]);
  return (
    <div>
      <PageHeader
        title="Bulletin"
        lede="What the Librarian found and did. Reply to any entry to steer it."
      />
      <AskLibrarian api={api} />
      {error ? <p role="alert">{error}</p> : null}
      {entries === null ? <p>Loading…</p> : null}
      {entries?.length === 0 ? <Empty>The Librarian has nothing to report yet.</Empty> : null}
      <div className="cards">
        {entries?.map((entry) => (
          <BulletinCard key={entry.id} entry={entry} api={api} />
        ))}
      </div>
      {next ? (
        <button type="button" onClick={() => void run(() => load(next))}>
          More
        </button>
      ) : null}
    </div>
  );
}

const ORIGIN_LABEL: Record<Acquisition["origin"], string> = {
  periodicals: "From Periodicals",
  reference: "Cited in a highlight",
  web_search: "Found on the web",
};

/** Acquisitions: the Librarian's suggestions, each with its reason, until the owner decides. */
export function AcquisitionsPage({ api }: { api: Api }) {
  const [pending, setPending] = useState<Acquisition[] | null>(null);
  const [decided, setDecided] = useState<Record<string, string>>({});
  const [error, run] = useAction();
  useEffect(() => {
    void run(async () => setPending((await api.acquisitions("pending")).acquisitions));
  }, [api, run]);
  const accept = (a: Acquisition) =>
    run(async () => {
      const { itemId } = await api.acceptAcquisition(a.id);
      setDecided((d) => ({ ...d, [a.id]: itemId }));
    });
  const decline = (a: Acquisition) =>
    run(async () => {
      await api.declineAcquisition(a.id);
      setDecided((d) => ({ ...d, [a.id]: "" }));
    });
  return (
    <div>
      <PageHeader
        title="Acquisitions"
        lede="What the Librarian suggests adding. Nothing enters your library until you accept it."
      />
      {error ? <p role="alert">{error}</p> : null}
      {pending === null ? <p>Loading…</p> : null}
      {pending?.length === 0 ? <Empty>No suggestions waiting.</Empty> : null}
      <div className="cards">
        {pending?.map((a) => {
          const outcome = decided[a.id];
          return (
            <article key={a.id} aria-label={a.title ?? a.url} className="card">
              <div className="card-head">
                <span className="chip">{ORIGIN_LABEL[a.origin]}</span>
              </div>
              <div className="item-row" style={{ marginTop: 8 }}>
                <a className="item-title" href={a.url} rel="noreferrer" target="_blank">
                  {a.title ?? a.url}
                </a>
              </div>
              <p className="prose">{a.reason}</p>
              {outcome === undefined ? (
                <div className="row-actions">
                  <button type="button" className="primary" onClick={() => void accept(a)}>
                    Accept
                  </button>
                  <button type="button" onClick={() => void decline(a)}>
                    Decline
                  </button>
                </div>
              ) : outcome ? (
                <p>
                  Added to the library. <a href={`/items/${encodeURIComponent(outcome)}`}>Open</a>
                </p>
              ) : (
                <p>Declined. The Librarian will not suggest it again.</p>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}

/** Who took an action: an agent role, or an assistant connected over MCP. */
export function actorOf(activity: Activity): string {
  if (activity.role === "assistant")
    return `${activity.origin?.clientName ?? "An assistant"} (connected assistant)`;
  return activity.role === "publicist" ? "Publicist" : "Librarian";
}

/** Every action the Librarian, the Publicist or a connected assistant took, with its reason and one-tap undo. */
export function ActivityPage({ api }: { api: Api }) {
  const [activities, setActivities] = useState<Activity[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, run] = useAction();
  const load = useCallback(
    async (before?: string) => {
      const page = await api.activity(before);
      setActivities((shown) =>
        before && shown ? [...shown, ...page.activities] : page.activities,
      );
      setNext(page.next);
    },
    [api],
  );
  useEffect(() => {
    void run(() => load());
  }, [run, load]);
  const undo = (id: string) =>
    run(async () => {
      const undone = await api.undo(id);
      setActivities((shown) => shown?.map((a) => (a.id === id ? undone : a)) ?? null);
    });
  return (
    <div>
      <PageHeader
        title="Activity"
        lede="Everything the Librarian, the Publicist and connected assistants changed, with the reason. Any of it can be undone."
      />
      {error ? <p role="alert">{error}</p> : null}
      {activities === null ? <p>Loading…</p> : null}
      {activities?.length === 0 ? <Empty>Nothing has been changed for you yet.</Empty> : null}
      <ul className="timeline">
        {activities?.map((a) => (
          <li key={a.id} className={a.undoneAt ? "undone" : undefined}>
            <time>{DATE.format(a.createdAt)}</time>
            <div>
              <div style={{ fontWeight: 600 }}>{a.summary}</div>
              <small>
                {actorOf(a)}: {a.reason}
              </small>
            </div>
            {a.undoneAt ? (
              <small>Undone</small>
            ) : (
              <button
                type="button"
                aria-label={`Undo: ${a.summary}`}
                onClick={() => void undo(a.id)}
              >
                Undo
              </button>
            )}
          </li>
        ))}
      </ul>
      {next ? (
        <button type="button" onClick={() => void run(() => load(next))}>
          More
        </button>
      ) : null}
    </div>
  );
}

/** The queue, in the order the Librarian ranked it, or the Stacks. */
export function ShelfPage({ api, view }: { api: Api; view: "queue" | "stacks" }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, run] = useAction();
  useEffect(() => {
    void run(async () => setItems((await api.listItems({ view, limit: 100 })).items));
  }, [api, run, view]);
  const move = (item: Item) =>
    run(async () => {
      await api.updateItem(item.id, { queued: view === "stacks" });
      setItems((shown) => shown?.filter((i) => i.id !== item.id) ?? null);
    });
  return (
    <div>
      <PageHeader
        title={view === "queue" ? "Queue" : "Stacks"}
        lede={
          view === "queue"
            ? `${items?.length ?? "…"} to read, ranked by the Librarian every day.`
            : "Kept and searchable, no longer queued. The Librarian moves items here after 90 days untouched."
        }
      />
      {error ? <p role="alert">{error}</p> : null}
      {items === null ? <p>Loading…</p> : null}
      {items?.length === 0 ? (
        <Empty>
          {view === "queue"
            ? "The queue is empty. Save something, or accept an Acquisition."
            : "Nothing in the Stacks."}
        </Empty>
      ) : null}
      <ol className="cards">
        {items?.map((item, index) => (
          <li
            key={item.id}
            className={view === "queue" && index === 0 ? "card-row first" : "card-row"}
          >
            {view === "queue" ? <span className="rank">{index + 1}</span> : null}
            <div className="grow">
              <ItemRow item={item} />
            </div>
            <div className="row-actions">
              <button type="button" className="small" onClick={() => void move(item)}>
                {view === "queue" ? "Move to the Stacks" : "Return to the queue"}
              </button>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
