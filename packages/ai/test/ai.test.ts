import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { evalModels, providerBody, recordingRunner, runEvaluation } from "../scripts/eval.ts";
import { admits, budgetLevel } from "../src/budget.ts";
import { cascade } from "../src/cascade.ts";
import { applySettings, settingOf, type WorkloadConfig } from "../src/config.ts";
import { findQuote } from "../src/links.ts";
import { visualPass, watchTranscript } from "../src/media.ts";
import {
  BudgetRefused,
  type Gate,
  Models,
  normaliseAnswer,
  parseJsonReply,
  parseVtt,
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
    transcribe: { input: 10, output: 0 },
    agent: { input: 1, output: 1 },
    websearch: { input: 7000, output: 0 },
    describe: { input: 1, output: 1 },
  },
  decide: { model: "decision-model", caseField: "input" },
  embed: { model: "embedding-model", protocol: "workers-ai", dimensions: 3, minSimilarity: 0.5 },
  watch: { model: "video-model", protocol: "gemini" },
  transcribe: { model: "speech-model", chunkBytes: 1024 },
  websearch: { model: "search-provider", limit: 8 },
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

  it("scores a failed or malformed reply as a lost case instead of ending the run", async () => {
    let calls = 0;
    const broken: Runner = async () => {
      calls++;
      if (calls === 1) throw new Error("2021: Insufficient credits");
      return calls === 2 ? { result: "no answers here" } : { answers: {} };
    };
    const decide = await runEvaluation("decide", evalModels("decide", "m", broken), "m");
    expect(calls).toBeGreaterThanOrEqual(30);
    expect(decide.score).toBe(0);
    expect(decide.failures[0]).toMatch(/no answers \(2021: Insufficient credits\)/);
    expect(decide.failures).toContainEqual(
      expect.stringMatching(/no answers \(decide returned no answers: \{"result"/),
    );

    const empty: Runner = async () => ({ choices: [{ message: { content: "" } }] });
    const relate = await runEvaluation("relate", evalModels("relate", "m", empty), "m");
    expect(relate.score).toBeLessThan(0.2);
    expect(relate.failures.some((f) => f.includes("invalid classification"))).toBe(true);

    const failing: Runner = async () => {
      throw new Error("upstream 500");
    };
    const embed = await runEvaluation("embed", evalModels("embed", "m", failing), "m");
    expect(embed).toMatchObject({ score: 0, failures: ["no vectors (upstream 500)"] });
    const summarise = await runEvaluation("summarise", evalModels("summarise", "m", failing), "m");
    expect(summarise.score).toBe(0);
  });

  it("reads answers wrapped in a completed result, as Google's Decisions API sends them", async () => {
    const runner: Runner = async () => ({
      state: "Completed",
      result: { answers: { keep: { type: "noul", noul: 0.99, confidence: 0.99 } } },
    });
    const models = new Models(config, runner, gate().gate);
    const answers = await models.decide("case", { keep: { type: "noul" } } as never, "essential");
    expect(answers.keep?.value).toBe(true);
  });

  it("passes --provider on as the candidate author's pinned provider", async () => {
    const routes: unknown[] = [];
    const runner: Runner = async (_model, _body, _workload, route) => {
      routes.push(route);
      return { answers: {} };
    };
    await runEvaluation(
      "decide",
      evalModels("decide", "google/decider", runner, { provider: "google-ai-studio" }),
      "google/decider",
    );
    expect(routes[0]).toEqual({ provider: "google-ai-studio" });
  });
});

describe("provider pinning", () => {
  it("routes a model to the provider configured for its author, and leaves others alone", async () => {
    const routes: { model: string; route: unknown }[] = [];
    const runner: Runner = async (model, _body, _workload, route) => {
      routes.push({ model, route });
      return { candidates: [{ content: { parts: [{ text: "{}" }] } }], answers: {} };
    };
    const pinned = { ...config, providers: { google: "google-ai-studio" } };
    const models = new Models(pinned, runner, gate().gate);
    await models.watch("https://youtu.be/abc", "Say hi", "essential");
    await models.decide("case", {}, "essential");
    expect(routes).toEqual([
      { model: "video-model", route: {} },
      { model: pinned.decide.model, route: {} },
    ]);
    const google = new Models(
      { ...pinned, watch: { model: "google/video", protocol: "gemini" } },
      runner,
      gate().gate,
    );
    await google.watch("https://youtu.be/abc", "Say hi", "essential");
    expect(routes.at(-1)).toEqual({
      model: "google/video",
      route: { provider: "google-ai-studio" },
    });
  });
});

