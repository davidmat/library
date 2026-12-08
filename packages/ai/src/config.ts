/**
 * Workload configuration: the `WORKLOADS` variable of the API Worker (JSON). It names the model
 * behind each decision, embedding, video and speech alias, and the price of every alias so calls can be metered
 * before the gateway's own logs arrive. Chat aliases are AI Gateway dynamic routes named after the
 * alias, so only their price is here. Model identifiers live here and in the gateway, never in
 * application code (CLAUDE.md, decision 29).
 */
import { z } from "zod";
import { WORKLOADS, type Workload } from "./workloads.ts";

/** US dollars per million tokens (or units) in and out, as the provider lists them. */
const Price = z.object({ input: z.number().nonnegative(), output: z.number().nonnegative() });

const DecisionModel = z.object({
  model: z.string().min(1),
  /**
   * The request field that carries the case: Google's Decisions API calls it `input`, the
   * SystemOne API (spoken by other decision models) calls it `state`.
   */
  caseField: z.enum(["input", "state"]),
});

const EmbeddingModel = z.object({
  model: z.string().min(1),
  /** Workers AI's `{ text: [] }` request, or the OpenAI-style `{ input: [], dimensions }`. */
  protocol: z.enum(["workers-ai", "openai"]),
  dimensions: z.number().int().positive(),
  /**
   * The least cosine similarity a meaning-based search match needs. Depends on the model, so it
   * is set beside it from the `embed` evaluation set.
   */
  minSimilarity: z.number().min(-1).max(1).default(0.5),
});

/**
 * The video model behind `watch`: a Gemini model, which takes a public YouTube address as input
 * and answers in Gemini's own request and reply shape.
 */
const VideoModel = z.object({
  model: z.string().min(1),
  protocol: z.literal("gemini"),
});

/**
 * The speech-to-text model behind `transcribe` (Workers AI Whisper: base64 audio in, WebVTT out).
 * Its price is per million seconds of audio, so `prices.transcribe.input` is dollars per million
 * seconds.
 */
const SpeechModel = z.object({
  model: z.string().min(1),
  /** Bytes of audio sent in one request; longer files are sent in pieces of this size. */
  chunkBytes: z.number().int().positive().default(1_048_576),
});

export const WorkloadConfig = z.object({
  /** Euros per US dollar, for the monthly budget, which is in euros (decision 32). */
  eurPerUsd: z.number().positive(),
  prices: z.record(z.enum(WORKLOADS), Price),
  decide: DecisionModel,
  embed: EmbeddingModel,
  watch: VideoModel,
  transcribe: SpeechModel,
});
export type WorkloadConfig = z.infer<typeof WorkloadConfig>;

export function parseWorkloadConfig(text: string): WorkloadConfig {
  return WorkloadConfig.parse(JSON.parse(text));
}

/** The gateway model name for a chat alias: its dynamic route. */
export function chatRoute(workload: Workload): string {
  return `dynamic/${workload}`;
}

/** Cost of a call in micro-euros, from the token counts the provider reported or estimated. */
export function costMicroEur(
  config: WorkloadConfig,
  workload: Workload,
  usage: { input: number; output: number },
): number {
  const price = config.prices[workload];
  if (!price) return 0;
  const usd = (usage.input * price.input + usage.output * price.output) / 1_000_000;
  return Math.round(usd * config.eurPerUsd * 1_000_000);
}

/** A rough token count for text a provider did not count for us (about four characters a token). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
