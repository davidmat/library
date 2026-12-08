/**
 * The remote MCP server (docs/architecture.md, "MCP"; decision 170). Assistants such as Claude and
 * ChatGPT search, read, save, tag, highlight, annotate and add to Collections in the library of the
 * person who authorised them. There is no tool that archives, dismisses or deletes (decision 44); a
 * test enumerates the tools to prove it.
 *
 * The server is stateless (MCP 2026-07-28): `createMcpHandler` builds a fresh `McpServer` for every
 * request, and the user comes from the OAuth token the resource server verified (`oauth.ts`).
 */

import { contentText } from "@library/reader/text";
import { ItemType } from "@library/schema";
import { McpServer, requireScopes } from "@modelcontextprotocol/server";
import { createMcpHandler, getMcpAuthContext } from "agents/mcp/server";
import { z } from "zod";
import pkg from "../package.json";
import { modelsFor } from "./ai";
import { AssistantActions } from "./assistant";
import { Collections } from "./collections";
import { itemEnrichment } from "./enrichment";
import { Highlights } from "./highlights";
import { Library } from "./library";
import { search } from "./search";

export const MCP_PATH = "/mcp";

/** OAuth scopes (decision 171): reading the library, and adding to it. */
export const SCOPES = { read: "library:read", write: "library:write" } as const;

/** What the authorization stored for a token (`completeAuthorization` props). */
export interface McpProps {
  userId: string;
  clientName: string;
}

/** Tools that read, and tools that add. Nothing else is registered. */
export const READ_TOOLS = ["search", "read_item", "read_highlights", "list_collections"] as const;
export const WRITE_TOOLS = ["save", "tag", "highlight", "annotate", "add_to_collection"] as const;

const INSTRUCTIONS = `This is the user's personal Library: articles, videos, tweets, PDFs, repos and tools they saved to come back to, with their highlights and notes.
Use search to find items, highlights and notes; read_item to read an item's text, summary, tags and Topics; read_highlights for what the user highlighted.
You can save URLs, tag items, highlight passages (quote them exactly from read_item's text), add notes and add items to Collections. You cannot archive, dismiss or delete anything.
Every change you make is shown to the user in their activity log, with your reason, and can be undone. Give a short reason when you change something.`;

const reason = z
  .string()
  .trim()
  .max(600)
  .optional()
  .describe("Why, in a sentence the user will read in their activity log.");

type Content = { content: { type: "text"; text: string }[]; isError?: boolean };
const reply = (value: unknown): Content => ({
  content: [
    { type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 1) },
  ],
});
const failure = (message: string): Content => ({
  content: [{ type: "text", text: message }],
  isError: true,
});

/** The user and client of the current request, from the verified token. */
function caller(clientId: string | undefined): {
  userId: string;
  clientId: string;
  clientName: string;
} {
  const props = getMcpAuthContext()?.props as Partial<McpProps> | undefined;
  if (!props?.userId) throw new Error("no authorised user");
  const id = clientId ?? "unknown";
  return { userId: props.userId, clientId: id, clientName: props.clientName || id };
}

