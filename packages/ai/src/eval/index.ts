/**
 * Evaluation sets and their scoring (docs/architecture.md, "Evaluation sets"; decision 31). Each
 * workload has a small golden set in `packages/ai/eval/<workload>.json`; `pnpm --filter
 * @library/ai eval <workload> --model <candidate>` scores a candidate model against it. The
 * result chooses the model behind each alias, sets thresholds, and catches regressions.
 */

import { escalationMessages } from "../cascade.ts";
import { conceptQuestions, writeConceptPage } from "../concepts.ts";
import { enrichmentQuestions, Renditions, summariseMessages } from "../enrich.ts";
import {
  explainMessages,
  findQuote,
  type LinkCandidate,
  type LinkSource,
  linkQuestions,
  parseExplanations,
  STARTER_RELATION_TYPES,
} from "../links.ts";
import { watchTranscript } from "../media.ts";
import { type Models, parseJsonReply, type Questions } from "../models.ts";
import type { Workload } from "../workloads.ts";

export interface Score {
  workload: Workload;
  model: string;
  cases: number;
  /** The headline number, from 0 to 1. */
  score: number;
  metrics: Record<string, number>;
  /** One line per case that lost points, to read what went wrong. */
  failures: string[];
  /** Settings the run suggests, such as decision thresholds. */
  suggestions: Record<string, number>;
}

