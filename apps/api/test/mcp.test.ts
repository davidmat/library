/**
 * Milestone 10: the MCP server. A real MCP client (the official SDK) authorises with OAuth against
 * the identity service through the consent page, then calls the tools; every request goes to the
 * Worker in-process.
 */
import { env } from "cloudflare:test";
import { ActivityList, type Block } from "@library/schema";
import {
  Client,
  type OAuthClientProvider,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { describe, expect, it } from "vitest";
import { handle } from "../src/index";
import { Library } from "../src/library";
import { READ_TOOLS, WRITE_TOOLS } from "../src/mcp";
import { call, createUser, testEnv } from "./helpers";

const ORIGIN = env.API_ORIGIN;
const MCP_URL = new URL("/mcp", ORIGIN);
const ctx = {
  waitUntil() {},
  passThroughOnException() {},
  props: {},
} as unknown as ExecutionContext;

/** Fetch into the Worker, as an MCP client or a browser would (over HTTP, with a Host header). */
const worker = (input: string | URL | Request, init?: RequestInit) => {
  const request = new Request(input, init);
  const headers = new Headers(request.headers);
  headers.set("Host", new URL(request.url).host);
  return handle(new Request(request, { headers }), testEnv, ctx);
};

/** An MCP client's OAuth state, kept in memory, as a desktop app would keep it. */
class TestClient implements OAuthClientProvider {
  readonly redirectUrl = "http://127.0.0.1:33418/callback";
  info: Awaited<ReturnType<OAuthClientProvider["clientInformation"]>>;
  saved: Awaited<ReturnType<OAuthClientProvider["tokens"]>>;
  verifier = "";
  discovery: unknown;
  authorizationUrl: URL | null = null;
  constructor(readonly name = "Test assistant") {}
  get clientMetadata() {
    return {
      client_name: this.name,
      redirect_uris: [this.redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      application_type: "native",
    };
  }
  clientInformation() {
    return this.info;
  }
  saveClientInformation(info: NonNullable<TestClient["info"]>) {
    this.info = info;
  }
  tokens() {
    return this.saved;
  }
  saveTokens(tokens: NonNullable<TestClient["saved"]>) {
    this.saved = tokens;
  }
  redirectToAuthorization(url: URL) {
    this.authorizationUrl = url;
  }
  saveCodeVerifier(verifier: string) {
    this.verifier = verifier;
  }
  codeVerifier() {
    return this.verifier;
  }
  saveDiscoveryState(state: unknown) {
    this.discovery = state;
  }
  discoveryState() {
    return this.discovery as ReturnType<NonNullable<OAuthClientProvider["discoveryState"]>>;
  }
}

const transportFor = (provider: TestClient) =>
  new StreamableHTTPClientTransport(MCP_URL, { authProvider: provider, fetch: worker });

/** Opens the consent page as the signed-in owner and answers it. Returns the client's callback. */
async function consent(
  provider: TestClient,
  cookie: string,
  answer: { decision: "approve" | "deny"; write?: boolean } = { decision: "approve" },
): Promise<{ page: string; callback: URL }> {
  if (!provider.authorizationUrl) throw new Error("the client did not ask to authorise");
  const shown = await worker(provider.authorizationUrl, { headers: { Cookie: cookie } });
  expect(shown.status).toBe(200);
  const page = await shown.text();
  const handle = /name="handle" value="([^"]+)"/.exec(page)?.[1];
  if (!handle) throw new Error("no consent form");
  // The consent cookie binds the form to this browser.
  const consentCookie = shown.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const form = new URLSearchParams({ handle, decision: answer.decision, scope: "library:read" });
  if (answer.write !== false) form.append("scope", "library:write");
  const sent = await worker(new URL("/authorize", ORIGIN), {
    method: "POST",
    headers: {
      Cookie: `${cookie}; ${consentCookie}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Origin: ORIGIN,
    },
    body: form,
    redirect: "manual",
  });
  expect(sent.status).toBe(302);
  return { page, callback: new URL(sent.headers.get("Location") ?? "") };
}

/** Connects a client for a user through the whole OAuth flow, as Claude or ChatGPT would. */
async function connect(cookie: string, options: { name?: string; write?: boolean } = {}) {
  const provider = new TestClient(options.name);
  const client = new Client({ name: "test", version: "1.0.0" });
  await expect(client.connect(transportFor(provider))).rejects.toThrow();
  const { page, callback } = await consent(provider, cookie, {
    decision: "approve",
    write: options.write ?? true,
  });
  const transport = transportFor(provider);
  await transport.finishAuth(callback.searchParams);
  await client.connect(transport);
  return { client, provider, page };
}

const para = (text: string): Block => ({ type: "paragraph", content: [{ text }] });

async function readyItem(userId: string, url = "https://example.com/ponds") {
  const library = new Library(env.DB, userId);
  const item = await library.createItem(url);
  await library.recordContent(item.id, {
    blocks: [
      { type: "heading", level: 1, content: [{ text: "Ponds in winter" }] },
      para("Ice forms first at the edges, where the water is shallow and still."),
      para("Fish slow down and gather in the deepest part of the pond."),
    ],
    extractor: { name: "test", version: "1" },
    quality: 1,
    trace: [],
    title: "Ponds in winter",
    author: null,
    language: "en",
  });
  return item;
}

type ToolText = { content: { type: string; text?: string }[]; isError?: boolean };
const textOf = (result: unknown) => (result as ToolText).content[0]?.text ?? "";
const jsonOf = <T>(result: unknown): T => JSON.parse(textOf(result)) as T;

describe("OAuth against the identity service", () => {
  it("publishes discovery for the MCP server and its authorisation server", async () => {
    const resource = await worker(new URL("/.well-known/oauth-protected-resource/mcp", ORIGIN));
    expect(await resource.json()).toMatchObject({
      resource: MCP_URL.href,
      authorization_servers: [ORIGIN],
      scopes_supported: ["library:read", "library:write"],
    });
    const server = await worker(new URL("/.well-known/oauth-authorization-server", ORIGIN));
    expect(await server.json()).toMatchObject({
      issuer: ORIGIN,
      authorization_endpoint: `${ORIGIN}/authorize`,
      code_challenge_methods_supported: ["S256"],
      authorization_response_iss_parameter_supported: true,
    });
  });

  it("refuses MCP requests without a token, pointing at the metadata", async () => {
    const response = await worker(MCP_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toContain(
      `resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
    );
    const forged = await worker(MCP_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer not-a-token" },
      body: "{}",
    });
    expect(forged.status).toBe(401);
  });

  it("sends a signed-out owner to sign in on the web app and back", async () => {
    const provider = new TestClient();
    await expect(
      new Client({ name: "t", version: "1" }).connect(transportFor(provider)),
    ).rejects.toThrow();
    const response = await worker(provider.authorizationUrl as URL, { redirect: "manual" });
    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("Location") ?? "");
    expect(location.origin).toBe(new URL(env.WEB_ORIGIN).origin);
    expect(location.searchParams.get("continue")).toBe(provider.authorizationUrl?.href);
  });

  it("authorises a client for exactly one user after consent", async () => {
    const owner = await createUser("Owner");
    const other = await createUser("Someone else");
    const mine = await readyItem(owner.id, "https://example.com/mine");
    const theirs = await readyItem(other.id, "https://example.com/theirs");

    const { client, page } = await connect(owner.cookie, { name: "Claude <script>" });
    // The page names the client (escaped), where access goes, and the user.
    expect(page).toContain("Claude &#60;script&#62;");
    expect(page).not.toContain("<script>");
    expect(page).toContain("127.0.0.1");
    expect(page).toContain("Owner");

    const read = await client.callTool({ name: "read_item", arguments: { itemId: mine.id } });
    expect(jsonOf<{ title: string }>(read).title).toBe("Ponds in winter");
    const foreign = await client.callTool({ name: "read_item", arguments: { itemId: theirs.id } });
    expect((foreign as ToolText).isError).toBe(true);
    const highlights = await client.callTool({
      name: "read_highlights",
      arguments: { itemId: theirs.id },
    });
    expect((highlights as ToolText).isError).toBe(true);
    const found = await client.callTool({ name: "search", arguments: { query: "pond" } });
    const ids = jsonOf<{ results: { itemId: string }[] }>(found).results.map((r) => r.itemId);
    expect(ids).toContain(mine.id);
    expect(ids).not.toContain(theirs.id);
  });

  it("gives the client nothing when the owner denies", async () => {
    const owner = await createUser();
    const provider = new TestClient();
    await expect(
      new Client({ name: "t", version: "1" }).connect(transportFor(provider)),
    ).rejects.toThrow();
    const { callback } = await consent(provider, owner.cookie, { decision: "deny" });
    expect(callback.searchParams.get("error")).toBe("access_denied");
    expect(callback.searchParams.get("code")).toBeNull();
  });

  it("asks for the write scope again when the owner granted reading only", async () => {
    const owner = await createUser();
    const item = await readyItem(owner.id);
    const { client, provider } = await connect(owner.cookie, { write: false });
    expect(
      (await client.callTool({ name: "read_item", arguments: { itemId: item.id } })).isError,
    ).toBeFalsy();
    provider.authorizationUrl = null;
    await expect(
      client.callTool({ name: "tag", arguments: { itemId: item.id, tags: ["winter"] } }),
    ).rejects.toThrow();
    // Step-up: the client is sent back to the consent page for library:write.
    const stepUp = provider.authorizationUrl as URL | null;
    expect(stepUp?.searchParams.get("scope")).toContain("library:write");
    const tags = await env.DB.prepare("SELECT COUNT(*) AS n FROM tags WHERE user_id = ?")
      .bind(owner.id)
      .first<{ n: number }>();
    expect(tags?.n).toBe(0);
  });
});

