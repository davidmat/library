/**
 * The agent runtime's implementation: Pi Durable hosted in a Durable Object by PiHarness from the
 * Agents SDK, one object per user (decisions 36 and 37; versions pinned in package.json). Pi owns
 * each run's transcript, tool calls, retries and crash recovery in the object's SQLite storage;
 * PiHarness wakes the object with an alarm when Pi has unfinished work, so a run cut off by an
 * eviction or a deploy resumes on its own.
 *
 * Each task gets its own Pi session, so runs do not grow one endless transcript: what the
 * Librarian remembers between runs lives in the library (Membership, the profile, the Bulletin and
 * its replies), loaded on every request.
 */
import { DurableObject } from "cloudflare:workers";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import { createModels, type Provider } from "@earendil-works/pi-ai/models";
import {
  createRegistry,
  GenerationTask,
  Harness,
  hook,
  type ModelRef,
} from "@earendil-works/pi-durable";
import { costMicroEur, type Priority } from "@library/ai";
import type { LibrarianAnswer } from "@library/schema";
import { PiHarness } from "agents/harness/pi";
import { Lifecycle } from "agents/lifecycle";
import { workloadConfig } from "../ai";
import { Bulletin } from "../bulletin";
import { changeRow } from "../changes";
import { Highlights } from "../highlights";
import { Ledger } from "../ledger";
import { excludedBy } from "../librarian";
import { Library } from "../library";
import { interestWeight, Members } from "../membership";
import { freshReferences } from "../references";
import { reviewQueue } from "../review";
import { newId, now } from "../util";
import { withCitations } from "./answer";
import { agentHost } from "./host";
import { contextSections, LIBRARIAN_INSTRUCTIONS } from "./prompts";
import type { AgentTask, RunReceipt } from "./runtime";
import { librarianTools } from "./tools";

/** The workload alias every agent model call names (docs/architecture.md, "Models"). */
const AGENT_ROUTE = "dynamic/agent";
/** Most tool rounds in one run. */
const MAX_TURNS = 16;
/** Periodicals entries one reading run looks at. */
const ENTRIES_PER_RUN = 40;

/** Each kind of run and the budget priority of its model calls (decision 125). */
const PRIORITY: Record<string, Priority> = {
  insights: "optional",
  periodicals: "optional",
  references: "optional",
  reply: "standard",
  ask: "standard",
};

type RunKind = "insights" | "periodicals" | "references" | "reply" | "ask";

interface RunRow {
  id: string;
  operation_id: string;
  session: string;
  kind: RunKind;
  priority: Priority;
  highlight_id: string | null;
}

export class Librarian extends DurableObject<Env> {
  private readonly registry = createRegistry();
  private installed = false;
  private gateway: Promise<{ provider: Provider; model: ModelRef }> | null = null;

  readonly harness = new PiHarness({
    agentName: "librarian",
    harness: async ({ storage, context, instrument }) => {
      const models = createModels();
      models.setProvider((await this.models()).provider);
      this.installExtension();
      return Harness.open(storage, instrument({ models, registry: this.registry }), context);
    },
    defaults: { maxTurns: MAX_TURNS },
  });

