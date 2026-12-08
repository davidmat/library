/**
 * A stand-in for AI Gateway in tests (CLAUDE.md: model-dependent tests run offline). It answers
 * each workload in the reply shape the real models use, deterministically, and records every
 * request. Tests override answers per question name to drive the cascade down either path.
 */
import type { Runner } from "@library/ai";
import repairReply from "./fixtures/repair-response.json";

export type RawAnswer = Record<string, unknown>;

export interface Call {
  model: string;
  body: Record<string, unknown>;
  workload: string;
}

const DIMENSIONS = 1024;

/** A bag-of-words vector: texts sharing words are near each other. */
export function fakeEmbedding(text: string, synonyms: Record<string, string> = {}): number[] {
  const vector = new Array<number>(DIMENSIONS).fill(0);
  for (const raw of text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []) {
    const word = synonyms[raw] ?? raw;
    let hash = 2166136261;
    for (let i = 0; i < word.length; i++) hash = Math.imul(hash ^ word.charCodeAt(i), 16777619);
    vector[(hash >>> 0) % DIMENSIONS] = (vector[(hash >>> 0) % DIMENSIONS] ?? 0) + 1;
  }
  const norm = Math.hypot(...vector) || 1;
  return vector.map((v) => v / norm);
}

export class FakeGateway {
  calls: Call[] = [];
  /** Raw decision answers by question name (exact, or a prefix ending in "_"). */
  answers: Record<string, RawAnswer> = {};
  /** Replaces the summarise reply. */
  renditions: Record<string, unknown> = {
    summary: "An article about saving things to a library.",
    keyPoints: ["Saving should be one click.", "Snapshots keep the original."],
    whyItMatters: "You save a lot of articles, and this explains how to keep them.",
    language: "en",
    tags: ["Saving", "snapshots", "Web Archiving"],
    topics: ["Personal Knowledge Management"],
  };
  conceptTitle: string | null = "Saving Things";
  /** Words the embedding treats as the same, to stand in for meaning across languages. */
  synonyms: Record<string, string> = {};

  runner: Runner = async (model, body, workload) => {
    const b = body as Record<string, unknown>;
    this.calls.push({ model, body: b, workload });
    if (workload === "embed") {
      const texts = (b.text ?? b.input) as string[];
      return {
        shape: [texts.length, DIMENSIONS],
        data: texts.map((t) => fakeEmbedding(t, this.synonyms)),
      };
    }
    if (workload === "decide") return this.decide(b);
    if (workload === "repair") return repairReply;
    return this.chat(workload, b.messages as { role: string; content: string }[]);
  };

  /** A Workers AI binding for code that calls `env.AI.run` directly. */
  binding = {
    run: (
      model: string,
      body: unknown,
      options?: { gateway?: { metadata?: { workload?: string } } },
    ) => this.runner(model, body, (options?.gateway?.metadata?.workload ?? "summarise") as never),
  };

  callsFor(workload: string): Call[] {
    return this.calls.filter((c) => c.workload === workload);
  }

  private answerFor(name: string): RawAnswer | undefined {
    return this.answers[name] ?? this.answers[name.replace(/\d+$/, "")];
  }

  private decide(body: Record<string, unknown>) {
    const questions = body.questions as Record<string, { type: string; criteria?: unknown }>;
    const answers: Record<string, RawAnswer> = {};
    for (const [name, q] of Object.entries(questions)) {
      const override = this.answerFor(name);
      if (override) answers[name] = override;
      else if (q.type === "noul") answers[name] = { noul: 0.95 };
      else if (q.type === "choice") {
        const keys = Object.keys(q.criteria as Record<string, string>);
        answers[name] = { choice: keys[0], confidence: 0.95, probabilities: {} };
      } else answers[name] = { score: 3, confidence: 0.9, probabilities: {} };
    }
    return { answers, usage: { total_input_tokens: 400, total_output_tokens: 0 } };
  }

  private chat(workload: string, messages: { role: string; content: string }[]) {
    const system = messages[0]?.content ?? "";
    const user = messages.at(-1)?.content ?? "";
    let content: string;
    if (system.includes("bounded questions")) {
      // An escalation from the cascade: answer every question asked, confidently.
      const names = [
        ...user.matchAll(/^- (\w+) \(answer (true or false|one of ([^)]*)|the index[^)]*)\)/gm),
      ];
      const reply: Record<string, unknown> = {};
      for (const [, name, kind, options] of names) {
        const answer =
          kind === "true or false"
            ? (this.escalated[name as string] ?? true)
            : options
              ? JSON.parse(options.split(", ")[0] as string)
              : 2;
        reply[name as string] = { answer, confidence: 0.9 };
      }
      content = JSON.stringify(reply);
    } else if (workload === "summarise") {
      content = `\`\`\`json\n${JSON.stringify(this.renditions)}\n\`\`\``;
    } else if (system.includes("explain links")) {
      const a = /^A[^:\n]*:\n([\s\S]*?)\n\nPair /m.exec(user)?.[1] ?? "";
      const pairs = [
        ...user.matchAll(/^Pair (\d+):[^\n]*\nB\d+ [^\n]*:\n([\s\S]*?)(?=\n\nPair |$)/gm),
      ];
      content = JSON.stringify({
        links: pairs.map(([, pair, text]) => ({
          pair: Number(pair),
          keep: true,
          explanation: "Both passages describe saving pages. They agree.",
          sourceQuote: a.slice(0, 30),
          targetQuote: (text as string).slice(0, 30),
        })),
      });
    } else if (system.includes("share one specific idea")) {
      content = JSON.stringify({ title: this.conceptTitle, description: "Keeping what you read." });
    } else if (system.includes("concept page")) {
      const passages = user.match(/^\[\d+\][^\n]*/gm) ?? [];
      content = `## Overview\n\nGenerated from ${passages.length} passages [1].\n\n${passages.map((p) => p.replace(/^\[\d+\][^:]*: /, "")).join("\n")}`;
    } else content = "OK";
    return {
      choices: [{ message: { role: "assistant", content } }],
      usage: { prompt_tokens: 1000, completion_tokens: 200 },
    };
  }

  /** Answers the generative model gives to escalated yes/no questions, by name. */
  escalated: Record<string, boolean> = {};
}

/** An in-memory Vectorize index with namespaces and cosine similarity. */
export class FakeVectors {
  vectors = new Map<
    string,
    { id: string; values: number[]; namespace?: string; metadata?: unknown }
  >();

  async upsert(
    vectors: { id: string; values: number[]; namespace?: string; metadata?: unknown }[],
  ) {
    for (const v of vectors) this.vectors.set(`${v.namespace ?? ""}|${v.id}`, v);
    return { mutationId: "fake" };
  }

  async deleteByIds(ids: string[]) {
    for (const key of [...this.vectors.keys()])
      if (ids.includes(key.split("|")[1] as string)) this.vectors.delete(key);
    return { mutationId: "fake" };
  }

  async query(values: number[], options: { topK?: number; namespace?: string }) {
    const matches = [...this.vectors.values()]
      .filter((v) => (v.namespace ?? "") === (options.namespace ?? ""))
      .map((v) => ({
        id: v.id,
        score: v.values.reduce((sum, x, i) => sum + x * (values[i] ?? 0), 0),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, options.topK ?? 5);
    return { matches, count: matches.length };
  }
}
