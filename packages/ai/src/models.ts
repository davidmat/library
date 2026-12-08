/**
 * Calling workloads. Every model call in the system goes through `Models`, which names a workload
 * alias, shapes the request for the configured protocol, reads the reply, and asks the budget
 * gate before the call and reports usage after it (docs/architecture.md, "Budget": one place).
 */
import { chatRoute, costMicroEur, estimateTokens, type WorkloadConfig } from "./config.ts";
import type { Priority, Workload } from "./workloads.ts";

/** Sends one request to the gateway: a model name (or `dynamic/<alias>` route) and a body. */
export type Runner = (model: string, body: unknown, workload: Workload) => Promise<unknown>;

export interface Usage {
  input: number;
  output: number;
}

/**
 * The budget gate. `admit` decides before a call; a refused call throws `BudgetRefused` and costs
 * nothing. `record` is told what each call used.
 */
export interface Gate {
  admit(workload: Workload, priority: Priority): Promise<boolean>;
  record(workload: Workload, priority: Priority, usage: Usage, costMicroEur: number): Promise<void>;
}

export class BudgetRefused extends Error {
  readonly workload: Workload;
  readonly priority: Priority;

  constructor(workload: Workload, priority: Priority) {
    super(`the monthly model budget does not allow ${priority} ${workload} calls now`);
    this.workload = workload;
    this.priority = priority;
  }
}

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type Question =
  | {
      type: "noul";
      instructions: string;
      criteria?: { true?: string; false?: string };
    }
  | { type: "choice"; instructions: string; criteria: Record<string, string> }
  | { type: "score"; instructions: string; criteria: string[] };

export type Questions = Record<string, Question>;

/**
 * One answer. `value` is true or false for a yes/no question, the chosen key for a choice, and
 * the index into the criteria for a score. `confidence` is the probability of that value.
 */
export interface Answer {
  value: boolean | string | number;
  confidence: number;
}

export class Models {
  private readonly config: WorkloadConfig;
  private readonly run: Runner;
  private readonly gate: Gate;
  /**
   * Model names to send chat workloads to instead of their gateway routes. Only the evaluation
   * command sets this, to score a candidate model before it goes behind a route.
   */
  private readonly chatModels: Partial<Record<Workload, string>>;

  constructor(
    config: WorkloadConfig,
    run: Runner,
    gate: Gate,
    chatModels: Partial<Record<Workload, string>> = {},
  ) {
    this.config = config;
    this.run = run;
    this.gate = gate;
    this.chatModels = chatModels;
  }

  get embeddingDimensions(): number {
    return this.config.embed.dimensions;
  }

  /** The least similarity a meaning-based match needs with the configured embedding model. */
  get minSimilarity(): number {
    return this.config.embed.minSimilarity;
  }

  private async call<T>(
    workload: Workload,
    priority: Priority,
    send: () => Promise<{ result: T; usage: Usage }>,
  ): Promise<T> {
    if (!(await this.gate.admit(workload, priority))) throw new BudgetRefused(workload, priority);
    const { result, usage } = await send();
    await this.gate.record(workload, priority, usage, costMicroEur(this.config, workload, usage));
    return result;
  }

  /** Whether a call of this priority would be admitted now (without making one). */
  admits(workload: Workload, priority: Priority): Promise<boolean> {
    return this.gate.admit(workload, priority);
  }

  /** A chat workload (`repair`, `summarise`, `relate`, `agent`): returns the reply's text. */
  chat(
    workload: Workload,
    messages: ChatMessage[],
    priority: Priority,
    options: { maxTokens?: number } = {},
  ): Promise<string> {
    return this.call(workload, priority, async () => {
      const reply = await this.run(
        this.chatModels[workload] ?? chatRoute(workload),
        { messages, ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}) },
        workload,
      );
      const text = replyText(reply);
      const counted = replyUsage(reply);
      return {
        result: text,
        usage: counted ?? {
          input: estimateTokens(messages.map((m) => m.content).join("\n")),
          output: estimateTokens(text),
        },
      };
    });
  }

  /** A chat workload whose reply is a JSON object. */
  async chatJson(
    workload: Workload,
    messages: ChatMessage[],
    priority: Priority,
    options: { maxTokens?: number } = {},
  ): Promise<unknown> {
    return parseJsonReply(await this.chat(workload, messages, priority, options));
  }

  /** The `decide` workload: answers bounded questions about a case, with a probability each. */
  decide(state: string, questions: Questions, priority: Priority): Promise<Record<string, Answer>> {
    const { model, caseField } = this.config.decide;
    return this.call("decide", priority, async () => {
      const body = { [caseField]: state, questions: requestQuestions(questions, caseField) };
      const reply = (await this.run(model, body, "decide")) as {
        answers?: Record<string, RawAnswer>;
        usage?: Record<string, unknown>;
      };
      if (!reply?.answers) throw new Error("decide returned no answers");
      const answers: Record<string, Answer> = {};
      for (const [name, question] of Object.entries(questions)) {
        const raw = reply.answers[name];
        if (raw) answers[name] = normaliseAnswer(question, raw);
      }
      return {
        result: answers,
        usage: { input: decisionInputTokens(reply.usage) ?? estimateTokens(state), output: 0 },
      };
    });
  }

  /** The `embed` workload: one vector per text, in order. */
  embed(texts: string[], priority: Priority): Promise<number[][]> {
    const { model, protocol, dimensions } = this.config.embed;
    return this.call("embed", priority, async () => {
      const body = protocol === "workers-ai" ? { text: texts } : { input: texts, dimensions };
      const reply = (await this.run(model, body, "embed")) as {
        data?: (number[] | { embedding: number[] })[];
        usage?: { prompt_tokens?: number; total_tokens?: number };
      };
      const vectors = (reply?.data ?? []).map((row) => (Array.isArray(row) ? row : row.embedding));
      if (vectors.length !== texts.length || vectors.some((v) => v.length !== dimensions))
        throw new Error(
          `embed returned ${vectors.length} vectors of ${vectors[0]?.length ?? 0} dimensions; expected ${texts.length} of ${dimensions}`,
        );
      const input =
        reply.usage?.prompt_tokens ?? reply.usage?.total_tokens ?? estimateTokens(texts.join("\n"));
      return { result: vectors, usage: { input, output: 0 } };
    });
  }
}

