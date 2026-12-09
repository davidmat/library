/**
 * The admin page's AI settings (decision 179): the model behind every workload alias, chosen by an
 * admin, laid over the defaults in the API Worker's configuration.
 */
import { z } from "zod";

export const AI_WORKLOADS = [
  "summarise",
  "decide",
  "relate",
  "embed",
  "agent",
  "repair",
  "transcribe",
  "watch",
  "websearch",
  "describe",
] as const;
export type AiWorkload = (typeof AI_WORKLOADS)[number];

export const AiModelKind = z.enum(["chat", "decision", "embedding", "video", "speech", "search"]);
export type AiModelKind = z.infer<typeof AiModelKind>;

/**
 * US dollars per million tokens in and out (per million seconds of audio for speech, per million
 * searches for search).
 */
export const AiPrice = z.object({
  input: z.number().nonnegative().max(10_000),
  output: z.number().nonnegative().max(10_000),
});
export type AiPrice = z.infer<typeof AiPrice>;

const modelName = z.string().trim().min(1).max(200);

/** One workload's model setting. Which fields apply depends on `kind`. */
export const AiSetting = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("chat"),
    model: modelName,
    fallback: modelName.optional(),
    price: AiPrice,
  }),
  z.object({
    kind: z.literal("decision"),
    model: modelName,
    caseField: z.enum(["input", "state"]),
    price: AiPrice,
  }),
  z.object({
    kind: z.literal("embedding"),
    model: modelName,
    protocol: z.enum(["workers-ai", "openai"]),
    dimensions: z.number().int().positive(),
    minSimilarity: z.number().min(-1).max(1),
    price: AiPrice,
  }),
  z.object({
    kind: z.literal("video"),
    model: modelName,
    protocol: z.literal("gemini"),
    price: AiPrice,
  }),
  z.object({
    kind: z.literal("speech"),
    model: modelName,
    chunkBytes: z.number().int().positive().max(25_000_000),
    price: AiPrice,
  }),
  z.object({
    kind: z.literal("search"),
    /** The web search provider AI Gateway calls: `exa`, `linkup` or `ceramic`. */
    model: modelName,
    limit: z.number().int().min(1).max(10),
    price: AiPrice,
  }),
]);
export type AiSetting = z.infer<typeof AiSetting>;

/** A model the admin page offers, from the catalogue in the API's configuration. */
export const AiCatalogueModel = z.object({
  model: z.string(),
  label: z.string(),
  provider: z.string(),
  kind: AiModelKind,
  price: AiPrice,
  /**
   * Measured quality per workload, from 0 to 1: the model test bench's latest run where there is
   * one, else the older evaluations (decision 400). The admin page ranks a workload's models by it.
   */
  scores: z.partialRecord(z.enum(AI_WORKLOADS), z.number().min(0).max(1)).optional(),
  note: z.string().optional(),
  caseField: z.enum(["input", "state"]).optional(),
  protocol: z.enum(["workers-ai", "openai", "gemini"]).optional(),
  dimensions: z.number().int().positive().optional(),
  minSimilarity: z.number().optional(),
  chunkBytes: z.number().int().positive().optional(),
  limit: z.number().int().min(1).max(10).optional(),
});
export type AiCatalogueModel = z.infer<typeof AiCatalogueModel>;

export const AiWorkloadState = z.object({
  workload: z.enum(AI_WORKLOADS),
  kind: AiModelKind,
  /** What is used now: the admin's setting, or the default. */
  current: AiSetting,
  /** What the Worker's configuration says; "Reset to default" returns to it. */
  default: AiSetting,
  /** When an admin last changed it, and who; null while the default is used. */
  changed: z.object({ at: z.number(), by: z.string() }).nullable(),
});
export type AiWorkloadState = z.infer<typeof AiWorkloadState>;

/** Progress of re-embedding the library after the embedding model changed, over every account. */
export const ReembedProgress = z.object({
  model: z.string(),
  done: z.number().int(),
  total: z.number().int(),
  running: z.boolean(),
  startedAt: z.number(),
  finishedAt: z.number().nullable(),
});
export type ReembedProgress = z.infer<typeof ReembedProgress>;

/**
 * Response of `POST /admin/ai/websearch/try`: one real search with the provider in use, so an
 * admin can see that its key works. `error` is the provider's or gateway's answer when it failed.
 */
export const WebSearchTrial = z.object({
  provider: z.string(),
  query: z.string(),
  ok: z.boolean(),
  results: z.array(z.object({ url: z.string(), title: z.string() })),
  error: z.string().nullable(),
});
export type WebSearchTrial = z.infer<typeof WebSearchTrial>;

/** Response of `GET /admin/ai` and of every change to it. */
export const AiSettings = z.object({
  workloads: z.array(AiWorkloadState),
  catalogue: z.array(AiCatalogueModel),
  /** The vector index's size: an embedding model must produce vectors of this length. */
  embedDimensions: z.number().int(),
  reembed: ReembedProgress.nullable(),
});
export type AiSettings = z.infer<typeof AiSettings>;

/**
 * An invite, as the admin page lists it (decision 241). The token is never stored, so a link can
 * be shown only once, in the answer to `POST /admin/invites`.
 */
export const Invite = z.object({
  id: z.string(),
  note: z.string().nullable(),
  createdAt: z.number(),
  expiresAt: z.number(),
  usedAt: z.number().nullable(),
  /** The account it created, once used. */
  usedBy: z.string().nullable(),
  /** Set when an admin withdrew it before it was used. */
  revoked: z.boolean(),
});
export type Invite = z.infer<typeof Invite>;

export const INVITE_MAX_DAYS = 30;

/** Body of `POST /admin/invites`. */
export const CreateInvite = z.object({
  note: z.string().trim().max(200).optional(),
  days: z.number().int().min(1).max(INVITE_MAX_DAYS).default(7),
});
export type CreateInvite = z.input<typeof CreateInvite>;

/** Answer of `POST /admin/invites`: the link, shown this once. */
export const CreatedInvite = z.object({ invite: Invite, link: z.string() });
export type CreatedInvite = z.infer<typeof CreatedInvite>;

/** Answer of `GET /admin/invites`, newest first. */
export const InviteList = z.object({ invites: z.array(Invite) });
export type InviteList = z.infer<typeof InviteList>;
