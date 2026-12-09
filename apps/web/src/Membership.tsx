/**
 * Membership: the owner's settings for the Librarian, the Notes to the Librarian, connectors'
 * account-level settings, what the Librarian knows about the owner, and the learned interest
 * profile with the owner's corrections.
 * All of it is loaded on every run of the Librarian, except what it knows about the owner, which only
 * Chat and comment runs answering the owner load.
 */
import {
  FORMAT_LABEL,
  type Interest,
  type InterestKind,
  type LibrarianRunList,
  type Membership,
  type MembershipSettings,
  type OwnerMemory,
  type OwnerMemoryKind,
  type OwnerMemoryUpdate,
  type PitchFormat,
  type PublicistSettings,
} from "@library/schema";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { AppearanceSetting } from "./Appearance";
import type { Api } from "./api";
import { BuildInfo } from "./BuildInfo";
import { config } from "./config";
import { Failure, Loading, PageHeader } from "./Layout";
import { MembershipCardSection } from "./MembershipCard";
import { ReadingSetting } from "./Reading";

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

const RUN_LABEL: Record<string, string> = {
  compile: "Pages written",
  upkeep: "Upkeep",
  comment: "Comment answered",
  chat: "Chat answer",
  insights: "Insights",
  periodicals: "Periodicals read",
  discover: "Discovery",
  references: "References followed",
  pitches: "Pitches",
  grounding: "Pitch check",
  draft: "Draft",
};

const percent = (n: number | null) => (n === null ? "–" : `${Math.round(n * 100)}%`);
const euros = (n: number) =>
  n < 0.01 && n > 0 ? `€${n.toFixed(4)}` : `€${n.toFixed(n < 1 ? 3 : 2)}`;

/**
 * What the Librarian's runs cost and how well the pages they wrote rest on the library (decision
 * 322): the last 30 days in sum, then the latest runs.
 */