const mean = (values: number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
const round = (n: number) => Math.round(n * 1000) / 1000;

/** A replayed run asked for a reply that was never recorded: the run itself is wrong. */
export class MissingRecording extends Error {}

/**
 * Why a case got no usable reply, short enough for one line of the report. A failed call or a
 * malformed reply costs that case its points; only a missing recording ends the run.
 */
function reason(error: unknown): string {
  if (error instanceof MissingRecording) throw error;
  return (error instanceof Error ? error.message : String(error))
    .replace(/\s+/g, " ")
    .slice(0, 160);
}

// ---------------------------------------------------------------------------------------------
// decide

/**
 * Decision cases are stored as the inputs production code turns into questions, so the set always
 * asks exactly what enrichment, linking and concept filing ask.
 */
export type DecideCase = { id: string; expected: Record<string, unknown> } & (
  | {
      kind: "enrichment";
      item: { title: string; url: string; type: string; typeSettled: boolean; text: string };
      summary: string;
      keyPoints: string[];
      tags: string[];
      topics: string[];
      ownerTopics?: string[];
    }
  | { kind: "links"; source: LinkSource; candidates: LinkCandidate[] }
  | {
      kind: "concepts";
      passage: { quote: string; note: string | null; itemTitle: string | null };
      concepts: { title: string; description: string }[];
    }
);

export interface DecideSet {
  cases: DecideCase[];
}

export function decideCase(c: DecideCase): { state: string; questions: Questions } {
  if (c.kind === "enrichment")
    return enrichmentQuestions(
      { ...c.item, site: new URL(c.item.url).hostname, language: null },
      { summary: c.summary, keyPoints: c.keyPoints, tags: c.tags },
      c.topics,
      { topics: c.ownerTopics ?? [] },
    );
  if (c.kind === "links") return linkQuestions(c.source, c.candidates, STARTER_RELATION_TYPES);
  return conceptQuestions(c.passage, c.concepts);
}

/** Accuracy, and per threshold how many answers would be accepted and how many of those are right. */
export async function scoreDecide(models: Models, set: DecideSet, model: string): Promise<Score> {
  const outcomes: { kind: string; correct: boolean; confidence: number }[] = [];
  const failures: string[] = [];
  for (const c of set.cases) {
    const { state, questions } = decideCase(c);
    let answers: Awaited<ReturnType<Models["decide"]>> = {};
    try {
      answers = await models.decide(state, questions, "essential");
    } catch (error) {
      // A failed or malformed reply costs the case its answers instead of ending the run.
      failures.push(`${c.id}: no answers (${reason(error)})`);
    }
    for (const [name, expected] of Object.entries(c.expected)) {
      const answer = answers[name];
      const correct = answer !== undefined && answer.value === expected;
      outcomes.push({
        kind: name.replace(/_\d+$/, ""),
        correct,
        confidence: answer?.confidence ?? 0,
      });
      if (!correct)
        failures.push(
          `${c.id}/${name}: expected ${String(expected)}, got ${String(answer?.value)} (${round(answer?.confidence ?? 0)})`,
        );
    }
  }
  const metrics: Record<string, number> = {
    accuracy: round(mean(outcomes.map((o) => (o.correct ? 1 : 0)))),
  };
  const suggestions: Record<string, number> = {};
  for (const kind of [...new Set(outcomes.map((o) => o.kind))]) {
    const ofKind = outcomes.filter((o) => o.kind === kind);
    metrics[`accuracy.${kind}`] = round(mean(ofKind.map((o) => (o.correct ? 1 : 0))));
    // The lowest threshold at which accepted answers are at least 95% right: below it, escalate.
    for (const threshold of [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 0.99]) {
      const accepted = ofKind.filter((o) => o.confidence >= threshold);
      if (!accepted.length) continue;
      const precision = mean(accepted.map((o) => (o.correct ? 1 : 0)));
      if (precision >= 0.95 && suggestions[kind] === undefined) {
        suggestions[kind] = threshold;
        metrics[`accepted.${kind}`] = round(accepted.length / ofKind.length);
      }
    }
  }
  return {
    workload: "decide",
    model,
    cases: set.cases.length,
    score: metrics.accuracy ?? 0,
    metrics,
    failures,
    suggestions,
  };
}

// ---------------------------------------------------------------------------------------------
// embed

export interface EmbedSet {
  documents: { id: string; text: string }[];
  queries: { text: string; relevant: string[] }[];
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += (a[i] ?? 0) * (b[i] ?? 0);
    na += (a[i] ?? 0) ** 2;
    nb += (b[i] ?? 0) ** 2;
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

/** Recall at 1 and 3 and mean reciprocal rank; suggests the similarity cut-off for search. */
export async function scoreEmbed(models: Models, set: EmbedSet, model: string): Promise<Score> {
  const documentVectors: number[][] = [];
  const queryVectors: number[][] = [];
  try {
    for (let i = 0; i < set.documents.length; i += 16)
      documentVectors.push(
        ...(await models.embed(
          set.documents.slice(i, i + 16).map((d) => d.text),
          "essential",
        )),
      );
    for (let i = 0; i < set.queries.length; i += 16)
      queryVectors.push(
        ...(await models.embed(
          set.queries.slice(i, i + 16).map((q) => q.text),
          "essential",
        )),
      );
  } catch (error) {
    // Every query is ranked against every document, so without all the vectors nothing scores.
    return {
      workload: "embed",
      model,
      cases: set.queries.length,
      score: 0,
      metrics: { mrr: 0 },
      failures: [`no vectors (${reason(error)})`],
      suggestions: {},
    };
  }
  const recall1: number[] = [];
  const recall3: number[] = [];
  const rr: number[] = [];
  const pairs: { similarity: number; relevant: boolean }[] = [];
  const failures: string[] = [];
  set.queries.forEach((query, qi) => {
    const ranked = set.documents
      .map((d, di) => ({
        id: d.id,
        similarity: cosine(queryVectors[qi] as number[], documentVectors[di] as number[]),
      }))
      .sort((a, b) => b.similarity - a.similarity);
    for (const r of ranked)
      pairs.push({ similarity: r.similarity, relevant: query.relevant.includes(r.id) });
    const firstRelevant = ranked.findIndex((r) => query.relevant.includes(r.id));
    recall1.push(query.relevant.includes(ranked[0]?.id ?? "") ? 1 : 0);
    recall3.push(ranked.slice(0, 3).some((r) => query.relevant.includes(r.id)) ? 1 : 0);
    rr.push(firstRelevant >= 0 ? 1 / (firstRelevant + 1) : 0);
    if (firstRelevant !== 0)
      failures.push(
        `"${query.text}": first relevant at rank ${firstRelevant + 1}, top was ${ranked[0]?.id}`,
      );
  });
  // The cut-off that best separates relevant from irrelevant pairs (highest F1).
  let best = { threshold: 0.5, f1: -1 };
  for (let t = 0.2; t <= 0.9; t += 0.01) {
    const tp = pairs.filter((p) => p.relevant && p.similarity >= t).length;
    const fp = pairs.filter((p) => !p.relevant && p.similarity >= t).length;
    const fn = pairs.filter((p) => p.relevant && p.similarity < t).length;
    const f1 = tp ? (2 * tp) / (2 * tp + fp + fn) : 0;
    if (f1 > best.f1) best = { threshold: round(t), f1 };
  }
  const metrics = {
    mrr: round(mean(rr)),
    "recall@1": round(mean(recall1)),
    "recall@3": round(mean(recall3)),
    "cutoff.f1": round(best.f1),
  };
  return {
    workload: "embed",
    model,
    cases: set.queries.length,
    score: metrics.mrr,
    metrics,
    failures,
    suggestions: { minSimilarity: best.threshold },
  };
}

// ---------------------------------------------------------------------------------------------
// summarise

export interface SummariseSet {
  cases: {
    id: string;
    item: { title: string; url: string; type: string; text: string };
    owner: { topics: string[]; recent: string[] };
    expect: { language: string; mentions: string[] };
  }[];
}

export async function scoreSummarise(
  models: Models,
  set: SummariseSet,
  model: string,
): Promise<Score> {
  const scores: number[] = [];
  const parts = {
    valid: [] as number[],
    language: [] as number[],
    keyPoints: [] as number[],
    coverage: [] as number[],
    addressed: [] as number[],
  };
  const failures: string[] = [];
  for (const c of set.cases) {
    const input = {
      ...c.item,
      site: new URL(c.item.url).hostname,
      typeSettled: true,
      language: null,
    };
    let parsed: Renditions | null = null;
    try {
      parsed = Renditions.parse(
        await models.chatJson("summarise", summariseMessages(input, c.owner), "standard", {
          maxTokens: 1200,
        }),
      );
    } catch (error) {
      failures.push(`${c.id}: invalid reply (${reason(error)})`);
    }
    if (!parsed) {
      for (const list of Object.values(parts)) list.push(0);
      scores.push(0);
      continue;
    }
    const text = `${parsed.summary}\n${parsed.keyPoints.join("\n")}`.toLowerCase();
    const language = parsed.language.toLowerCase().startsWith(c.expect.language) ? 1 : 0;
    const keyPoints = parsed.keyPoints.length >= 3 && parsed.keyPoints.length <= 7 ? 1 : 0;
    const coverage = mean(c.expect.mentions.map((m) => (text.includes(m.toLowerCase()) ? 1 : 0)));
    const addressed = /\byou(r)?\b|\bje\b|\bjouw\b|\bvous\b|\bdu\b|\bdein/i.test(
      parsed.whyItMatters,
    )
      ? 1
      : 0;
    parts.valid.push(1);
    parts.language.push(language);
    parts.keyPoints.push(keyPoints);
    parts.coverage.push(coverage);
    parts.addressed.push(addressed);
    const score = 0.2 * 1 + 0.25 * language + 0.15 * keyPoints + 0.3 * coverage + 0.1 * addressed;
    scores.push(score);
    if (score < 1)
      failures.push(
        `${c.id}: language ${parsed.language}, ${parsed.keyPoints.length} key points, coverage ${round(coverage)}, addressed ${addressed}`,
      );
  }
  const metrics = Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, round(mean(v))]));
  return {
    workload: "summarise",
    model,
    cases: set.cases.length,
    score: round(mean(scores)),
    metrics,
    failures,
    suggestions: {},
  };
}

