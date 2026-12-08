/**
 * Ingestion pipeline stages (docs/architecture.md, "Capture and ingestion flow"). Each stage is a
 * queue message, is idempotent, and is retried by the queue. When a stage has failed on its last
 * attempt the item is marked failed and keeps whatever earlier stages produced.
 */
import { type Models, REPAIR_PROMPT, type Runner } from "@library/ai";
import { extract, type Repair } from "@library/extractor/server";
import { gatewayRunner, modelsFor } from "./ai";
import { connectHighlight, indexNote } from "./connect";
import { enrichItem } from "./enrichment";
import { Library } from "./library";
import { sha256Hex } from "./util";

/**
 * A pipeline queue message. Item stages carry the item; connect carries the new highlight; index
 * (re)embeds a note for search and has no job row, since an upsert is idempotent.
 */
export type PipelineMessage =
  | { stage: "snapshot" | "extract" | "enrich"; userId: string; itemId: string }
  | { stage: "connect"; userId: string; itemId: string; highlightId: string }
  | { stage: "index"; userId: string; noteId: string };

/** Must match max_retries of the queue consumer in wrangler.jsonc. */
export const MAX_ATTEMPTS = 6;

/** Where a client-supplied page waits between the save request and the snapshot stage. */
export function incomingKey(userId: string, itemId: string): string {
  return `incoming/${userId}/${itemId}.html`;
}

export function snapshotKey(userId: string, itemId: string, hash: string): string {
  return `snapshots/${userId}/${itemId}/${hash}.html`;
}

/** Visible text shorter than this means a plain fetch probably got a script shell or a block page. */
const MIN_FETCHED_TEXT = 500;

export interface StageDeps {
  /** Fetches a page from the internet (only when the client sent no content). */
  fetchPage: (url: string) => Promise<string>;
  repair?: Repair;
  /** Sends model requests for a user; tests replace the gateway with recorded replies. */
  runner?: (userId: string) => Runner;
}

export function defaultDeps(env: Env): StageDeps {
  return {
    fetchPage: (url) => fetchPage(env, url),
    runner: (userId) => gatewayRunner(env, userId),
  };
}

function messageUser(message: PipelineMessage): string {
  return message.userId;
}

/** Another delivery is running this stage; the message is retried later without counting a failure. */
export class StageBusy extends Error {}

export async function runStage(env: Env, message: PipelineMessage, deps: StageDeps): Promise<void> {
  const library = new Library(env.DB, message.userId);
  const runner = (deps.runner ?? ((userId: string) => gatewayRunner(env, userId)))(message.userId);
  const models = modelsFor(env, message.userId, runner);
  if (message.stage === "index") {
    await indexNote(env.DB, env.VECTORS, models, message.userId, message.noteId);
    return;
  }
  const item = await library.getItem(message.itemId);
  if (!item) return; // deleted since it was queued, or not this user's

  const target = message.stage === "connect" ? message.highlightId : "";
  const claim = await library.claim(item.id, message.stage, target);
  if (claim === "busy") throw new StageBusy(`${message.stage} is already running for ${item.id}`);

  if (message.stage === "enrich") {
    if (claim === "claimed") await enrichItem(env.DB, env.VECTORS, library, models, item.id);
    return;
  }
  if (message.stage === "connect") {
    if (claim === "claimed")
      await connectHighlight(env.DB, env.VECTORS, library, models, item.id, message.highlightId);
    return;
  }

  if (message.stage === "snapshot") {
    if (claim === "claimed") {
      const incoming = await env.SNAPSHOTS.get(incomingKey(library.userId, item.id));
      const captureMethod = incoming ? "client" : "server";
      const html = incoming ? await incoming.text() : await deps.fetchPage(item.url);
      const bytes = new TextEncoder().encode(html);
      const hash = await sha256Hex(bytes);
      const key = snapshotKey(library.userId, item.id, hash);
      await env.SNAPSHOTS.put(key, bytes, {
        httpMetadata: { contentType: "text/html; charset=utf-8" },
        customMetadata: { url: item.url, captureMethod },
      });
      await library.recordSnapshot(item.id, {
        key,
        captureMethod,
        contentHash: hash,
        contentType: "text/html",
        size: bytes.byteLength,
      });
      if (incoming) await env.SNAPSHOTS.delete(incomingKey(library.userId, item.id));
    } else if ((await library.jobStatus(item.id, "extract")) !== "queued") {
      return; // a duplicate delivery after extraction was already queued and taken
    }
    // Sent again by a duplicate delivery in case the first one stopped before sending it.
    await env.INGEST.send({
      stage: "extract",
      userId: library.userId,
      itemId: item.id,
    } satisfies PipelineMessage);
    return;
  }

  if (claim === "done") return; // content already stored: do not extract (or pay for repair) again
  const snapshot = await library.getSnapshot(item.id);
  if (!snapshot) throw new Error("no snapshot to extract from");
  const object = await env.SNAPSHOTS.get(snapshot.key);
  if (!object) throw new Error(`snapshot ${snapshot.key} is missing from R2`);
  // Repair is a model call: it goes through the metered workload unless a test injects one, and
  // never runs for an item marked "do not process" (decision 33).
  const repair = item.doNotProcess ? undefined : (deps.repair ?? meteredRepair(models));
  const result = await extract({ html: await object.text(), url: item.url, repair });
  const { enrich } = await library.recordContent(item.id, {
    blocks: result.blocks,
    extractor: result.extractor,
    quality: result.quality,
    trace: result.trace,
    title: result.title,
    author: result.author,
    language: result.language,
    type: result.type,
  });
  if (enrich)
    await env.INGEST.send({
      stage: "enrich",
      userId: library.userId,
      itemId: item.id,
    } satisfies PipelineMessage);
}