/** Builds the server for one request. */
export function createLibraryServer(env: Env): McpServer {
  const server = new McpServer(
    { name: "library", title: "Library", version: pkg.version },
    // The tool list is fixed, so the server never announces a change to it.
    { instructions: INSTRUCTIONS, capabilities: { tools: { listChanged: false } } },
  );
  const writeScope = requireScopes(SCOPES.write);
  const actionsFor = (clientId: string | undefined) => {
    const who = caller(clientId);
    return new AssistantActions(env, who.userId, {
      via: "mcp",
      clientId: who.clientId,
      clientName: who.clientName,
    });
  };
  const userOf = (clientId: string | undefined) => caller(clientId).userId;

  server.registerTool(
    "search",
    {
      title: "Search the library",
      description:
        "Search the user's library by keyword and meaning: items, highlights, notes, transcripts and concept pages. Returns matches with their item IDs.",
      inputSchema: z.object({
        query: z.string().trim().min(1).max(500).describe("Words or a question"),
        type: ItemType.optional().describe("Only items of this type"),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ query, type, limit }, ctx) => {
      const userId = userOf(ctx.http?.authInfo?.clientId);
      const response = await search(
        env.DB,
        env.VECTORS,
        await modelsFor(env, userId),
        userId,
        query,
        type ? { type } : {},
        limit ?? 10,
      );
      return reply({
        results: response.results.map((r) => ({
          kind: r.kind,
          id: r.id,
          itemId: r.itemId,
          title: r.title,
          snippet: r.snippet,
        })),
      });
    },
  );

  server.registerTool(
    "read_item",
    {
      title: "Read an item",
      description:
        "Read one item: its title, address, type, summary, key points, tags, Topics and Collections, and its text. Long texts come in parts: pass the offset the previous part returned.",
      inputSchema: z.object({
        itemId: z.string().min(1),
        offset: z.number().int().min(0).optional().describe("Where in the text to start"),
        maxLength: z.number().int().min(500).max(50_000).optional(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ itemId, offset, maxLength }, ctx) => {
      const userId = userOf(ctx.http?.authInfo?.clientId);
      const library = new Library(env.DB, userId);
      const item = await library.getItem(itemId);
      if (!item) return failure("No such item.");
      const [enrichment, content, collectionIds, collections] = await Promise.all([
        itemEnrichment(env.DB, userId, itemId),
        library.getContent(itemId),
        new Collections(env.DB, userId).ofItem(itemId),
        new Collections(env.DB, userId).list(),
      ]);
      const text = content ? contentText(content.blocks) : null;
      const start = Math.min(offset ?? 0, text?.length ?? 0);
      const end = Math.min(start + (maxLength ?? 20_000), text?.length ?? 0);
      return reply({
        id: item.id,
        type: item.type,
        title: item.title,
        url: item.url,
        author: item.author,
        site: item.site,
        status: item.status,
        progress: item.progress,
        savedAt: new Date(item.createdAt).toISOString(),
        summary: enrichment.summary,
        keyPoints: enrichment.keyPoints,
        tags: enrichment.tags.map((t) => t.name),
        topics: enrichment.topics.map((t) => t.name),
        collections: collections
          .filter((c) => collectionIds.includes(c.id))
          .map((c) => ({ id: c.id, name: c.name })),
        text: text === null ? null : text.slice(start, end),
        textLength: text?.length ?? 0,
        nextOffset: text !== null && end < text.length ? end : null,
      });
    },
  );

  server.registerTool(
    "read_highlights",
    {
      title: "Read highlights",
      description:
        "The user's highlights and notes on one item, or, without an item, their most recent highlights across the library.",
      inputSchema: z.object({
        itemId: z.string().min(1).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ itemId, limit }, ctx) => {
      const userId = userOf(ctx.http?.authInfo?.clientId);
      const highlights = new Highlights(env.DB, userId);
      if (itemId) {
        if (!(await new Library(env.DB, userId).getItem(itemId))) return failure("No such item.");
        const [list, notes] = await Promise.all([
          highlights.list(itemId),
          highlights.notes(itemId),
        ]);
        return reply({
          itemId,
          highlights: list.map((h) => ({
            id: h.id,
            quote: h.quote,
            note:
              notes.find((n) => n.targetType === "highlight" && n.targetId === h.id)?.body ?? null,
            createdAt: new Date(h.createdAt).toISOString(),
          })),
          notes: notes
            .filter((n) => n.targetType === "item")
            .map((n) => ({
              id: n.id,
              body: n.body,
              createdAt: new Date(n.createdAt).toISOString(),
            })),
        });
      }
      const { results } = await env.DB.prepare(
        `SELECT h.id, h.item_id, h.quote, h.created_at, i.title, i.url, n.body AS note
         FROM highlights h JOIN items i ON i.id = h.item_id AND i.user_id = h.user_id AND i.deleted_at IS NULL
         LEFT JOIN notes n ON n.user_id = h.user_id AND n.target_type = 'highlight' AND n.target_id = h.id AND n.deleted_at IS NULL
         WHERE h.user_id = ? AND h.deleted_at IS NULL ORDER BY h.created_at DESC LIMIT ?`,
      )
        .bind(userId, limit ?? 50)
        .all<{
          id: string;
          item_id: string;
          quote: string;
          created_at: number;
          title: string | null;
          url: string;
          note: string | null;
        }>();
      return reply({
        highlights: results.map((h) => ({
          id: h.id,
          itemId: h.item_id,
          itemTitle: h.title ?? h.url,
          quote: h.quote,
          note: h.note,
          createdAt: new Date(h.created_at).toISOString(),
        })),
      });
    },
  );

  server.registerTool(
    "list_collections",
    {
      title: "List Collections",
      description: "The user's Collections, most recently used first.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (_args, ctx) => {
      const userId = userOf(ctx.http?.authInfo?.clientId);
      const collections = await new Collections(env.DB, userId).list();
      return reply({ collections: collections.map((c) => ({ id: c.id, name: c.name })) });
    },
  );

  const writeHints = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

  server.registerTool(
    "save",
    {
      title: "Save a URL",
      description:
        "Save a web page, video, post, PDF or repository to the library by its address. The library fetches and processes it in the background. Saving an address already in the library returns that item.",
      inputSchema: z.object({
        url: z.url({ protocol: /^https?$/ }).max(4000),
        reason,
      }),
      annotations: { ...writeHints, idempotentHint: true, openWorldHint: true },
      scopeChallenge: writeScope,
    },
    async ({ url, reason: why }, ctx) => {
      const saved = await actionsFor(ctx.http?.authInfo?.clientId).save(url, why);
      if ("error" in saved) return failure(`Not saved: ${saved.error}.`);
      return reply({
        itemId: saved.item.id,
        status: saved.item.status,
        alreadySaved: saved.existing,
      });
    },
  );

  server.registerTool(
    "tag",
    {
      title: "Tag an item",
      description: "Add tags to an item, by name. Tags that do not exist yet are created.",
      inputSchema: z.object({
        itemId: z.string().min(1),
        tags: z.array(z.string().trim().min(1).max(80)).min(1).max(10),
        reason,
      }),
      annotations: { ...writeHints, idempotentHint: true },
      scopeChallenge: writeScope,
    },
    async ({ itemId, tags, reason: why }, ctx) => {
      const result = await actionsFor(ctx.http?.authInfo?.clientId).tag(itemId, tags, why);
      return "ok" in result
        ? reply(`Done: ${result.summary}.`)
        : failure(`Not done: ${result.error}.`);
    },
  );

  server.registerTool(
    "highlight",
    {
      title: "Highlight a passage",
      description:
        "Highlight a passage of an item, with an optional note. Quote the passage exactly as read_item shows it; add a little text before or after it when the passage occurs more than once.",
      inputSchema: z.object({
        itemId: z.string().min(1),
        quote: z.string().min(1).max(10_000),
        prefix: z.string().max(1000).optional().describe("Text just before the passage"),
        suffix: z.string().max(1000).optional().describe("Text just after the passage"),
        note: z.string().trim().min(1).max(50_000).optional(),
        reason,
      }),
      annotations: writeHints,
      scopeChallenge: writeScope,
    },
    async ({ itemId, quote, prefix, suffix, note, reason: why }, ctx) => {
      const result = await actionsFor(ctx.http?.authInfo?.clientId).highlight(
        itemId,
        { quote, prefix, suffix, note },
        why,
      );
      if ("error" in result) return failure(`Not highlighted: ${result.error}.`);
      return reply({ highlightId: result.highlight.id, noteId: result.note?.id ?? null });
    },
  );

  server.registerTool(
    "annotate",
    {
      title: "Add a note",
      description:
        "Add a note to an item, or to one of its highlights (a highlight holds one note).",
      inputSchema: z.object({
        target: z.enum(["item", "highlight"]),
        id: z.string().min(1).describe("The item's or the highlight's ID"),
        note: z.string().trim().min(1).max(50_000),
        reason,
      }),
      annotations: writeHints,
      scopeChallenge: writeScope,
    },
    async ({ target, id, note, reason: why }, ctx) => {
      const result = await actionsFor(ctx.http?.authInfo?.clientId).annotate(
        { type: target, id },
        note,
        why,
      );
      if ("error" in result) return failure(`Not added: ${result.error}.`);
      return reply({ noteId: result.note.id });
    },
  );

  server.registerTool(
    "add_to_collection",
    {
      title: "Add to a Collection",
      description:
        "Add an item to a Collection, named by its ID or its name. A name that is not a Collection yet creates one.",
      inputSchema: z.object({
        itemId: z.string().min(1),
        collection: z.string().trim().min(1).max(200),
        reason,
      }),
      annotations: { ...writeHints, idempotentHint: true },
      scopeChallenge: writeScope,
    },
    async ({ itemId, collection, reason: why }, ctx) => {
      const result = await actionsFor(ctx.http?.authInfo?.clientId).addToCollection(
        itemId,
        collection,
        why,
      );
      if ("error" in result) return failure(`Not added: ${result.error}.`);
      return reply({ collectionId: result.collectionId, createdCollection: result.created });
    },
  );

  return server;
}

/**
 * The MCP endpoint for an environment, answering only on its own host. It is made per request,
 * because the server reads the request's bindings; it sends no notifications, which would need
 * one handler per isolate.
 */
export function mcpHandler(env: Env): ReturnType<typeof createMcpHandler> {
  const api = new URL(env.API_ORIGIN).hostname;
  return createMcpHandler(() => createLibraryServer(env), {
    route: MCP_PATH,
    allowedHostnames: [api],
    allowedOriginHostnames: [api, new URL(env.WEB_ORIGIN).hostname],
  });
}
