/**
 * Membership: the owner's settings for the Librarian, the Notes to the Librarian, connectors'
 * account-level settings, and the learned interest profile with the owner's corrections.
 * Everything here is loaded on every run of the Librarian.
 */
import {
  FORMAT_LABEL,
  type Interest,
  type InterestKind,
  type Membership,
  type MembershipSettings,
  type PitchFormat,
  type PublicistSettings,
} from "@library/schema";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { AppearanceSetting } from "./Appearance";
import type { Api } from "./api";
import { BuildInfo } from "./BuildInfo";
import { config } from "./config";
import { PageHeader } from "./Layout";

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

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
    <section aria-label="Interest profile">
      <h2>Interest profile</h2>
      <p>
        <small>
          Learned from what you save, read, highlight, accept, decline and dismiss. Your corrections
          win over what was learned.
        </small>
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {interests?.length === 0 ? <p>Nothing learned yet.</p> : null}
      <ul className="cards">
        {interests?.map((i) => (
          <li key={i.id} aria-label={`${KIND_LABEL[i.kind]} ${i.key}`}>
            {KIND_LABEL[i.kind]}: <strong>{i.key}</strong> {i.weight >= 0 ? "+" : ""}
            {i.weight.toFixed(2)}{" "}
            <small>
              {i.correction !== null ? "set by you" : `learned from ${i.evidence} signals`}
            </small>{" "}
            <button type="button" onClick={() => void correct(i.kind, i.key, 1)}>
              More
            </button>{" "}
            <button type="button" onClick={() => void correct(i.kind, i.key, -1)}>
              Less
            </button>
            {i.correction !== null ? (
              <>
                {" "}
                <button type="button" onClick={() => void correct(i.kind, i.key, null)}>
                  Use learned
                </button>
              </>
            ) : null}
          </li>
        ))}
      </ul>
      <form onSubmit={(e) => void add(e, 1)}>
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
        </select>{" "}
        <input aria-label="Name" value={key} onChange={(e) => setKey(e.target.value)} />{" "}
        <button type="submit">Want more</button>{" "}
        <button type="button" onClick={(e) => void add(e, -1)}>
          Want less
        </button>
      </form>
    </section>
  );
}

/** Membership settings, notes and the interest profile. */
export function MembershipPage({ api }: { api: Api }) {
  const [membership, setMembership] = useState<Membership | null>(null);
  const [interests, setInterestsText] = useState("");
  const [exclusions, setExclusions] = useState("");
  const [boldness, setBoldness] = useState<MembershipSettings["boldness"]>("balanced");
  const [frequency, setFrequency] = useState<MembershipSettings["bulletinFrequency"]>("daily");
  const [push, setPush] = useState(false);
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

  const show = useCallback((m: Membership) => {
    setMembership(m);
    setInterestsText(m.settings.interests.join("\n"));
    setExclusions(m.settings.exclusions.join("\n"));
    setBoldness(m.settings.boldness);
    setFrequency(m.settings.bulletinFrequency);
    setPush(m.settings.pushNotifications);
    setBudget(String(m.budgetEur));
    setNotes(m.notes);
    setConnectors(m.settings.connectors);
    setPublicist(m.settings.publicist);
  }, []);
  useEffect(() => {
    api
      .membership()
      .then(show)
      .catch((e: Error) => setError(e.message));
  }, [api, show]);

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

  if (!membership)
    return (
      <div>
        <PageHeader title="Membership" />
        <AppearanceSetting />
        {error ? <p role="alert">{error}</p> : <p>Loading…</p>}
      </div>
    );
  return (
    <div>
      <PageHeader
        title="Membership"
        lede="Your preferences and notes to the Librarian and the Publicist. They read all of it on every run."
      />
      <AppearanceSetting />
      <form onSubmit={save} className="stack-form settings">
        <fieldset aria-label="Librarian" className="stack-form">
          <legend>The Librarian</legend>
          <label>
            Interests (one per line)
            <br />
            <textarea
              rows={3}
              value={interests}
              onChange={(e) => setInterestsText(e.target.value)}
            />
          </label>
          <label>
            Exclusions: subjects, sites or authors never to suggest (one per line)
            <br />
            <textarea rows={3} value={exclusions} onChange={(e) => setExclusions(e.target.value)} />
          </label>
          <label>
            How bold the Librarian may be{" "}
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
            Bulletin frequency{" "}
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
          <label>
            <input type="checkbox" checked={push} onChange={(e) => setPush(e.target.checked)} /> At
            most one push notification a day
          </label>
          <label>
            Monthly budget (EUR){" "}
            <input
              type="number"
              min={0}
              step="0.5"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
            />
          </label>
          <label>
            Notes to the Librarian
            <br />
            <textarea rows={6} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
        </fieldset>
        <fieldset aria-label="Publicist" className="stack-form">
          <legend>The Publicist</legend>
          <p className="meta" style={{ margin: 0 }}>
            <small>
              Pitches follow how much you read and highlight: none in a quiet week, up to the number
              below in a busy one.
            </small>
          </p>
          {(Object.keys(FORMAT_LABEL) as PitchFormat[]).map((format) => (
            <label key={format}>
              <input
                type="checkbox"
                checked={publicist.formats.includes(format)}
                disabled={publicist.formats.length === 1 && publicist.formats.includes(format)}
                onChange={(e) =>
                  setPublicist((p) => ({
                    ...p,
                    formats: e.target.checked
                      ? [...p.formats, format]
                      : p.formats.filter((f) => f !== format),
                  }))
                }
              />{" "}
              {FORMAT_LABEL[format]}
            </label>
          ))}
          <label>
            Most pitches a week{" "}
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
            <br />
            <textarea
              rows={3}
              value={publicist.notes}
              onChange={(e) => setPublicist((p) => ({ ...p, notes: e.target.value }))}
            />
          </label>
        </fieldset>
        {membership.connectorSections.map((section) => (
          <fieldset key={section.kind} className="stack-form">
            <legend>{section.label}</legend>
            {section.fields.map((field) => (
              <label key={field.name}>
                {field.label}{" "}
                <input
                  type={field.type === "url" ? "url" : "text"}
                  value={connectors[section.kind]?.[field.name] ?? ""}
                  onChange={(e) =>
                    setConnectors((all) => ({
                      ...all,
                      [section.kind]: { ...all[section.kind], [field.name]: e.target.value },
                    }))
                  }
                />
                {field.help ? <small> {field.help}</small> : null}
              </label>
            ))}
          </fieldset>
        ))}
        <div className="save-bar">
          <button type="submit">Save</button>
        </div>
        {status ? <p role="status">{status}</p> : null}
        {error ? <p role="alert">{error}</p> : null}
      </form>
      <InterestProfileSection api={api} />
      <section aria-labelledby="about-build" className="settings-section">
        <h2 id="about-build">About this build</h2>
        <BuildInfo api={api} webCommit={config.commit} />
      </section>
    </div>
  );
}