describe("media workloads", () => {
  it("watch sends the video address in Gemini's shape and reads a Gemini reply", async () => {
    const sent: { model: string; body: unknown }[] = [];
    const runner: Runner = async (model, body) => {
      sent.push({ model, body });
      return {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    language: "en",
                    segments: [
                      { start: 4, end: 9, text: "  second " },
                      { start: 0, end: 4, text: "First words." },
                      { start: 9, end: 10, text: "" },
                    ],
                  }),
                },
              ],
            },
          },
        ],
        usageMetadata: { promptTokenCount: 5000, candidatesTokenCount: 200 },
      };
    };
    const { gate: g, recorded } = gate();
    const models = new Models(config, runner, g);
    const transcript = await watchTranscript(models, "https://youtu.be/abc", "essential");
    expect(transcript).toEqual({
      language: "en",
      cues: [
        { start: 0, end: 4, text: "First words." },
        { start: 4, end: 9, text: "second" },
      ],
    });
    expect(sent[0]?.model).toBe("video-model");
    const body = sent[0]?.body as {
      contents: { parts: Record<string, unknown>[] }[];
      generationConfig: Record<string, unknown>;
    };
    expect(body.contents[0]?.parts[0]).toEqual({
      fileData: { fileUri: "https://youtu.be/abc", mimeType: "video/*" },
    });
    expect(body.generationConfig.mediaResolution).toBe("MEDIA_RESOLUTION_LOW");
    expect(recorded).toEqual([{ workload: "watch", priority: "essential", cost: 5200 }]);
  });

  it("keeps a transcript when a few segments are malformed, and reads clock times", async () => {
    const runner: Runner = async () =>
      chatReply({
        language: "en",
        segments: [
          { start: 0, end: 4, text: "Kept." },
          { start: 4, end: "NaN", text: "End falls back to the start." },
          { start: "1:02", end: "1:05.5", text: "Clock times." },
          { start: null, end: 9, text: "No start: dropped." },
          { start: 10, end: 12 },
        ],
      });
    const transcript = await watchTranscript(
      new Models(config, runner, gate().gate),
      "https://youtu.be/abc",
      "essential",
    );
    expect(transcript.cues).toEqual([
      { start: 0, end: 4, text: "Kept." },
      { start: 4, end: 4, text: "End falls back to the start." },
      { start: 62, end: 65.5, text: "Clock times." },
    ]);
  });

  it("the visual pass returns timed scenes", async () => {
    const runner: Runner = async () =>
      chatReply({ scenes: [{ start: 12, end: 30, text: "A slide titled Queues" }] });
    const models = new Models(config, runner, gate().gate);
    expect(await visualPass(models, "https://youtu.be/abc", "optional")).toEqual([
      { start: 12, end: 30, text: "A slide titled Queues" },
    ]);
  });

  it("transcribe sends base64 audio and meters seconds of audio", async () => {
    const sent: Record<string, unknown>[] = [];
    const runner: Runner = async (_model, body) => {
      sent.push(body as Record<string, unknown>);
      return {
        text: "Hello there. General.",
        vtt: "WEBVTT\n\n00:00.000 --> 00:02.500\nHello there.\n\n00:02.500 --> 00:04.000\nGeneral.\n",
        transcription_info: { duration: 61.2, language: "en" },
      };
    };
    const { gate: g, recorded } = gate();
    const models = new Models(config, runner, g);
    const result = await models.transcribe(new Uint8Array([1, 2, 3]), "essential");
    expect(sent[0]?.audio).toBe("AQID");
    expect(result).toEqual({
      cues: [
        { start: 0, end: 2.5, text: "Hello there." },
        { start: 2.5, end: 4, text: "General." },
      ],
      duration: 61.2,
      language: "en",
    });
    // 62 seconds at 10 dollars per million seconds.
    expect(recorded[0]?.cost).toBe(620);
  });

  it("reads WebVTT and SRT cues, without tags and rolling repeats", () => {
    const vtt = `WEBVTT
Kind: captions

1
00:00:01.000 --> 00:00:03.000 align:start
<c>Welcome</c> to the &amp; show

00:00:03.000 --> 00:00:05.000
Welcome to the & show
and more

00:01:05,5 --> 00:01:07,25
Last`;
    expect(parseVtt(vtt)).toEqual([
      { start: 1, end: 3, text: "Welcome to the & show" },
      { start: 3, end: 5, text: "and more" },
      { start: 65.5, end: 67.25, text: "Last" },
    ]);
  });
});

