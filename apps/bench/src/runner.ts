/**
 * Calls models through the AI Gateway, as the API Worker's `gatewayRunner` does, with the run
 * named in the gateway's log metadata so bench calls can be told from the app's.
 */
import type { Runner } from "@library/ai";

export function benchRunner(
  env: Pick<Env, "AI" | "AI_GATEWAY_ID">,
  runId: string,
  role: "candidate" | "judge",
): Runner {
  return async (model, body, workload, route) => {
    if (workload === "websearch") {
      const { query, limit } = body as { query: string; limit?: number };
      const response = await env.AI.websearch({
        gatewayId: env.AI_GATEWAY_ID,
        provider: model,
        query,
        ...(limit ? { limit } : {}),
      } as never);
      if (!response.ok)
        throw new Error(
          `web search failed (${response.status}): ${(await response.text()).slice(0, 300)}`,
        );
      return response.json();
    }
    return env.AI.run(model as Parameters<Ai["run"]>[0], body as never, {
      gateway: { id: env.AI_GATEWAY_ID, metadata: { bench: runId, role, workload } },
      ...(route?.provider ? { extraHeaders: { "cf-aig-allowed-providers": route.provider } } : {}),
    }) as Promise<unknown>;
  };
}