  readonly lifecycle = Lifecycle.install(this).use(this.harness);

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(
      `CREATE TABLE IF NOT EXISTS librarian_runs (
         id TEXT PRIMARY KEY, operation_id TEXT NOT NULL UNIQUE, session TEXT NOT NULL,
         kind TEXT NOT NULL, priority TEXT NOT NULL, highlight_id TEXT, created_at INTEGER NOT NULL)`,
    );
  }

  /** The bindings to use: the object's own, or a test's replacements. */
  private hostEnv(): Env {
    return { ...this.env, ...agentHost.env } as Env;
  }

  /** The user this object belongs to (objects are named by user id). */
  private userId(): string {
    const id = this.ctx.storage.kv.get<string>("userId");
    if (!id) throw new Error("the Librarian has no user yet");
    return id;
  }

  private remember(userId: string): void {
    const known = this.ctx.storage.kv.get<string>("userId");
    if (known && known !== userId) throw new Error("this Librarian belongs to another user");
    if (!known) this.ctx.storage.kv.put("userId", userId);
  }

  private runFor(session: string): RunRow | null {
    const rows = this.ctx.storage.sql
      .exec<Record<string, string | null>>(
        "SELECT id, operation_id, session, kind, priority, highlight_id FROM librarian_runs WHERE session = ?",
        session,
      )
      .toArray();
    return (rows[0] as unknown as RunRow) ?? null;
  }

  /**
   * The model provider and the `agent` workload's model: AI Gateway through the `AI` binding,
   * naming the gateway's dynamic route (decision 124), or a test's provider. The Agents SDK's
   * pi-ai adapter is loaded only when it is used.
   */
  private models(): Promise<{ provider: Provider; model: ModelRef }> {
    const test = agentHost.provider;
    if (test)
      return Promise.resolve({
        provider: test.provider,
        model: { provider: test.model.provider, modelId: test.model.id },
      });
    this.gateway ??= import("agents/models/pi-ai").then(({ createAI }) => {
      const ai = createAI({ binding: this.env.AI, id: this.env.AI_GATEWAY_ID });
      const model = ai(AGENT_ROUTE);
      return { provider: ai.provider, model: { provider: model.provider, modelId: model.id } };
    });
    return this.gateway;
  }

  /** The Librarian's extension: instructions, the context loaded on every request, tools, metering. */
  private installExtension(): void {
    if (this.installed) return;
    this.installed = true;
    const sections = async () => contextSections(this.hostEnv().DB, this.userId());
    this.registry.install({
      name: "librarian",
      sections: [
        { key: "librarian_role", render: () => LIBRARIAN_INSTRUCTIONS, tag: false },
        { key: "membership", render: async () => (await sections()).membership },
        { key: "notes_to_the_librarian", render: async () => (await sections()).notes },
        { key: "interest_profile", render: async () => (await sections()).profile },
        { key: "owner_replies", render: async () => (await sections()).replies },
      ],
      tools: librarianTools({
        env: () => this.hostEnv(),
        userId: () => this.userId(),
        run: (session) => {
          const run = this.runFor(session);
          return run
            ? { id: run.id, kind: run.kind as never, highlightId: run.highlight_id }
            : null;
        },
      }),
      hooks: [
        hook(GenerationTask, {
          // Every agent model call is metered into the user's ledger (decision 125).
          afterResponse: async (message: AssistantMessage, api) => {
            const run = this.runFor(String(api.conversationId));
            await this.meter(message, run?.priority ?? "standard");
          },
        }),
      ],
    });
  }

  private async meter(message: AssistantMessage, priority: Priority): Promise<void> {
    const env = this.hostEnv();
    const usage = {
      input: message.usage.input + message.usage.cacheRead + message.usage.cacheWrite,
      output: message.usage.output,
    };
    const config = workloadConfig(env);
    await new Ledger(env.DB, this.userId()).record(
      "agent",
      priority,
      usage,
      costMicroEur(config, "agent", usage),
    );
  }

  /** Whether the budget admits a run of this kind now. */
  private async admits(kind: RunKind): Promise<boolean> {
    return new Ledger(this.hostEnv().DB, this.userId()).admit(
      "agent",
      PRIORITY[kind] ?? "standard",
    );
  }

  /** Starts a Pi session for a run, once per operation id, and submits its prompt. */
  private async submit(
    kind: RunKind,
    operationId: string,
    prompt: string,
    highlightId: string | null = null,
  ): Promise<RunReceipt> {
    const existing = this.ctx.storage.sql
      .exec<{ id: string }>("SELECT id FROM librarian_runs WHERE operation_id = ?", operationId)
      .toArray()[0];
    if (existing) return { runId: existing.id, status: "submitted", reason: "already submitted" };
    const session = await this.harness.sessions.create({
      agent: { model: (await this.models()).model },
    });
    const runId = newId();
    this.ctx.storage.sql.exec(
      "INSERT INTO librarian_runs (id, operation_id, session, kind, priority, highlight_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      runId,
      operationId,
      session.id,
      kind,
      PRIORITY[kind] ?? "standard",
      highlightId,
      now(),
    );
    await session.submit(prompt, {
      operationId,
      entry: { kind: `app.librarian.${kind}`, data: { runId } },
    });
    return { runId, status: "submitted" };
  }

  /** Runs a task (the `AgentRuntime.run` of this implementation). */
  async run(userId: string, task: AgentTask, operationId?: string): Promise<RunReceipt> {
    this.remember(userId);
    const opId = operationId ?? `${task.kind}:${newId()}`;
    switch (task.kind) {
      case "review":
        return this.review(opId);
      case "periodicals":
        return this.readPeriodicals(opId);
      case "references":
        return this.followReferences(opId, task.highlightId);
      case "reply":
        return this.answerReply(opId, task.bulletinId);
    }
  }

  /** The daily review needs no model; the insights run after it is optional. */
  private async review(operationId: string): Promise<RunReceipt> {
    const env = this.hostEnv();
    const done = this.ctx.storage.kv.get<string>(`review:${operationId}`);
    if (done) return { runId: done, status: "done", reason: "already reviewed" };
    const runId = newId();
    const result = await reviewQueue(env.DB, this.userId(), { runId });
    this.ctx.storage.kv.put(`review:${operationId}`, runId);
    if (!(await this.admits("insights")))
      return { runId, status: "done", reason: "budget: no insights above 80%" };
    const moved = result.moved.map((m) => `- [item:${m.itemId}] ${m.title}`).join("\n");
    await this.submit(
      "insights",
      `insights:${operationId}`,
      `Daily upkeep. The queue was just reviewed: ${result.ranked} items re-ranked${
        moved ? `, and these moved to the Stacks after 90 days untouched:\n${moved}` : "."
      }\n\nLook at what the owner saved and highlighted recently (search the library). Tidy tags and Topics where they are clearly wrong or duplicated, and post at most two Bulletin entries with insights or connections worth the owner's attention. If nothing is worth saying, say nothing.`,
    );
    return { runId, status: "submitted" };
  }

  /**
   * Reads new Periodicals entries: the ones Membership or the profile rule out are read and set
   * aside without the model; the rest go to the model, which promotes its picks to Acquisitions.
   */
  private async readPeriodicals(operationId: string): Promise<RunReceipt> {
    const env = this.hostEnv();
    const userId = this.userId();
    if (!(await this.admits("periodicals")))
      return { runId: "", status: "skipped", reason: "budget: no discovery above 80%" };
    const at = now();
    const { results } = await env.DB.prepare(
      `SELECT e.id, e.url, e.title, e.author, e.summary, s.title AS source FROM entries e JOIN sources s ON s.id = e.source_id
       WHERE e.user_id = ? AND e.state = 'unread' AND e.deleted_at IS NULL AND e.expires_at > ?
       ORDER BY e.sort_at DESC LIMIT ?`,
    )
      .bind(userId, at, ENTRIES_PER_RUN)
      .all<{
        id: string;
        url: string;
        title: string | null;
        author: string | null;
        summary: string | null;
        source: string | null;
      }>();
    if (!results.length) return { runId: "", status: "skipped", reason: "no new entries" };

    const members = new Members(env.DB, userId);
    const [membership, interests, known] = await Promise.all([
      members.get(),
      members.interests(),
      env.DB.prepare(
        `SELECT url FROM items WHERE user_id = ? AND deleted_at IS NULL AND url IN (SELECT url FROM entries WHERE user_id = ? AND state = 'unread')
         UNION SELECT url FROM acquisitions WHERE user_id = ? AND state != 'withdrawn'`,
      )
        .bind(userId, userId, userId)
        .all<{ url: string }>(),
    ]);
    const avoided = interests.filter((i) => interestWeight(i) <= -0.5);
    const knownUrls = new Set(known.results.map((r) => r.url));
    const candidates = results.filter((entry) => {
      const texts = [entry.title ?? "", entry.summary ?? "", entry.url];
      if (knownUrls.has(entry.url) || excludedBy(membership.settings.exclusions, texts))
        return false;
      return !avoided.some((i) =>
        i.kind === "author"
          ? entry.author?.toLowerCase() === i.key.toLowerCase()
          : excludedBy([i.key], i.kind === "site" ? [entry.url] : texts),
      );
    });
    // Every entry looked at is now read by the Librarian (docs/data-model.md, Entry states).
    await env.DB.batch(
      results.flatMap((entry) => [
        env.DB.prepare(
          "UPDATE entries SET state = 'read', updated_at = ? WHERE user_id = ? AND id = ? AND state = 'unread'",
        ).bind(at, userId, entry.id),
        changeRow(env.DB, userId, "entry", entry.id, { state: "read", updatedAt: at }),
      ]),
    );
    if (!candidates.length)
      return { runId: "", status: "done", reason: "nothing new fits Membership and the profile" };
    const list = candidates
      .map(
        (e) =>
          `- [entry:${e.id}] ${e.title ?? e.url}${e.source ? ` (${e.source})` : ""}${
            e.author ? `, by ${e.author}` : ""
          }\n  ${(e.summary ?? "").slice(0, 300)}`,
      )
      .join("\n");
    return this.submit(
      "periodicals",
      operationId,
      `New Periodicals entries to read:\n${list}\n\nPromote only those the owner would clearly want, given the interest profile, Membership and their replies: call propose_acquisition with the entry's id and a reason for each. Skip the rest; they stay in Periodicals.`,
    );
  }

  /** Follows the references cited in a highlighted passage (decision 43). */
  private async followReferences(operationId: string, highlightId: string): Promise<RunReceipt> {
    const env = this.hostEnv();
    const userId = this.userId();
    const highlight = await new Highlights(env.DB, userId).get(highlightId);
    if (!highlight) return { runId: "", status: "skipped", reason: "no such highlight" };
    const item = await new Library(env.DB, userId).getItem(highlight.itemId);
    if (!item) return { runId: "", status: "skipped", reason: "nothing to read" };
    const fresh = await freshReferences(env.DB, userId, highlightId);
    if (!fresh.length) return { runId: "", status: "skipped", reason: "no new references" };
    if (!(await this.admits("references")))
      return { runId: "", status: "skipped", reason: "budget: no discovery above 80%" };
    return this.submit(
      "references",
      operationId,
      `The owner highlighted this passage in [item:${item.id}] "${item.title ?? item.url}":\n\n> ${highlight.quote}\n\nIt cites:\n${fresh
        .map((r) => `- ${r.url} ("${r.text}")`)
        .join(
          "\n",
        )}\n\nA highlighted citation is a strong sign of interest. Suggest the references worth reading with propose_acquisition (url, a title if you can tell it, and a reason that names the passage). Skip ones that are not worth it, such as navigation or the author's own home page.`,
      highlightId,
    );
  }

  /** A reply from the owner reaches the Librarian at once. */
  private async answerReply(operationId: string, bulletinId: string): Promise<RunReceipt> {
    const env = this.hostEnv();
    const entry = await new Bulletin(env.DB, this.userId()).get(bulletinId);
    if (!entry?.reply) return { runId: "", status: "skipped", reason: "no reply" };
    if (!(await this.admits("reply")))
      return { runId: "", status: "skipped", reason: "budget: the monthly budget is used up" };
    return this.submit(
      "reply",
      operationId,
      `The owner replied in the Bulletin.\n\nYour entry (${entry.kind}):\n${entry.body}\n\nTheir reply:\n${entry.reply}\n\nDo what the reply asks. If it tells you what they want more or less of, record it with adjust_interest so your next runs follow it. If it asks a question, answer it with a short Bulletin entry.`,
    );
  }

  /** Answers a question about the library, citing items and highlights. */
  async ask(userId: string, question: string): Promise<LibrarianAnswer | { refused: string }> {
    this.remember(userId);
    if (!(await this.admits("ask"))) return { refused: "the monthly model budget is used up" };
    const operationId = `ask:${newId()}`;
    const { runId } = await this.submit(
      "ask",
      operationId,
      `The owner asks: ${question}\n\nAnswer from the library only: search it, read what you need, and cite each item or highlight you rely on as [item:<id>] or [highlight:<id>].`,
    );
    const run = this.ctx.storage.sql
      .exec<{ session: string }>("SELECT session FROM librarian_runs WHERE id = ?", runId)
      .toArray()[0];
    const result = await this.harness.session(run?.session).wait(operationId);
    if (result.status !== "done" || !result.text)
      return { answer: "The Librarian could not answer just now. Try again later.", citations: [] };
    return withCitations(this.hostEnv().DB, userId, result.text);
  }

  /** For tests and diagnostics: the runs this object has started, and whether any is busy. */
  async runs(): Promise<{ id: string; kind: string; session: string; busy: boolean }[]> {
    const rows = this.ctx.storage.sql
      .exec<{ id: string; kind: string; session: string }>(
        "SELECT id, kind, session FROM librarian_runs ORDER BY created_at",
      )
      .toArray();
    return Promise.all(
      rows.map(async (r) => ({ ...r, busy: await this.harness.session(r.session).busy() })),
    );
  }

  /** Waits until a run has settled (tests use it). */
  async settle(runId: string): Promise<{ status: string; reason?: string; text?: string }> {
    const row = this.ctx.storage.sql
      .exec<{ operation_id: string; session: string }>(
        "SELECT operation_id, session FROM librarian_runs WHERE id = ?",
        runId,
      )
      .toArray()[0];
    if (!row) return { status: "missing" };
    const result = await this.harness.session(row.session).wait(row.operation_id);
    return {
      status: result.status,
      ...(result.reason ? { reason: result.reason } : {}),
      ...(result.text ? { text: result.text } : {}),
    };
  }
}
