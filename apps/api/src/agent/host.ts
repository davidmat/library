/**
 * What the Librarian's Durable Object uses from its host: the model provider and bindings. Tests
 * replace them (a faux model provider replaying recorded runs, the in-memory vector index), since
 * tests run offline; production uses neither override.
 */
import type { Provider } from "@earendil-works/pi-ai/models";

export interface AgentHostOverrides {
  /** A pi-ai provider to use instead of AI Gateway, with the model every session uses. */
  provider?: { provider: Provider; model: { provider: string; id: string } };
  /** Bindings to use instead of the object's own. */
  env?: Partial<Env>;
}

export const agentHost: AgentHostOverrides = {};