function LibrarianRunsSection({ api }: { api: Api }) {
  const [list, setList] = useState<LibrarianRunList | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.librarianRuns().then(setList, (e: unknown) => setError(String(e)));
  }, [api]);
  const sum = list?.last30Days;
  return (
    <section
      aria-labelledby="librarian-runs"
      id="librarian-runs-section"
      className="settings-section"
    >
      <h2 id="librarian-runs">The Librarian's runs</h2>
      <p className="muted">
        <small>
          What each run cost, and how much of what it wrote is found in the sources it cites.
        </small>
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {sum ? (
        <p>
          Last 30 days: {sum.runs} run{sum.runs === 1 ? "" : "s"}, {euros(sum.costEur)}
          {sum.costPerItemEur !== null ? `, ${euros(sum.costPerItemEur)} per article` : ""}
          {sum.support !== null ? `, ${percent(sum.support)} supported by its sources` : ""}
          {sum.unsupported ? ` (${sum.unsupported} sentences to check)` : ""}.
        </p>
      ) : null}
      {list?.runs.length === 0 ? <p className="muted">No runs yet.</p> : null}
      {list && list.runs.length > 0 ? (
        <ul className="interest-rows">
          {list.runs.slice(0, 10).map((r) => (
            <li key={r.id} className="interest-row">
              <span className="card-kind">{RUN_LABEL[r.kind] ?? r.kind}</span>
              <span className="grow">
                {new Date(r.finishedAt).toLocaleString()}
                {r.status !== "done" ? ` · ${r.status}` : ""}
                {r.revisions ? ` · ${r.revisions} revision${r.revisions === 1 ? "" : "s"}` : ""}
                {r.support !== null ? ` · ${percent(r.support)} supported` : ""}
                {r.churn !== null ? ` · ${percent(r.churn)} rewritten` : ""}
              </span>
              <span className="interest-weight">{euros(r.costEur)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

const MEMORY_LABEL: Record<OwnerMemoryKind, string> = {
  fact: "Fact",
  event: "Event",
  task: "Task",
};

/**
 * What the Librarian knows about the owner (decision 325): kept from their words in Chat or a
 * comment, or written here. Current ones first; done tasks and replaced facts after, until deleted.
 */
function OwnerMemorySection({ api }: { api: Api }) {
  const [memories, setMemories] = useState<OwnerMemory[] | null>(null);
  const [kind, setKind] = useState<OwnerMemoryKind>("fact");
  const [body, setBody] = useState("");
  const [onDate, setOnDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; body: string; onDate: string } | null>(null);
  const load = useCallback(async () => setMemories((await api.memories()).memories), [api]);
  useEffect(() => {
    load().catch((e: Error) => setError(e.message));
  }, [load]);
  async function act(change: () => Promise<unknown>) {
    try {
      setError(null);
      await change();
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function correct(event: FormEvent, m: OwnerMemory) {
    event.preventDefault();
    if (!editing || editing.body.trim().length < 3) return;
    const change: OwnerMemoryUpdate = {};
    if (editing.body.trim() !== m.body) change.body = editing.body.trim();
    if (m.kind !== "fact" && (editing.onDate || null) !== m.onDate)
      change.onDate = editing.onDate || null;
    if (Object.keys(change).length > 0) await act(() => api.updateMemory(m.id, change));
    setEditing(null);
  }
  async function add(event: FormEvent) {
    event.preventDefault();
    if (body.trim().length < 3) return;
    await act(() =>
      api.addMemory({ kind, body: body.trim(), onDate: kind === "fact" ? null : onDate || null }),
    );
    setBody("");
    setOnDate("");
  }
  const when = (m: OwnerMemory) =>
    m.onDate ? (m.kind === "task" ? ` · due ${m.onDate}` : ` · ${m.onDate}`) : "";
  const status = (m: OwnerMemory) =>
    m.state === "done" ? " · done" : m.state === "superseded" ? " · replaced" : "";
  return (
    <section aria-labelledby="owner-memory" id="owner-memory-section" className="settings-section">
      <h2 id="owner-memory">What the Librarian knows about you</h2>
      <p className="muted">
        <small>
          Facts, events and tasks you mentioned in Chat or a comment, or wrote here. The Librarian
          reads the current ones when it answers you in Chat or a comment. Standing instructions
          belong in the Notes above.
        </small>
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {memories?.length === 0 ? <p className="muted">Nothing kept yet.</p> : null}
      {memories && memories.length > 0 ? (
        <ul className="interest-rows">
          {memories.map((m) => (
            <li
              key={m.id}
              aria-label={`${MEMORY_LABEL[m.kind]}: ${m.body}`}
              className="interest-row"
            >
              <span className="card-kind">{MEMORY_LABEL[m.kind]}</span>
              {editing?.id === m.id ? (
                <form
                  className="inline-form grow"
                  aria-label={`Correct: ${m.body}`}
                  onSubmit={(e) => void correct(e, m)}
                >
                  <input
                    aria-label="Corrected wording"
                    value={editing.body}
                    maxLength={500}
                    onChange={(e) => setEditing({ ...editing, body: e.target.value })}
                  />
                  {m.kind !== "fact" ? (
                    <input
                      type="date"
                      aria-label={m.kind === "task" ? "Corrected due date" : "Corrected date"}
                      value={editing.onDate}
                      onChange={(e) => setEditing({ ...editing, onDate: e.target.value })}
                    />
                  ) : null}
                  <button type="submit" className="small">
                    Save
                  </button>
                  <button type="button" className="quiet-action" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </form>
              ) : (
                <span className={m.state === "current" ? "grow" : "grow muted"}>
                  {m.body}
                  <small className="muted">
                    {when(m)}
                    {status(m)}
                    {m.quote ? ` · you said “${m.quote}”` : ""}
                  </small>
                </span>
              )}
              <span className="interest-actions">
                {m.state !== "superseded" && editing?.id !== m.id ? (
                  <button
                    type="button"
                    className="quiet-action"
                    aria-label={`Correct: ${m.body}`}
                    onClick={() => setEditing({ id: m.id, body: m.body, onDate: m.onDate ?? "" })}
                  >
                    Correct
                  </button>
                ) : null}
                {m.kind === "task" && m.state !== "superseded" ? (
                  <button
                    type="button"
                    className="small"
                    onClick={() =>
                      void act(() =>
                        api.updateMemory(m.id, {
                          state: m.state === "done" ? "current" : "done",
                        }),
                      )
                    }
                  >
                    {m.state === "done" ? "Not done" : "Done"}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="quiet-action"
                  aria-label={`Forget: ${m.body}`}
                  onClick={() => void act(() => api.deleteMemory(m.id))}
                >
                  Forget
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <form onSubmit={(e) => void add(e)} className="inline-form" aria-label="Tell the Librarian">
        <select
          aria-label="Kind of memory"
          value={kind}
          onChange={(e) => setKind(e.target.value as OwnerMemoryKind)}
        >
          {(Object.keys(MEMORY_LABEL) as OwnerMemoryKind[]).map((k) => (
            <option key={k} value={k}>
              {MEMORY_LABEL[k]}
            </option>
          ))}
        </select>
        <input
          aria-label="What the Librarian should know"
          value={body}
          maxLength={500}
          onChange={(e) => setBody(e.target.value)}
        />
        {kind !== "fact" ? (
          <input
            type="date"
            aria-label={kind === "task" ? "Due" : "Date"}
            value={onDate}
            onChange={(e) => setOnDate(e.target.value)}
          />
        ) : null}
        <button type="submit">Add</button>
      </form>
    </section>
  );
}

const KIND_LABEL: Record<InterestKind, string> = { topic: "Topic", author: "Author", site: "Site" };

function InterestProfileSection({ api }: { api: Api }) {
  const [interests, setInterests] = useState<Interest[] | null>(null);
  const [kind, setKind] = useState<InterestKind>("topic");
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => setInterests((await api.interests()).interests), [api]);
  useEffect(() => {
    load().catch((e: Error) => setError(e.message));
  }, [load]);
  async function correct(k: InterestKind, name: string, correction: number | null) {
    try {
      setError(null);
      await api.correctInterest(k, name, correction);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function add(event: FormEvent, correction: number) {
    event.preventDefault();
    if (!key.trim()) return;
    await correct(kind, key.trim(), correction);
    setKey("");
  }
  return (
    <section
      aria-labelledby="interest-profile"
      id="interest-profile-section"
      className="settings-section"
    >
      <h2 id="interest-profile">Interest profile</h2>
      <p className="muted">
        <small>
          Learned from what you save, read, highlight, accept, decline and dismiss. Your corrections
          win over what was learned.
        </small>
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {interests?.length === 0 ? <p className="muted">Nothing learned yet.</p> : null}
      {interests && interests.length > 0 ? (
        <ul className="interest-rows">
          {interests.map((i) => (
            <li key={i.id} aria-label={`${KIND_LABEL[i.kind]} ${i.key}`} className="interest-row">
              <span className="card-kind">{KIND_LABEL[i.kind]}</span>
              <strong className="grow">{i.key}</strong>
              <span className="interest-weight">
                {i.weight >= 0 ? "+" : ""}
                {i.weight.toFixed(2)}
              </span>
              <small className="muted">
                {i.correction !== null ? "set by you" : `learned from ${i.evidence} signals`}
              </small>
              <span className="interest-actions">
                <button
                  type="button"
                  className="small"
                  onClick={() => void correct(i.kind, i.key, 1)}
                >
                  More
                </button>
                <button
                  type="button"
                  className="small"
                  onClick={() => void correct(i.kind, i.key, -1)}
                >
                  Less
                </button>
                {i.correction !== null ? (
                  <button
                    type="button"
                    className="quiet-action"
                    onClick={() => void correct(i.kind, i.key, null)}
                  >
                    Use learned
                  </button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <form
        onSubmit={(e) => void add(e, 1)}
        className="inline-form"
        aria-label="Correct an interest"
      >
        <select
          aria-label="Kind"
          value={kind}
          onChange={(e) => setKind(e.target.value as InterestKind)}
        >
          {(Object.keys(KIND_LABEL) as InterestKind[]).map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
        <input aria-label="Name" value={key} onChange={(e) => setKey(e.target.value)} />
        <button type="submit">Want more</button>
        <button type="button" onClick={(e) => void add(e, -1)}>
          Want less
        </button>
      </form>
    </section>
  );
}

/** The app's keyboard shortcuts (handled in `Shell.tsx` and `Library.tsx`). */
const SHORTCUTS: [string, string][] = [
  ["/", "Search"],
  ["n", "Add"],
  ["j / k", "Next and previous row in the Library"],
  ["Enter", "Open the focused row"],
  ["e", "Mark the focused Reading row Done"],
  ["a", "Archive the focused row to the Stacks"],
  ["Escape", "Close a menu or dialog"],
];

/** Periodicals' own keys, Feedbin's (handled in `Periodicals.tsx`, decision 439). */
const PERIODICALS_SHORTCUTS: [string, string][] = [
  ["j / ↓", "Open the next entry"],
  ["k / ↑", "Open the previous entry"],
  ["m", "Mark the open entry read or unread"],
  ["s", "Save the open entry to the Library"],
  ["v", "Open the original page"],
  ["c", "Switch between the feed's version and the full page"],
  ["Shift+A", "Mark all as read"],
  ["r", "Check for new entries"],
  ["Escape", "Back to the list (on a phone)"],
];

function ShortcutList({ shortcuts }: { shortcuts: [string, string][] }) {
  return (
    <dl className="shortcut-list">
      {shortcuts.map(([keys, what]) => (
        <div key={keys}>
          <dt>
            {keys.split(" / ").map((k, i) => (
              <span key={k}>
                {i > 0 ? " / " : null}
                <kbd>{k}</kbd>
              </span>
            ))}
          </dt>
          <dd>{what}</dd>
        </div>
      ))}
    </dl>
  );
}

const SECTIONS: [string, string][] = [
  ["card-section", "Your card"],
  ["appearance-section", "Appearance"],
  ["reading-section", "Reading"],
  ["librarian-section", "The Librarian"],
  ["publicist-section", "The Publicist"],
  ["budget-section", "Budget"],
  ["connectors-section", "Connectors"],
  ["owner-memory-section", "About you"],
  ["interest-profile-section", "Interest profile"],
  ["librarian-runs-section", "The Librarian's runs"],
  ["shortcuts-section", "Keyboard shortcuts"],
  ["about-build-section", "About this build"],
];

/** Membership settings, notes and the interest profile. */
export function MembershipPage({ api }: { api: Api }) {
  const [membership, setMembership] = useState<Membership | null>(null);
  const [interests, setInterestsText] = useState("");
  const [exclusions, setExclusions] = useState("");
  const [boldness, setBoldness] = useState<MembershipSettings["boldness"]>("balanced");
  const [frequency, setFrequency] = useState<MembershipSettings["bulletinFrequency"]>("daily");
  const [push, setPush] = useState(false);
  const [recall, setRecall] = useState(true);
  const [budget, setBudget] = useState("");
  const [notes, setNotes] = useState("");
  const [connectors, setConnectors] = useState<Record<string, Record<string, string>>>({});
  const [publicist, setPublicist] = useState<PublicistSettings>({
    formats: ["x", "linkedin", "article"],
    pitchesPerWeek: 3,
    notes: "",
  });
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // The form as last loaded or saved, to tell whether there are changes to save.
  const [saved, setSaved] = useState<string | null>(null);

  const show = useCallback((m: Membership) => {
    setMembership(m);
    setInterestsText(m.settings.interests.join("\n"));
    setExclusions(m.settings.exclusions.join("\n"));
    setBoldness(m.settings.boldness);
    setFrequency(m.settings.bulletinFrequency);
    setPush(m.settings.pushNotifications);
    setRecall(m.settings.recall);
    setBudget(String(m.budgetEur));
    setNotes(m.notes);
    setConnectors(m.settings.connectors);
    setPublicist(m.settings.publicist);
    setSaved(null);
  }, []);
  useEffect(() => {
    void attempt;
    setError(null);
    api
      .membership()
      .then(show)
      .catch((e: Error) => setError(e.message));
  }, [api, show, attempt]);

  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      setError(null);
      setStatus(null);
      const budgetEur = Number(budget);
      show(
        await api.updateMembership({
          settings: {
            interests: lines(interests),
            exclusions: lines(exclusions),
            boldness,
            bulletinFrequency: frequency,
            pushNotifications: push,
            recall,
            connectors,
            publicist,
          },
          ...(Number.isFinite(budgetEur) && budget !== "" ? { budgetEur } : {}),
          notes,
        }),
      );
      setStatus("Saved. The Librarian and the Publicist follow these from their next run.");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const snapshot = JSON.stringify([
    interests,
    exclusions,
    boldness,
    frequency,
    push,
    recall,
    budget,
    notes,
    connectors,
    publicist,
  ]);
  const dirty = saved !== null && snapshot !== saved;
  useEffect(() => {
    if (membership && saved === null) setSaved(snapshot);
  }, [membership, saved, snapshot]);

  if (!membership)
    return (
      <div className="settings-page">
        <PageHeader title="Membership" />
        {error ? <Failure message={error} onRetry={() => setAttempt((n) => n + 1)} /> : <Loading />}
      </div>
    );
  return (
    <div className="settings-page">
      <PageHeader title="Membership" />
      <div className="settings-layout">
        <nav aria-label="Membership sections" className="settings-contents">
          <ul>
            {SECTIONS.filter(
              ([id]) => id !== "connectors-section" || membership.connectorSections.length > 0,
            ).map(([id, label]) => (
              <li key={id}>
                <a href={`#${id}`}>{label}</a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="settings-main">
          <MembershipCardSection api={api} />
          <p className="muted settings-intro">
            Your preferences and notes to the Librarian and the Publicist. They read your notes on
            every run; what the Librarian knows about you, only when it answers you.
          </p>
          <div id="appearance-section">
            <AppearanceSetting />
          </div>
          <div id="reading-section">
            <ReadingSetting />
          </div>
          <form onSubmit={save} className="settings">
            <fieldset aria-label="Librarian" id="librarian-section">
              <legend>The Librarian</legend>
              <label>
                Interests (one per line)
                <textarea
                  rows={3}
                  value={interests}
                  onChange={(e) => setInterestsText(e.target.value)}
                />
              </label>
              <label>
                Exclusions: subjects, sites or authors never to suggest (one per line)
                <textarea
                  rows={3}
                  value={exclusions}
                  onChange={(e) => setExclusions(e.target.value)}
                />
              </label>
              <div className="field-row">
                <label>
                  How bold the Librarian may be
                  <select
                    value={boldness}
                    onChange={(e) => setBoldness(e.target.value as MembershipSettings["boldness"])}
                  >
                    <option value="cautious">Cautious</option>
                    <option value="balanced">Balanced</option>
                    <option value="bold">Bold</option>
                  </select>
                </label>
                <label>
                  Bulletin frequency
                  <select
                    value={frequency}
                    onChange={(e) =>
                      setFrequency(e.target.value as MembershipSettings["bulletinFrequency"])
                    }
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                  </select>
                </label>
              </div>
              <label className="check">
                <input type="checkbox" checked={push} onChange={(e) => setPush(e.target.checked)} />
                At most one push notification a day
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={recall}
                  onChange={(e) => setRecall(e.target.checked)}
                />
                Recall cards: up to two questions a day on what you highlighted
              </label>
              <label>
                Notes to the Librarian
                <textarea rows={6} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </label>
            </fieldset>
            <fieldset aria-label="Publicist" id="publicist-section">
              <legend>The Publicist</legend>
              <p className="muted">
                <small>
                  Pitches follow how much you read and highlight: none in a quiet week, up to the
                  number below in a busy one.
                </small>
              </p>
              <div className="check-row">
                {(Object.keys(FORMAT_LABEL) as PitchFormat[]).map((format) => (
                  <label key={format} className="check">
                    <input
                      type="checkbox"
                      checked={publicist.formats.includes(format)}
                      disabled={
                        publicist.formats.length === 1 && publicist.formats.includes(format)
                      }
                      onChange={(e) =>
                        setPublicist((p) => ({
                          ...p,
                          formats: e.target.checked
                            ? [...p.formats, format]
                            : p.formats.filter((f) => f !== format),
                        }))
                      }
                    />
                    {FORMAT_LABEL[format]}
                  </label>
                ))}
              </div>
              <label className="narrow-field">
                Most pitches a week
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={publicist.pitchesPerWeek}
                  onChange={(e) =>
                    setPublicist((p) => ({
                      ...p,
                      pitchesPerWeek: Math.max(
                        0,
                        Math.min(10, Math.round(Number(e.target.value) || 0)),
                      ),
                    }))
                  }
                />
              </label>
              <label>
                Notes to the Publicist
                <textarea
                  rows={3}
                  value={publicist.notes}
                  onChange={(e) => setPublicist((p) => ({ ...p, notes: e.target.value }))}
                />
              </label>
            </fieldset>
            <fieldset aria-label="Budget" id="budget-section">
              <legend>Budget</legend>
              <label className="narrow-field">
                Monthly budget (EUR)
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                />
              </label>
              <p className="muted">
                <small>
                  At the limit, saves are still summarised and Encyclopedia pages wait for the next
                  month.
                </small>
              </p>
            </fieldset>
            {membership.connectorSections.length > 0 ? (
              <div id="connectors-section">
                {membership.connectorSections.map((section) => (
                  <fieldset key={section.kind}>
                    <legend>{section.label}</legend>
                    {section.fields.map((field) => (
                      <label key={field.name}>
                        {field.label}
                        <input
                          type={field.type === "url" ? "url" : "text"}
                          value={connectors[section.kind]?.[field.name] ?? ""}
                          onChange={(e) =>
                            setConnectors((all) => ({
                              ...all,
                              [section.kind]: {
                                ...all[section.kind],
                                [field.name]: e.target.value,
                              },
                            }))
                          }
                        />
                        {field.help ? <small className="muted">{field.help}</small> : null}
                      </label>
                    ))}
                  </fieldset>
                ))}
              </div>
            ) : null}
            <div className={dirty ? "save-bar dirty" : "save-bar"}>
              {error ? (
                <p role="alert">{error}</p>
              ) : status && !dirty ? (
                <p role="status">{status}</p>
              ) : (
                <p className="muted">{dirty ? "Unsaved changes" : "All changes saved"}</p>
              )}
              <button type="submit" className="primary" disabled={!dirty}>
                Save
              </button>
            </div>
          </form>
          <OwnerMemorySection api={api} />
          <InterestProfileSection api={api} />
          <LibrarianRunsSection api={api} />
          <section aria-labelledby="shortcuts" id="shortcuts-section" className="settings-section">
            <h2 id="shortcuts">Keyboard shortcuts</h2>
            <p className="muted">
              <small>They work anywhere except while typing in a field.</small>
            </p>
            <ShortcutList shortcuts={SHORTCUTS} />
            <h3>In Periodicals</h3>
            <ShortcutList shortcuts={PERIODICALS_SHORTCUTS} />
          </section>
          <section
            aria-labelledby="about-build"
            id="about-build-section"
            className="settings-section"
          >
            <h2 id="about-build">About this build</h2>
            <BuildInfo api={api} webCommit={config.commit} />
          </section>
        </div>
      </div>
    </div>
  );
}
