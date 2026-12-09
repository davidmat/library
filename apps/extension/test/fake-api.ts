/**
 * A stand-in for the Library API for the extension's browser tests. It keeps its data in memory
 * but uses the real extractor and the real text model and anchoring, as the API Worker does, so
 * what the extension sends is processed as in production. The API's own behaviour (sessions,
 * scoping, D1) is tested in apps/api.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extract } from "@library/extractor";
import { anchor, anchorIgnoringWhitespace, contentText, describe } from "@library/reader/text";
import {
  type Block,
  type Collection,
  CreateCapture,
  type Highlight,
  itemTypeForUrl,
  type Note,
} from "@library/schema";

export interface StoredItem {
  id: string;
  type: string;
  url: string;
  html: string | undefined;
  title: string | null;
  blocks: Block[];
  extractor: { name: string; version: string };
}

export interface RecordedRequest {
  method: string;
  path: string;
  origin: string | undefined;
  body: unknown;
}

export class FakeApi {
  readonly requests: RecordedRequest[] = [];
  readonly items = new Map<string, StoredItem>();
  readonly highlights: Highlight[] = [];
  readonly notes: Note[] = [];
  readonly collections: Collection[] = [];
  /** What `GET /collections?for=` suggests. */
  suggested: string[] = [];
  readonly memberships = new Map<string, string[]>();
  /** Captures the extension sent (decision 217). */
  readonly captures: { itemId: string; body: CreateCapture }[] = [];
  /** How many capture requests answer 409 first, as for a page still being processed. */
  capturesBusy = 0;
  /** Static files served under /static/ (the reader harness). */
  readonly files = new Map<string, { type: string; body: string }>();
  private readonly server: Server;
  private nextId = 1;
  url = "";

  constructor() {
    this.server = createServer((req, res) => {
      this.handle(req, res).catch((error: Error) => send(res, 500, { error: error.message }));
    });
  }

  async start(): Promise<string> {
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this.url;
  }

  stop(): Promise<void> {
    return new Promise((resolve) => this.server.close(() => resolve()));
  }

  id(prefix: string): string {
    return `${prefix}-${this.nextId++}`;
  }

  addCollection(name: string): Collection {
    const collection = {
      id: this.id("collection"),
      name,
      notForPublication: false,
      createdAt: 0,
      updatedAt: 0,
    };
    this.collections.push(collection);
    return collection;
  }

  /** Requests the extension made (the harness's own requests have no extension origin). */
  extensionRequests(method: string, path: RegExp): RecordedRequest[] {
    return this.requests.filter(
      (r) =>
        r.method === method && path.test(r.path) && r.origin?.startsWith("chrome-extension://"),
    );
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", this.url);
    const path = url.pathname;
    const method = req.method ?? "GET";
    const raw = await new Promise<string>((resolve) => {
      let data = "";
      req.on("data", (chunk) => {
        data += chunk;
      });
      req.on("end", () => resolve(data));
    });
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined;
    this.requests.push({ method, path: path + url.search, origin: req.headers.origin, body });

    const file = this.files.get(path);
    if (file) {
      res.writeHead(200, { "Content-Type": file.type });
      res.end(file.body);
      return;
    }

    const collectionsOf = path.match(/^\/items\/([^/]+)\/collections$/);
    const contentOf = path.match(/^\/items\/([^/]+)\/content$/);
    const highlightsOf = path.match(/^\/items\/([^/]+)\/highlights$/);
    const itemPath = path.match(/^\/items\/([^/]+)$/);
    const capturesOf = path.match(/^\/items\/([^/]+)\/captures$/);
    if (method === "POST" && capturesOf) {
      const item = this.items.get(capturesOf[1] as string);
      if (!item) return send(res, 404, { error: "not found" });
      if (this.capturesBusy > 0) {
        this.capturesBusy--;
        return send(res, 409, { error: "the item is still being processed" });
      }
      const parsed = CreateCapture.safeParse(body);
      if (!parsed.success) return send(res, 400, { error: "invalid request" });
      this.captures.push({ itemId: item.id, body: parsed.data });
      const capture = parsed.data;
      const highlight: Highlight = {
        id: this.id("highlight"),
        itemId: item.id,
        kind: capture.kind,
        quote: capture.kind === "image" ? capture.alt : "",
        prefix: "",
        suffix: "",
        position: null,
        time: null,
        rects: null,
        capture: {
          source: capture.kind === "image" ? capture.source : null,
          mediaType: capture.image?.mediaType ?? null,
          at: null,
          description: null,
          descriptionStatus: "pending",
        },
        createdAt: 0,
        updatedAt: 0,
      };
      this.highlights.push(highlight);
      return send(res, 201, { highlight, note: null });
    }
    if (method === "POST" && path === "/items") {
      const { url: pageUrl, html } = body as { url: string; html?: string };
      const id = this.id("item");
      const result = html ? await extract({ html, url: pageUrl }) : null;
      const item: StoredItem = {
        id,
        type: result?.type ?? itemTypeForUrl(pageUrl),
        url: pageUrl,
        html,
        title: result?.title ?? null,
        blocks: result?.blocks ?? [],
        extractor: result?.extractor ?? { name: "none", version: "0" },
      };
      this.items.set(id, item);
      return send(res, 202, { id, type: itemTypeForUrl(pageUrl), status: "queued" });
    }
    if (method === "GET" && path === "/changes") {
      const cursor = Number(url.searchParams.get("cursor") ?? "0");
      const all = [...this.items.values()].map((item, i) => ({
        cursor: i + 1,
        entity: "item",
        id: item.id,
        op: "upsert",
        fields: { url: item.url, type: item.type },
        at: 0,
      }));
      const changes = all.filter((change) => change.cursor > cursor);
      return send(res, 200, { changes, cursor: changes.at(-1)?.cursor ?? cursor, more: false });
    }
    if (method === "GET" && path === "/collections") {
      return send(res, 200, {
        collections: this.collections,
        suggested: url.searchParams.has("for") ? this.suggested : [],
      });
    }
    if (method === "POST" && path === "/collections") {
      const name = String((body as { name: string }).name);
      const existing = this.collections.find((c) => c.name.toLowerCase() === name.toLowerCase());
      return send(res, existing ? 200 : 201, existing ?? this.addCollection(name));
    }
    if (collectionsOf) {
      const itemId = collectionsOf[1] as string;
      if (method === "PUT")
        this.memberships.set(itemId, (body as { collectionIds: string[] }).collectionIds);
      return send(res, 200, { collectionIds: this.memberships.get(itemId) ?? [] });
    }
    if (method === "POST" && path === "/notes") {
      const {
        targetType,
        targetId,
        body: text,
      } = body as { targetType: "item"; targetId: string; body: string };
      const note: Note = {
        id: this.id("note"),
        itemId: targetId,
        targetType,
        targetId,
        body: text,
        createdAt: 0,
        updatedAt: 0,
      };
      this.notes.push(note);
      return send(res, 201, note);
    }
    if (contentOf) {
      const item = this.items.get(contentOf[1] as string);
      if (!item) return send(res, 404, { error: "not found" });
      return send(res, 200, {
        itemId: item.id,
        blocks: item.blocks,
        extractor: item.extractor,
        quality: 1,
      });
    }
    if (highlightsOf) {
      const item = this.items.get(highlightsOf[1] as string);
      if (!item) return send(res, 404, { error: "not found" });
      if (method === "GET")
        return send(res, 200, {
          highlights: this.highlights.filter((h) => h.itemId === item.id),
          notes: this.notes.filter((n) => n.itemId === item.id),
        });
      // As in apps/api/src/index.ts.
      const {
        quote,
        prefix = "",
        suffix = "",
        position,
      } = body as {
        quote: string;
        prefix?: string;
        suffix?: string;
        position?: { start: number; end: number };
      };
      const text = contentText(item.blocks);
      const selector = { quote, prefix, suffix, position: position ?? null };
      const found =
        position && text.slice(position.start, position.end) === quote
          ? position
          : (anchor(text, selector) ?? anchorIgnoringWhitespace(text, selector));
      if (!found) return send(res, 422, { error: "quote not found in the item's content" });
      const highlight: Highlight = {
        id: this.id("highlight"),
        itemId: item.id,
        kind: "text",
        ...describe(text, found),
        position: found,
        time: null,
        rects: null,
        capture: null,
        createdAt: 0,
        updatedAt: 0,
      };
      this.highlights.push(highlight);
      return send(res, 201, { highlight, note: null });
    }
    if (itemPath) {
      const item = this.items.get(itemPath[1] as string);
      return item ? send(res, 200, item) : send(res, 404, { error: "not found" });
    }
    send(res, 404, { error: `no route for ${method} ${path}` });
  }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}
