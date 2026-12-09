/**
 * The output limit of every Librarian and Publicist model call (issue #142, decision 410). Pi sends
 * no limit of its own, and the Agents SDK's pi-ai adapter sends `max_tokens` to Workers AI only
 * when one is given, so a Workers AI model fell back to that platform's default of 256 tokens: each
 * run stopped in the middle of its first reply, before any tool call, and the Encyclopedia stayed
 * empty. Every request now carries a limit, the model's own when it is lower.
 */
import type { Provider } from "@earendil-works/pi-ai/models";

/** Room for a long section written with write_section, and the reasoning before it. */
export const AGENT_MAX_TOKENS = 8_192;

/** The limit for one model: ours, or the model's own maximum when it is lower. */
export function outputLimit(modelMax: number | undefined): number {
  return modelMax && modelMax > 0 ? Math.min(modelMax, AGENT_MAX_TOKENS) : AGENT_MAX_TOKENS;
}

/** The provider, with a limit on every request that does not already set one. */
export function withOutputLimit(provider: Provider): Provider {
  return new Proxy(provider, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver);
      if ((key !== "stream" && key !== "streamSimple") || typeof value !== "function") return value;
      return (model: { maxTokens?: number }, context: unknown, options?: { maxTokens?: number }) =>
        value.call(target, model, context, {
          ...options,
          maxTokens: options?.maxTokens ?? outputLimit(model.maxTokens),
        });
    },
  });
}