describe("the tools", () => {
  it("are search, read item, read highlights, save, tag, highlight, annotate and add to Collection, and none archives, dismisses or deletes", async () => {
    const owner = await createUser();
    const { client } = await connect(owner.cookie);
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([...READ_TOOLS, ...WRITE_TOOLS].sort());
    for (const required of [
      "search",
      "read_item",
      "read_highlights",
      "save",
      "tag",
      "highlight",
      "annotate",
      "add_to_collection",
    ])
      expect(names).toContain(required);
    const forbidden = /archive|dismiss|delete|remove|trash|purge|destroy|erase|clear|undo|untag/i;
    for (const tool of tools) {
      expect(tool.name).not.toMatch(forbidden);
      expect(tool.annotations?.destructiveHint ?? false).toBe(false);
      // No tool takes an argument that could switch it to removing.
      expect(JSON.stringify(tool.inputSchema)).not.toMatch(/"(remove|delete|archive|dismiss)/i);
    }
    for (const name of READ_TOOLS)
      expect(tools.find((t) => t.name === name)?.annotations?.readOnlyHint).toBe(true);
  });

  it("save, tag, highlight, annotate and add to Collection, each logged with its origin and undoable", async () => {
    const owner = await createUser();
    const item = await readyItem(owner.id);
    const { client } = await connect(owner.cookie, { name: "Claude" });

    const saved = jsonOf<{ itemId: string; alreadySaved: boolean }>(
      await client.callTool({
        name: "save",
        arguments: { url: "https://example.com/new-essay", reason: "The user asked to keep it" },
      }),
    );
    expect(saved.alreadySaved).toBe(false);
    const again = jsonOf<{ itemId: string; alreadySaved: boolean }>(
      await client.callTool({ name: "save", arguments: { url: "https://example.com/new-essay" } }),
    );
    expect(again).toMatchObject({ itemId: saved.itemId, alreadySaved: true });

    const tagged = await client.callTool({
      name: "tag",
      arguments: { itemId: item.id, tags: ["winter", "nature"] },
    });
    expect(textOf(tagged)).toContain("winter");

    const highlighted = jsonOf<{ highlightId: string }>(
      await client.callTool({
        name: "highlight",
        arguments: {
          itemId: item.id,
          quote: "Fish slow down and gather in the deepest part of the pond.",
          note: "Like people in winter",
        },
      }),
    );
    const missing = await client.callTool({
      name: "highlight",
      arguments: { itemId: item.id, quote: "This sentence is not there." },
    });
    expect((missing as ToolText).isError).toBe(true);

    const annotated = jsonOf<{ noteId: string }>(
      await client.callTool({
        name: "annotate",
        arguments: { target: "item", id: item.id, note: "Read again in December" },
      }),
    );
    const collected = jsonOf<{ collectionId: string; createdCollection: boolean }>(
      await client.callTool({
        name: "add_to_collection",
        arguments: { itemId: item.id, collection: "Seasons" },
      }),
    );
    expect(collected.createdCollection).toBe(true);

    const highlights = jsonOf<{ highlights: { id: string; note: string | null }[] }>(
      await client.callTool({ name: "read_highlights", arguments: { itemId: item.id } }),
    );
    expect(highlights.highlights).toEqual([
      expect.objectContaining({ id: highlighted.highlightId, note: "Like people in winter" }),
    ]);
    const read = jsonOf<{ tags: string[]; collections: { name: string }[] }>(
      await client.callTool({ name: "read_item", arguments: { itemId: item.id } }),
    );
    expect(read.tags.sort()).toEqual(["nature", "winter"]);
    expect(read.collections.map((c) => c.name)).toEqual(["Seasons"]);

    // The activity log has every change, with its origin; the second save changed nothing.
    const log = ActivityList.parse(
      await (await call("/activity", { cookie: owner.cookie })).json(),
    );
    expect(log.activities.map((a) => a.action).sort()).toEqual(
      ["add_to_collection", "annotate", "highlight", "save", "set_tags"].sort(),
    );
    for (const activity of log.activities) {
      expect(activity.role).toBe("assistant");
      expect(activity.origin).toMatchObject({ via: "mcp", clientName: "Claude" });
      expect(activity.origin?.clientId).toBeTruthy();
    }
    expect(log.activities.find((a) => a.action === "save")?.reason).toBe(
      "The user asked to keep it",
    );
    expect(log.activities.find((a) => a.action === "annotate")?.reason).toBe("Asked in Claude");

    // Each can be undone by the owner.
    for (const activity of log.activities) {
      const undone = await call(`/activity/${activity.id}/undo`, {
        method: "POST",
        cookie: owner.cookie,
      });
      expect(undone.status).toBe(200);
    }
    const left = await env.DB.prepare(
      `SELECT
        (SELECT COUNT(*) FROM items WHERE user_id = ?1 AND id = ?2 AND deleted_at IS NULL) AS saved,
        (SELECT COUNT(*) FROM highlights WHERE user_id = ?1 AND deleted_at IS NULL) AS highlights,
        (SELECT COUNT(*) FROM notes WHERE user_id = ?1 AND deleted_at IS NULL) AS notes,
        (SELECT COUNT(*) FROM item_tags WHERE user_id = ?1 AND deleted_at IS NULL) AS tags,
        (SELECT COUNT(*) FROM collection_items WHERE user_id = ?1 AND deleted_at IS NULL) AS memberships`,
    )
      .bind(owner.id, saved.itemId)
      .first();
    expect(left).toEqual({ saved: 0, highlights: 0, notes: 0, tags: 0, memberships: 0 });
    expect(annotated.noteId).toBeTruthy();
  });

  it("keeps a removed user's tokens from working", async () => {
    const owner = await createUser();
    const { client } = await connect(owner.cookie);
    await env.DB.prepare("UPDATE users SET deleted_at = ? WHERE id = ?")
      .bind(Date.now(), owner.id)
      .run();
    await expect(client.listTools()).rejects.toThrow();
  });
});
