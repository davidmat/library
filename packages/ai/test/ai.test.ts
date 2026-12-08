import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { evalModels, providerBody, recordingRunner, runEvaluation } from "../scripts/eval.ts";
import { admits, budgetLevel } from "../src/budget.ts";
import { cascade } from "../src/cascade.ts";
import type { WorkloadConfig } from "../src/config.ts";
import { findQuote } from "../src/links.ts";
import {
  type Gate,
  Models,
  normaliseAnswer,
  parseJsonReply,
  type Runner,
  replyText,
  requestQuestions,
} from "../src/models.ts";

const config: WorkloadConfig = {
  eurPerUsd: 1,
  prices: {
    decide: { input: 1, output: 0 },
    embed: { input: 1, output: 0 },
    repair: { input: 1, output: 1 },
    summarise: { input: 1, output: 1 },
    relate: { input: 1, output: 1 },
    watch: { input: 1, output: 1 },
    agent: { input: 1, output: 1 },
  },
  decide: { model: "decision-model", caseField: "input" },
  embed: { model: "embedding-model", protocol: "workers-ai", dimensions: 3, minSimilarity: 0.5 },
};

function gate(admitted: (workload: string, priority: string) => boolean = () => true) {
  const recorded: { workload: string; priority: string; cost: number }[] = [];
  const g: Gate = {
    admit: async (workload, priority) => admitted(workload, priority),
    record: async (workload, priority, _usage, cost) => {
      recorded.push({ workload, priority, cost });
    },
  };
  return { gate: g, recorded };
}

const chatReply = (content: unknown) => ({
  choices: [
    { message: { content: typeof content === "string" ? content : JSON.stringify(content) } },
  ],
  usage: { prompt_tokens: 100, completion_tokens: 10 },
});

const questions = {
  related: { type: "noul" as const, instructions: "Related?" },
  relation: {
    type: "choice" as const,
    instructions: "Which?",
    criteria: { supports: "s", extends: "e" },
  },
};

describe("cascade", () => {
  it("accepts confident decisions without calling a generative model", async () => {
    const calls: string[] = [];
    const runner: Runner = async (model, body) => {
      calls.push(model);
      expect(body).toHaveProperty("input", "the case");
      return {
        answers: { related: { noul: 0.95 }, relation: { choice: "supports", confidence: 0.9 } },
      };
    };
    const { gate: g, recorded } = gate();
    const result = await cascade(new Models(config, runner, g), {
      state: "the case",
      questions,
      thresholds: { default: 0.8 },
      escalateTo: "relate",
      priority: "essential",
      escalationPriority: "optional",
    });
    expect(calls).toEqual(["decision-model"]);
    expect(result.escalated).toEqual([]);
    expect(result.answers.related).toMatchObject({ value: true, by: "decision" });
    expect(result.answers.relation).toMatchObject({ value: "supports", by: "decision" });
    expect(recorded.map((r) => r.workload)).toEqual(["decide"]);
  });

  it("escalates answers below the threshold to the generative alias", async () => {
    const calls: string[] = [];
    const runner: Runner = async (model) => {
      calls.push(model);
      if (model === "decision-model")
        return {
          answers: { related: { noul: 0.92 }, relation: { choice: "supports", confidence: 0.4 } },
        };
      return chatReply({ relation: { answer: "extends", confidence: 0.85 } });
    };
    const result = await cascade(new Models(config, runner, gate().gate), {
      state: "the case",
      questions,
      thresholds: { default: 0.8 },
      escalateTo: "relate",
      priority: "essential",
    });
    expect(calls).toEqual(["decision-model", "dynamic/relate"]);
    expect(result.escalated).toEqual(["relation"]);
    expect(result.answers.related).toMatchObject({ value: true, by: "decision" });
    expect(result.answers.relation).toMatchObject({ value: "extends", by: "generative" });
  });

  it("keeps the decision model's guess when the budget refuses escalation", async () => {
    const runner: Runner = async () => ({
      answers: { related: { noul: 0.6 }, relation: { choice: "supports", confidence: 0.4 } },
    });
    const result = await cascade(
      new Models(config, runner, gate((_, p) => p !== "optional").gate),
      {
        state: "the case",
        questions,
        thresholds: { default: 0.8 },
        escalateTo: "relate",
        priority: "essential",
        escalationPriority: "optional",
      },
    );
    expect(result.reduced).toBe(true);
    expect(result.answers.relation).toMatchObject({ value: "supports", by: "decision" });
  });
});

describe("budget", () => {
  it("reduces at 80% and keeps only essential calls at 100%", () => {
    expect(budgetLevel(79, 100)).toBe("normal");
    expect(budgetLevel(80, 100)).toBe("reduced");
    expect(budgetLevel(100, 100)).toBe("essential-only");
    expect(admits("reduced", "optional")).toBe(false);
    expect(admits("reduced", "standard")).toBe(true);
    expect(admits("essential-only", "standard")).toBe(false);
    expect(admits("essential-only", "essential")).toBe(true);
  });
});

