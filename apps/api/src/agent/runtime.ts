/**
 * The agent runtime behind an internal interface (docs/architecture.md, "Agent roles"; decision
 * 37). The API, the scheduler and the pipeline only use `AgentRuntime`, so Pi Durable on PiHarness
 * (./pi.ts) can be replaced without touching them.
 */
import type { LibrarianAnswer } from "@library/schema";

/** Work handed to a user's Librarian. Events and schedules start it (decision 36). */
export type AgentTask =
  /** The daily queue review, then optional insights. */
  | { kind: "review" }
  /** Read new Periodicals entries and promote picks to Acquisitions. */
  | { kind: "periodicals" }
  /** Follow the references cited in a new highlight. */
  | { kind: "references"; highlightId: string }
  /** The owner replied to a Bulletin entry. */
  | { kind: "reply"; bulletinId: string };

export type AgentTaskKind = AgentTask["kind"];

export interface RunReceipt {
  runId: string;
  /**
   * `submitted`: handed to the model, durably; `done`: finished without the model; `skipped`:
   * nothing to do, or the budget does not allow it (`reason` says which).
   */
  status: "submitted" | "done" | "skipped";
  reason?: string;
}

export interface AgentRuntime {
  /**
   * Hands a task to the user's agent and returns once it is stored. The same `operationId` twice
   * is one run.
   */
  run(userId: string, task: AgentTask, operationId?: string): Promise<RunReceipt>;
  /** Asks the Librarian a question and waits for its answer. Throws `BudgetRefused` at 100%. */
  ask(userId: string, question: string): Promise<LibrarianAnswer>;
}

/** The runtime this Worker uses. */
export function agentRuntime(env: Pick<Env, "LIBRARIAN">): AgentRuntime {
  return {
    run: (userId, task, operationId) =>
      env.LIBRARIAN.get(env.LIBRARIAN.idFromName(userId)).run(userId, task, operationId),
    ask: async (userId, question) => {
      const answer = await env.LIBRARIAN.get(env.LIBRARIAN.idFromName(userId)).ask(
        userId,
        question,
      );
      if ("refused" in answer) throw new AgentBudgetRefused(answer.refused);
      return answer;
    },
  };
}

/** The budget does not allow this agent work now. */
export class AgentBudgetRefused extends Error {}