describe("web search (decision 186)", () => {
  it("asks the configured provider, keeps web addresses and meters each search", async () => {
    const sent: { model: string; body: unknown; workload: string }[] = [];
    const runner: Runner = async (model, body, workload) => {
      sent.push({ model, body, workload });
      return {
        items: [
          {
            url: "https://a.example/one",
            title: "One",
            description: "The first.",
            lastModifiedDate: "2026-11-20T09:12:00",
          },
          { url: "https://b.example/two" },
          { url: "javascript:alert(1)", title: "Not a page" },
          { title: "No address" },
        ],
        metadata: { query: "q", requestId: "r", latencyMs: 5 },
      };
    };
    const { gate: g, recorded } = gate();
    const results = await new Models(config, runner, g).webSearch("queues", "optional", {
      limit: 20,
    });
    // The configured limit caps what a caller asks for.
    expect(sent).toEqual([
      { model: "search-provider", body: { query: "queues", limit: 8 }, workload: "websearch" },
    ]);
    expect(results).toEqual([
      {
        url: "https://a.example/one",
        title: "One",
        description: "The first.",
        modified: "2026-11-20T09:12:00",
      },
      {
        url: "https://b.example/two",
        title: "https://b.example/two",
        description: null,
        modified: null,
      },
    ]);
    // $7,000 per million searches: one search is $0.007, 7,000 micro-euros at one euro a dollar.
    expect(recorded).toEqual([{ workload: "websearch", priority: "optional", cost: 7000 }]);
  });

  it("refuses a reply without a results list, and makes no call past the budget", async () => {
    const { gate: g } = gate();
    await expect(
      new Models(config, async () => ({ error: "nope" }), g).webSearch("q", "optional"),
    ).rejects.toThrow(/no results list/);
    const { gate: closed } = gate(() => false);
    let called = false;
    await expect(
      new Models(
        config,
        async () => {
          called = true;
          return { items: [] };
        },
        closed,
      ).webSearch("q", "optional"),
    ).rejects.toBeInstanceOf(BudgetRefused);
    expect(called).toBe(false);
  });

  it("is a setting of its own kind on the admin page", () => {
    expect(settingOf(config, "websearch")).toEqual({
      kind: "search",
      model: "search-provider",
      limit: 8,
      price: { input: 7000, output: 0 },
    });
    const applied = applySettings(config, {
      websearch: { kind: "search", model: "linkup", limit: 5, price: { input: 5000, output: 0 } },
    });
    expect(applied.websearch).toEqual({ model: "linkup", limit: 5 });
    expect(applied.prices.websearch).toEqual({ input: 5000, output: 0 });
  });
});

describe("admin page settings (decision 179)", () => {
  it("lay a workload's model and price over the configuration, ignoring a setting of the wrong kind", () => {
    const applied = applySettings(config, {
      summarise: {
        kind: "chat",
        model: "chat-b",
        fallback: "chat-c",
        price: { input: 2, output: 3 },
      },
      embed: {
        kind: "embedding",
        model: "embedding-b",
        protocol: "openai",
        dimensions: 3,
        minSimilarity: 0.3,
        price: { input: 4, output: 0 },
      },
      decide: { kind: "chat", model: "wrong", price: { input: 9, output: 9 } },
    });
    expect(applied.summarise).toEqual({ model: "chat-b", fallback: "chat-c" });
    expect(applied.prices.summarise).toEqual({ input: 2, output: 3 });
    expect(applied.embed).toMatchObject({ model: "embedding-b", protocol: "openai" });
    expect(applied.decide).toEqual(config.decide);
    expect(applied.prices.decide).toEqual(config.prices.decide);
    // The configuration itself is unchanged.
    expect(config.summarise).toBeUndefined();
  });

  it("describe a chat alias without a model as its gateway route", () => {
    expect(settingOf(config, "relate")).toEqual({
      kind: "chat",
      model: "dynamic/relate",
      price: { input: 1, output: 1 },
    });
    expect(settingOf(config, "transcribe")).toMatchObject({ kind: "speech", chunkBytes: 1024 });
  });

  it("try the fallback model when the first one fails, and meter the call once", async () => {
    const tried: string[] = [];
    const runner: Runner = async (model) => {
      tried.push(model);
      if (model === "chat-a") throw new Error("provider down");
      return chatReply("from the fallback");
    };
    const g = gate();
    const models = new Models(
      applySettings(config, {
        summarise: {
          kind: "chat",
          model: "chat-a",
          fallback: "chat-b",
          price: { input: 1, output: 1 },
        },
      }),
      runner,
      g.gate,
    );
    expect(await models.chat("summarise", [{ role: "user", content: "hi" }], "standard")).toBe(
      "from the fallback",
    );
    expect(tried).toEqual(["chat-a", "chat-b"]);
    expect(g.recorded).toHaveLength(1);
  });

  it("send an Anthropic model called by name its own request shape", async () => {
    const bodies: unknown[] = [];
    const models = new Models(
      applySettings(config, {
        relate: { kind: "chat", model: "anthropic/x", price: { input: 1, output: 1 } },
      }),
      async (_model, body) => {
        bodies.push(body);
        return {
          content: [{ type: "text", text: "ok" }],
          usage: { input_tokens: 1, output_tokens: 1 },
        };
      },
      gate().gate,
    );
    await models.chat(
      "relate",
      [
        { role: "system", content: "s" },
        { role: "user", content: "u" },
      ],
      "standard",
    );
    expect(bodies[0]).toMatchObject({ system: "s", messages: [{ role: "user", content: "u" }] });
  });
});
