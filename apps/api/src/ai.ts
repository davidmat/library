/**
 * The API's access to models: a `Models` for one user, metered by that user's ledger, calling AI
 * Gateway through the `AI` binding. Model identifiers come from configuration only (the
 * `WORKLOADS` variable and the gateway's dynamic routes), never from this code.
 */
import { Models, parseWorkloadConfig, type Runner, type WorkloadConfig } from "@library/ai";
import { Ledger } from "./ledger";

let cached: { text: string; config: WorkloadConfig } | null = null;

export function workloadConfig(env: Pick<Env, "WORKLOADS">): WorkloadConfig {
  const text = typeof env.WORKLOADS === "string" ? env.WORKLOADS : JSON.stringify(env.WORKLOADS);
  if (cached?.text !== text) cached = { text, config: parseWorkloadConfig(text) };
  return cached.config;
}

/** Sends requests through the gateway named in `AI_GATEWAY_ID`, tagged with user and workload. */
export function gatewayRunner(env: Pick<Env, "AI" | "AI_GATEWAY_ID">, userId: string): Runner {
  return (model, body, workload) =>
    env.AI.run(model as Parameters<Ai["run"]>[0], body as never, {
      gateway: { id: env.AI_GATEWAY_ID, metadata: { userId, workload } },
    }) as Promise<unknown>;
}

export function modelsFor(
  env: Pick<Env, "AI" | "AI_GATEWAY_ID" | "WORKLOADS" | "DB">,
  userId: string,
  runner: Runner = gatewayRunner(env, userId),
): Models {
  return new Models(workloadConfig(env), runner, new Ledger(env.DB, userId));
}
