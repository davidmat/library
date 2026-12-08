/**
 * Scores a candidate model against a workload's evaluation set.
 *
 *   pnpm --filter @library/ai eval <workload> --model <model> [options]
 *
 * Options:
 *   --case-field input|state   decide: the field the model takes its case in (default state)
 *   --dimensions <n>           embed: vector size to ask for (default 1024)
 *   --embed-protocol workers-ai|openai   embed: request shape (default workers-ai)
 *   --provider <id>            the only gateway provider to send requests to, such as
 *                              google-ai-studio (as `providers` pins it in WORKLOADS)
 *   --record <file>            save every reply, to replay later without network
 *   --recorded <file>          replay saved replies instead of calling the gateway
 *   --out <file>               write the score as JSON
 *
 * Live runs call AI Gateway through Wrangler's remote AI binding, the same path the API Worker
 * uses, so they need CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID (GitHub Actions, "Evaluate
 * models"). The gateway is `AI_GATEWAY_ID` (default `library`). The score goes to stdout and, in
 * Actions, to the job summary.
 */
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { WorkloadConfig } from "../src/config.ts";
import {
  type DecideSet,
  type EmbedSet,
  type MediaSet,
  type MentionSet,
  MissingRecording,
  type RelateSet,
  report,
  type Score,
  type SummariseSet,
  scoreDecide,
  scoreEmbed,
  scoreMentions,
  scoreRelate,
  scoreSummarise,
  scoreTranscripts,
} from "../src/eval/index.ts";
import { type Gate, Models, providerBody, type Runner } from "../src/models.ts";

export { providerBody };

import { isWorkload, WORKLOADS, type Workload } from "../src/workloads.ts";
import { loadMentionSet } from "./sets.ts";

const here = dirname(fileURLToPath(import.meta.url));
export const EVAL_DIR = join(here, "..", "eval");

/** Downloads an audio file for the `transcribe` set (evaluations run where there is network). */
async function fetchBytes(url: string): Promise<Uint8Array> {
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** Evaluation needs no budget: every call is admitted and nothing is recorded. */
const openGate: Gate = { admit: async () => true, record: async () => {} };

export function requestKey(model: string, body: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify([model, body]))
    .digest("hex")
    .slice(0, 32);
}

/** Wraps a runner so replies are saved, or replays saved replies. */
export function recordingRunner(
  inner: Runner | null,
  recorded: Record<string, unknown>,
  record: boolean,
): Runner {
  return async (model, body, workload, route) => {
    const key = requestKey(model, body);
    if (!inner) {
      if (!(key in recorded))
        throw new MissingRecording(`no recorded reply for a ${workload} request (${key})`);
      return recorded[key];
    }
    const reply = await inner(model, body, workload, route);
    if (record) recorded[key] = reply;
    return reply;
  };
}

export function evalModels(
  workload: Workload,
  model: string,
  runner: Runner,
  options: {
    caseField?: "input" | "state";
    dimensions?: number;
    embedProtocol?: "workers-ai" | "openai";
    /** The only gateway provider the candidate's requests may go to (`--provider`). */
    provider?: string;
  } = {},
): Models {
  const config: WorkloadConfig = {
    eurPerUsd: 1,
    prices: {} as WorkloadConfig["prices"],
    decide: { model, caseField: options.caseField ?? "state" },
    embed: {
      model,
      protocol: options.embedProtocol ?? "workers-ai",
      dimensions: options.dimensions ?? 1024,
      minSimilarity: 0.5,
    },
    watch: { model, protocol: "gemini" },
    transcribe: { model, chunkBytes: 1_048_576 },
    websearch: { model, limit: 8 },
    providers:
      options.provider && model.includes("/")
        ? { [model.split("/")[0] ?? ""]: options.provider }
        : {},
  };
  return new Models(config, runner, openGate, { [workload]: model });
}

export async function runEvaluation(
  workload: Workload,
  models: Models,
  model: string,
): Promise<Score> {
  const read = <T>(name: string): T =>
    JSON.parse(readFileSync(join(EVAL_DIR, `${name}.json`), "utf8")) as T;
  switch (workload) {
    case "decide":
      return scoreDecide(models, read<DecideSet>("decide"), model);
    case "embed":
      return scoreEmbed(models, read<EmbedSet>("embed"), model);
    case "summarise":
      return scoreSummarise(models, read<SummariseSet>("summarise"), model);
    case "relate":
      return scoreRelate(models, read<RelateSet>("relate"), model);
    case "watch":
    case "transcribe":
      return scoreTranscripts(models, workload, read<MediaSet>(workload), model, fetchBytes);
    default:
      return scoreMentions(models, workload, loadMentionSet(workload) as MentionSet, model);
  }
}

async function bindingRunner(): Promise<{ runner: Runner; dispose: () => Promise<void> }> {
  const { getPlatformProxy } = await import("wrangler");
  type AiBinding = {
    run(
      model: string,
      body: unknown,
      options: {
        gateway: { id: string; metadata: Record<string, string> };
        extraHeaders?: Record<string, string>;
      },
    ): Promise<unknown>;
  };
  const proxy = await getPlatformProxy<{ AI: AiBinding }>({
    configPath: join(EVAL_DIR, "wrangler.jsonc"),
    persist: false,
  });
  const gateway = process.env.AI_GATEWAY_ID ?? "library";
  return {
    runner: (model, body, workload, route) =>
      proxy.env.AI.run(model, providerBody(model, body), {
        gateway: { id: gateway, metadata: { evaluation: workload } },
        ...(route?.provider
          ? { extraHeaders: { "cf-aig-allowed-providers": route.provider } }
          : {}),
      }),
    dispose: proxy.dispose,
  };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      model: { type: "string" },
      "case-field": { type: "string" },
      dimensions: { type: "string" },
      "embed-protocol": { type: "string" },
      provider: { type: "string" },
      record: { type: "string" },
      recorded: { type: "string" },
      out: { type: "string" },
    },
  });
  const workload = positionals[0] ?? "";
  if (!isWorkload(workload) || !values.model) {
    console.error(`usage: eval <${WORKLOADS.join("|")}> --model <model> [options]`);
    process.exit(2);
  }
  const recorded: Record<string, unknown> = values.recorded
    ? (JSON.parse(readFileSync(values.recorded, "utf8")) as Record<string, unknown>)
    : values.record && existsSync(values.record)
      ? (JSON.parse(readFileSync(values.record, "utf8")) as Record<string, unknown>)
      : {};
  const live = values.recorded ? null : await bindingRunner();
  try {
    const runner = recordingRunner(live?.runner ?? null, recorded, Boolean(values.record));
    const models = evalModels(workload, values.model, runner, {
      caseField: values["case-field"] === "input" ? "input" : "state",
      dimensions: values.dimensions ? Number(values.dimensions) : 1024,
      embedProtocol: values["embed-protocol"] === "openai" ? "openai" : "workers-ai",
      ...(values.provider ? { provider: values.provider } : {}),
    });
    const score = await runEvaluation(workload, models, values.model);
    const markdown = report(score);
    console.log(markdown);
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n\n`);
    if (values.out) writeFileSync(values.out, `${JSON.stringify(score, null, 2)}\n`);
  } finally {
    if (values.record) writeFileSync(values.record, `${JSON.stringify(recorded, null, 1)}\n`);
    await live?.dispose();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