// ---------------------------------------------------------------------------------------------
// relate

export interface RelateSet {
  relationTypes: { key: string; name: string; definition: string }[];
  cases: {
    id: string;
    a: string;
    b: string;
    /** The relation from A to B, or null when they should not be linked. */
    relation: string | null;
  }[];
  concepts: { id: string; title: string; passages: string[] }[];
}

/**
 * The generative side of linking: classifying a pair the decision model was unsure of, then
 * explaining it with exact quotes; and writing concept pages that cite their passages.
 */
export async function scoreRelate(models: Models, set: RelateSet, model: string): Promise<Score> {
  const failures: string[] = [];
  const classification: number[] = [];
  const quotes: number[] = [];
  const sentences: number[] = [];
  for (const c of set.cases) {
    const source: LinkSource = { quote: c.a, note: null, itemTitle: null };
    const target: LinkCandidate = { kind: "highlight", id: c.id, title: null, text: c.b };
    // The question the cascade escalates to relate when the decision model is unsure.
    const { state, questions } = linkQuestions(source, [target], set.relationTypes);
    let reply: Record<string, { answer: unknown } | undefined> = {};
    try {
      reply = parseJsonReply(
        await models.chat("relate", escalationMessages(state, questions), "optional", {
          maxTokens: 300,
        }),
      ) as Record<string, { answer: unknown }>;
    } catch (error) {
      failures.push(`${c.id}: invalid classification (${reason(error)})`);
    }
    const related = reply.related_0?.answer === true || reply.related_0?.answer === "true";
    const relation = reply.relation_0?.answer;
    const correct = c.relation === null ? !related : related && relation === c.relation;
    classification.push(correct ? 1 : 0);
    if (!correct)
      failures.push(
        `${c.id}: expected ${c.relation ?? "no link"}, got ${related ? String(relation) : "no link"}`,
      );
    if (c.relation === null) continue;
    const name = set.relationTypes.find((t) => t.key === c.relation)?.name ?? c.relation;
    let entry: { explanation: string; sourceQuote: string; targetQuote: string } | undefined;
    try {
      entry = parseExplanations(
        await models.chatJson(
          "relate",
          explainMessages(source, [{ pair: 0, relation: name, target }]),
          "optional",
          {
            maxTokens: 550,
          },
        ),
      ).links.find((l) => l.pair === 0);
    } catch (error) {
      failures.push(`${c.id}: invalid explanation (${reason(error)})`);
    }
    const ok = Boolean(
      entry && findQuote(entry.sourceQuote, c.a) && findQuote(entry.targetQuote, c.b),
    );
    quotes.push(ok ? 1 : 0);
    if (entry && !ok) failures.push(`${c.id}: evidence quotes not found in the passages`);
    const oneSentence =
      (entry?.explanation ?? "")
        .trim()
        .split(/(?<=[.!?])\s+/)
        .filter(Boolean).length === 1;
    sentences.push(oneSentence ? 1 : 0);
  }
  const citations: number[] = [];
  for (const concept of set.concepts) {
    let body = "";
    try {
      body = await writeConceptPage(
        models,
        { title: concept.title, description: "" },
        concept.passages.map((quote, i) => ({
          id: `${concept.id}-${i}`,
          quote,
          note: null,
          itemTitle: null,
        })),
      );
    } catch (error) {
      failures.push(`${concept.id}: no concept page (${reason(error)})`);
    }
    const cited =
      concept.passages.filter((_, i) => body.includes(`[${i + 1}]`)).length /
      concept.passages.length;
    citations.push(cited);
    if (cited < 1) failures.push(`${concept.id}: cited ${round(cited * 100)}% of passages`);
  }
  const metrics = {
    classification: round(mean(classification)),
    evidenceQuotes: round(mean(quotes)),
    oneSentence: round(mean(sentences)),
    conceptCitations: round(mean(citations)),
  };
  return {
    workload: "relate",
    model,
    cases: set.cases.length + set.concepts.length,
    score: round(
      0.4 * metrics.classification +
        0.3 * metrics.evidenceQuotes +
        0.1 * metrics.oneSentence +
        0.2 * metrics.conceptCitations,
    ),
    metrics,
    failures,
    suggestions: {},
  };
}

