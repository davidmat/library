/**
 * The remote MCP server (docs/architecture.md, "MCP"; decisions 172 and 179). Assistants such as
 * Claude and ChatGPT search, read, save, tag, highlight, annotate and add to Collections in the
 * library of the person who authorised them. There is no tool that archives, dismisses or deletes
 * (decision 44); a test enumerates the tools to prove it.
 *
 * This Worker speaks MCP; the library is the API Worker's, reached through the `LIBRARY` Service
 * Binding (`AssistantApi` in `@library/schema`), which scopes every call to the user and logs every
 * change. The server is stateless (MCP 2026-07-28): `createMcpHandler` builds a fresh `McpServer`
 * for every request, and the user comes from the OAuth token the resource server verified
 * (`oauth.ts`).
 */

import { type AssistantApi, type AssistantCaller, ItemType } from "@library/schema";
import { McpServer, requireScopes } from "@modelcontextprotocol/server";
import { createMcpHandler, getMcpAuthContext } from "agents/mcp/server";
import { z } from "zod";
import pkg from "../package.json";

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

/** The library, through the Service Binding to the API Worker's `AssistantService`. */
export function libraryOf(env: Env): AssistantApi {
  return env.LIBRARY as unknown as AssistantApi;
}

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
const refused = (value: object): value is { error: string } => "error" in value;

/** The user and client of the current request, from the verified token. */
function caller(clientId: string | undefined): AssistantCaller {
  const props = getMcpAuthContext()?.props as Partial<McpProps> | undefined;
  if (!props?.userId) throw new Error("no authorised user");
  const id = clientId ?? "unknown";
  return { userId: props.userId, clientId: id, clientName: props.clientName || id };
}

type ToolContext = { http?: { authInfo?: { clientId?: string } } };
const who = (ctx: ToolContext) => caller(ctx.http?.authInfo?.clientId);

/** Builds the server for one request. */
export function createLibraryServer(library: AssistantApi): McpServer {
  const server = new McpServer(
    { name: "library", title: "Library", version: pkg.version },
    // The tool list is fixed, so the server never announces a change to it.
    { instructions: INSTRUCTIONS, capabilities: { tools: { listChanged: false } } },
  );
  const writeScope = requireScopes(SCOPES.write);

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
    async ({ query, type, limit }, ctx) =>
      reply(await library.search(who(ctx).userId, { query, type, limit })),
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
      const item = await library.readItem(who(ctx).userId, { itemId, offset, maxLength });
      return refused(item) ? failure(item.error) : reply(item);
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
      const highlights = await library.readHighlights(who(ctx).userId, { itemId, limit });
      return refused(highlights) ? failure(highlights.error) : reply(highlights);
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
    async (_args, ctx) => reply(await library.listCollections(who(ctx).userId)),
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
      const saved = await library.save(who(ctx), { url, reason: why });
      return refused(saved) ? failure(`Not saved: ${saved.error}.`) : reply(saved);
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
      const result = await library.tag(who(ctx), { itemId, tags, reason: why });
      return refused(result)
        ? failure(`Not done: ${result.error}.`)
        : reply(`Done: ${result.summary}.`);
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
      const result = await library.highlight(who(ctx), {
        itemId,
        quote,
        prefix,
        suffix,
        note,
        reason: why,
      });
      return refused(result) ? failure(`Not highlighted: ${result.error}.`) : reply(result);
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
      const result = await library.annotate(who(ctx), { target, id, note, reason: why });
      return refused(result) ? failure(`Not added: ${result.error}.`) : reply(result);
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
      const result = await library.addToCollection(who(ctx), {
        itemId,
        collection,
        reason: why,
      });
      return refused(result) ? failure(`Not added: ${result.error}.`) : reply(result);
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
  const host = new URL(env.MCP_ORIGIN).hostname;
  return createMcpHandler(() => createLibraryServer(libraryOf(env)), {
    route: MCP_PATH,
    allowedHostnames: [host],
    allowedOriginHostnames: [host, new URL(env.WEB_ORIGIN).hostname],
  });
}