describe("models", () => {
  it("normalises decision answers", () => {
    expect(normaliseAnswer({ type: "noul", instructions: "" }, { noul: 0.1 })).toEqual({
      value: false,
      confidence: 0.9,
    });
    expect(
      normaliseAnswer(
        { type: "choice", instructions: "", criteria: {} },
        { choice: "b", probabilities: { a: 0.3, b: 0.7 } },
      ),
    ).toEqual({ value: "b", confidence: 0.7 });
  });

  it("sends yes/no criteria in the shape of the configured decision model", () => {
    const qs = {
      q: { type: "noul" as const, instructions: "?", criteria: { true: "yes", false: "no" } },
    };
    expect(requestQuestions(qs, "state")).toBe(qs);
    expect(requestQuestions(qs, "input").q).toEqual({
      type: "noul",
      instructions: "?",
      criteria: { true_description: "yes", false_description: "no" },
    });
  });

  it("reads OpenAI, Workers AI and Anthropic replies", () => {
    expect(replyText({ choices: [{ message: { content: "a" } }] })).toBe("a");
    expect(replyText({ response: "b" })).toBe("b");
    expect(replyText({ content: [{ type: "thinking" }, { type: "text", text: "c" }] })).toBe("c");
    expect(
      providerBody("anthropic/model", {
        messages: [
          { role: "system", content: "s" },
          { role: "user", content: "u" },
        ],
      }),
    ).toEqual({ messages: [{ role: "user", content: "u" }], system: "s", max_tokens: 1024 });
  });

  it("reads JSON out of fenced or chatty replies", () => {
    expect(parseJsonReply('Sure:\n```json\n{"a": 1}\n```')).toEqual({ a: 1 });
    expect(parseJsonReply('Here it is {"a": {"b": 2}} done')).toEqual({ a: { b: 2 } });
  });

  it("refuses an embedding of the wrong size", async () => {
    const models = new Models(config, async () => ({ data: [[1, 2]] }), gate().gate);
    await expect(models.embed(["x"], "essential")).rejects.toThrow(/expected 1 of 3/);
  });

  it("finds quotes despite whitespace and quotation-mark differences", () => {
    expect(findQuote("it’s  a  test", "Well, it's a test.")).toBe("it's a test");
    expect(findQuote("not there", "Well, it's a test.")).toBeNull();
  });
});

describe("evaluation", () => {
  it("runs under Node's type stripping", () => {
    // The command runs as plain Node (no build step), so its imports must be erasable TypeScript.
    const script = fileURLToPath(new URL("../scripts/eval.ts", import.meta.url));
    const run = spawnSync(process.execPath, [script], { encoding: "utf8" });
    expect(run.stderr).toContain("usage: eval");
    expect(run.status).toBe(2);
  });

  it("records replies and replays them offline", async () => {
    const recorded: Record<string, unknown> = {};
    const live: Runner = async (_model, body) => {
      const texts = (body as { text: string[] }).text;
      return { data: texts.map((t) => [t.length % 7, 1, t.includes("SQL") ? 3 : 0]) };
    };
    const first = await runEvaluation(
      "embed",
      evalModels("embed", "candidate", recordingRunner(live, recorded, true), { dimensions: 3 }),
      "candidate",
    );
    expect(Object.keys(recorded).length).toBeGreaterThan(0);
    const replayed = await runEvaluation(
      "embed",
      evalModels("embed", "candidate", recordingRunner(null, recorded, false), { dimensions: 3 }),
      "candidate",
    );
    expect(replayed).toEqual(first);
    await expect(
      runEvaluation(
        "embed",
        evalModels("embed", "other", recordingRunner(null, recorded, false), { dimensions: 3 }),
        "other",
      ),
    ).rejects.toThrow(/no recorded reply/);
  });

  it("scores the decide set from the decision model's answers", async () => {
    // A model that answers every question with full confidence in the first option.
    const runner: Runner = async (_model, body) => {
      const qs = (
        body as { questions: Record<string, { type: string; criteria?: Record<string, string> }> }
      ).questions;
      return {
        answers: Object.fromEntries(
          Object.entries(qs).map(([name, q]) => [
            name,
            q.type === "noul"
              ? { noul: 1 }
              : q.type === "choice"
                ? { choice: Object.keys(q.criteria ?? {})[0], confidence: 1 }
                : { score: 0, confidence: 1 },
          ]),
        ),
      };
    };
    const score = await runEvaluation("decide", evalModels("decide", "m", runner), "m");
    expect(score.cases).toBeGreaterThanOrEqual(30);
    expect(score.score).toBeGreaterThan(0);
    expect(score.score).toBeLessThan(1);
  });
});