export async function handleBatch(
  batch: MessageBatch<PipelineMessage>,
  env: Env,
  deps = defaultDeps(env),
) {
  for (const message of batch.messages) {
    try {
      await runStage(env, message.body, deps);
      message.ack();
    } catch (error) {
      if (error instanceof StageBusy) {
        message.retry({ delaySeconds: 60 });
        continue;
      }
      const reason = error instanceof Error ? error.message : String(error);
      const body = message.body;
      if (body.stage === "index") {
        if (message.attempts >= MAX_ATTEMPTS) message.ack();
        else message.retry({ delaySeconds: 10 * 2 ** (message.attempts - 1) });
        continue;
      }
      const library = new Library(env.DB, messageUser(body));
      const target = body.stage === "connect" ? body.highlightId : "";
      if (message.attempts >= MAX_ATTEMPTS) {
        await library.recordFailure(body.itemId, body.stage, reason, target);
        message.ack();
      } else {
        await library.releaseAfterError(body.itemId, body.stage, reason, target);
        message.retry({ delaySeconds: 10 * 2 ** (message.attempts - 1) });
      }
    }
  }
}

/** Plain fetch first; Browser Rendering when the plain response is an error or nearly empty. */
export async function fetchPage(
  env: Pick<Env, "BROWSER">,
  url: string,
  fetchImpl = fetch,
): Promise<string> {
  let html = "";
  try {
    const response = await fetchImpl(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; LibraryBot/1.0)",
        Accept: "text/html,*/*",
      },
      redirect: "follow",
    });
    if (response.ok) html = await response.text();
  } catch {
    // Fall through to Browser Rendering.
  }
  if (visibleTextLength(html) >= MIN_FETCHED_TEXT) return html;
  try {
    const rendered = await env.BROWSER.quickAction("content", {
      url,
      gotoOptions: { waitUntil: "networkidle2" },
    });
    const body = (await rendered.json()) as { success: boolean; result?: string };
    if (rendered.ok && body.success && body.result) return body.result;
    if (!html) throw new Error(`Browser Rendering returned ${rendered.status}`);
  } catch (error) {
    if (!html) throw new Error(`could not fetch ${url}: ${(error as Error).message}`);
  }
  // Rendering failed, but the plain response had something: keep that.
  return html;
}

export function visibleTextLength(html: string): number {
  return html
    .replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim().length;
}

/**
 * Model repair through the `repair` workload (decision 97): an essential call, since the item
 * would otherwise be unreadable, metered like every other model call.
 */
export function meteredRepair(models: Models): Repair {
  return async ({ html, url }) =>
    repairText(
      await models.chat(
        "repair",
        [
          { role: "system", content: REPAIR_PROMPT },
          { role: "user", content: `URL: ${url}\n\n${html}` },
        ],
        "essential",
      ),
    );
}

/** Reads the Markdown out of a repair reply, without a code fence around it. */
export function repairText(text: string): string {
  if (!text.trim()) throw new Error("repair returned no text");
  return text.replace(/^```(?:markdown|md)?\n([\s\S]*)\n```\s*$/, "$1");
}