// ---------------------------------------------------------------------------------------------
// repair, watch, agent: generative workloads scored on what their output must contain

export interface MentionSet {
  cases: {
    id: string;
    messages: { role: "system" | "user"; content: string }[];
    mentions: string[];
  }[];
}

/** Share of the required phrases each reply contains (repair: lines of the expected Markdown). */
export async function scoreMentions(
  models: Models,
  workload: Workload,
  set: MentionSet,
  model: string,
): Promise<Score> {
  const coverage: number[] = [];
  const failures: string[] = [];
  for (const c of set.cases) {
    let text = "";
    try {
      text = await models.chat(workload, c.messages, "standard", { maxTokens: 4000 });
    } catch (error) {
      failures.push(`${c.id}: no reply (${reason(error)})`);
    }
    const reply = normaliseText(text);
    const found = c.mentions.filter((m) => reply.includes(normaliseText(m)));
    coverage.push(found.length / (c.mentions.length || 1));
    const missing = c.mentions.filter((m) => !found.includes(m));
    if (missing.length && text)
      failures.push(
        `${c.id}: missing ${missing
          .slice(0, 3)
          .map((m) => JSON.stringify(m.slice(0, 60)))
          .join(", ")}${missing.length > 3 ? ` and ${missing.length - 3} more` : ""}`,
      );
  }
  return {
    workload,
    model,
    cases: set.cases.length,
    score: round(mean(coverage)),
    metrics: { coverage: round(mean(coverage)) },
    failures,
    suggestions: {},
  };
}