/**
 * Questions as the configured decision model takes them. The two request shapes differ only in the
 * case's field name and in a yes/no question's criteria: `{true, false}` where the case is
 * `state`, `{true_description, false_description}` where it is `input`.
 */
export function requestQuestions(questions: Questions, caseField: "input" | "state"): Questions {
  if (caseField === "state") return questions;
  const out: Record<string, unknown> = {};
  for (const [name, q] of Object.entries(questions))
    out[name] =
      q.type === "noul" && q.criteria
        ? {
            ...q,
            criteria: { true_description: q.criteria.true, false_description: q.criteria.false },
          }
        : q;
  return out as Questions;
}

type RawAnswer = {
  noul?: number;
  choice?: string;
  score?: number;
  confidence?: number;
  probabilities?: Record<string, number> | number[];
};

export function normaliseAnswer(question: Question, raw: RawAnswer): Answer {
  if (question.type === "noul") {
    const p = typeof raw.noul === "number" ? raw.noul : 0.5;
    return { value: p >= 0.5, confidence: Math.max(p, 1 - p) };
  }
  if (question.type === "choice") {
    const value = String(raw.choice ?? "");
    const probability = probabilityOf(raw.probabilities, value);
    return { value, confidence: raw.confidence ?? probability ?? 0 };
  }
  const value = Math.round(Number(raw.score ?? 0));
  const probability = probabilityOf(raw.probabilities, String(value));
  return { value, confidence: raw.confidence ?? probability ?? 0 };
}

function probabilityOf(
  probabilities: Record<string, number> | number[] | undefined,
  key: string,
): number | undefined {
  if (!probabilities) return undefined;
  if (Array.isArray(probabilities)) return probabilities[Number(key)];
  return probabilities[key];
}

function decisionInputTokens(usage: Record<string, unknown> | undefined): number | undefined {
  if (!usage) return undefined;
  for (const key of ["total_input_tokens", "input_tokens", "prompt_tokens"]) {
    const value = usage[key];
    if (typeof value === "number") return value;
  }
  return undefined;
}

/** The text of a chat reply: the OpenAI chat-completion shape, or Workers AI's `response`. */
export function replyText(reply: unknown): string {
  const r = reply as {
    choices?: { message?: { content?: unknown } }[];
    response?: unknown;
    content?: { type?: string; text?: string }[];
  };
  const anthropic = Array.isArray(r?.content)
    ? r.content
        .filter((block) => block.type === "text")
        .map((block) => block.text ?? "")
        .join("")
    : undefined;
  const text = r?.choices?.[0]?.message?.content ?? r?.response ?? anthropic;
  if (typeof text !== "string" || !text.trim()) throw new Error("the model returned no text");
  return text;
}

function replyUsage(reply: unknown): Usage | null {
  const usage = (
    reply as {
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        input_tokens?: number;
        output_tokens?: number;
      };
    }
  )?.usage;
  if (typeof usage?.prompt_tokens === "number")
    return { input: usage.prompt_tokens, output: usage.completion_tokens ?? 0 };
  if (typeof usage?.input_tokens === "number")
    return { input: usage.input_tokens, output: usage.output_tokens ?? 0 };
  return null;
}

/** Reads a JSON object out of a model's reply, tolerating a code fence or text around it. */
export function parseJsonReply(text: string): unknown {
  const fenced = /```(?:json)?\s*\n([\s\S]*?)\n```/.exec(text);
  const candidate = fenced?.[1] ?? text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("the model's reply held no JSON object");
  return JSON.parse(candidate.slice(start, end + 1));
}
