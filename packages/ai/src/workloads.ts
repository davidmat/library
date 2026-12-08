/**
 * Workload aliases (docs/architecture.md, "Models"). Application code names a workload; which
 * model serves it lives in configuration: an AI Gateway dynamic route for chat workloads, and the
 * `WORKLOADS` variable of the API Worker for decision, embedding, video and speech workloads,
 * whose requests are not in the chat-completions shape that gateway routes accept (decisions 124
 * and 138).
 */

export const WORKLOADS = [
  "decide",
  "repair",
  "summarise",
  "relate",
  "watch",
  "transcribe",
  "embed",
  "agent",
] as const;
export type Workload = (typeof WORKLOADS)[number];

/** The request shape a workload's model speaks. */
export type WorkloadKind = "decision" | "chat" | "embedding" | "video" | "speech";

export const WORKLOAD_KIND: Record<Workload, WorkloadKind> = {
  decide: "decision",
  repair: "chat",
  summarise: "chat",
  relate: "chat",
  watch: "video",
  transcribe: "speech",
  embed: "embedding",
  agent: "chat",
};

export function isWorkload(name: string): name is Workload {
  return (WORKLOADS as readonly string[]).includes(name);
}

/**
 * How much a call matters when the monthly budget runs low (decision 32): optional calls stop at
 * 80% of the budget, standard calls at 100%, and essential calls (enrichment every new save needs)
 * always run.
 */
export type Priority = "essential" | "standard" | "optional";