export function normaliseText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[*_`#>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** A Markdown table of scores, for the job summary. */
export function report(score: Score): string {
  const lines = [
    `### ${score.workload}: ${score.model}`,
    "",
    `Score **${score.score}** over ${score.cases} cases.`,
    "",
    "| Metric | Value |",
    "|---|---|",
    ...Object.entries(score.metrics).map(([k, v]) => `| ${k} | ${v} |`),
  ];
  if (Object.keys(score.suggestions).length)
    lines.push(
      "",
      "Suggested settings:",
      ...Object.entries(score.suggestions).map(([k, v]) => `- ${k}: ${v}`),
    );
  if (score.failures.length)
    lines.push(
      "",
      "<details><summary>Cases that lost points</summary>",
      "",
      ...score.failures.map((f) => `- ${f}`),
      "",
      "</details>",
    );
  return lines.join("\n");
}

// ---------------------------------------------------------------------------------------------
// watch and transcribe: what a transcript must contain

export interface MediaSet {
  cases: { id: string; url: string; mentions: string[] }[];
}

/**
 * Share of the required phrases each transcript contains. `watch` transcribes the video at the
 * address with the video model; `transcribe` sends the first piece of the audio file, which
 * `load` fetches, to the speech model.
 */
export async function scoreTranscripts(
  models: Models,
  workload: "watch" | "transcribe",
  set: MediaSet,
  model: string,
  load: (url: string) => Promise<Uint8Array>,
): Promise<Score> {
  const coverage: number[] = [];
  const failures: string[] = [];
  for (const c of set.cases) {
    let text = "";
    try {
      if (workload === "watch")
        text = (await watchTranscript(models, c.url, "standard")).cues.map((q) => q.text).join(" ");
      else {
        const audio = await load(c.url);
        const piece = audio.subarray(0, models.transcribeChunkBytes);
        text = (await models.transcribe(piece, "standard")).cues.map((q) => q.text).join(" ");
      }
    } catch (error) {
      failures.push(`${c.id}: ${reason(error)}`);
    }
    const reply = normaliseText(text);
    const found = c.mentions.filter((m) => reply.includes(normaliseText(m)));
    coverage.push(found.length / (c.mentions.length || 1));
    const missing = c.mentions.filter((m) => !found.includes(m));
    if (missing.length && text)
      failures.push(`${c.id}: missing ${missing.map((m) => JSON.stringify(m)).join(", ")}`);
  }
  return {
    workload,
    model,
    cases: set.cases.length,
    score: round(mean(coverage)),
    metrics: { coverage: round(mean(coverage)) },
    failures,
    suggestions: {},
  };
}
