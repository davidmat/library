import { env } from "cloudflare:test";
import { contentText, describe as describeSpan } from "@library/reader/text";
import {
  type Block,
  type Change,
  ChangePage,
  type Highlight,
  Item,
  ItemHighlights,
  Note,
} from "@library/schema";
import { describe, expect, it } from "vitest";
import { Library } from "../src/library";
import { call, createUser } from "./helpers";

const para = (text: string): Block => ({ type: "paragraph", content: [{ text }] });
const CODE = 'fn main() {\n    let x = 1;\n\tif x > 0 {\n        println!("{x}");\n    }\n}';

const BLOCKS: Block[] = [
  { type: "heading", level: 1, content: [{ text: "Reading well" }] },
  para("Highlights are anchored to the canonical text of the snapshot."),
  { type: "code", language: "rust", text: CODE },
  para("The snapshot is the canonical text for highlights, and each stores its context."),
  para("A closing paragraph."),
];

async function readyItem(userId: string, blocks: Block[] = BLOCKS) {
  const library = new Library(env.DB, userId);
  const item = await library.createItem("https://example.com/reading");
  await library.recordContent(item.id, {
    blocks,
    extractor: { name: "test", version: "1" },
    quality: 1,
    trace: [],
    title: "Reading well",
    author: null,
    language: "en",
  });
  return { library, item };
}

function selectorFor(blocks: Block[], quote: string) {
  const text = contentText(blocks);
  const start = text.indexOf(quote);
  return describeSpan(text, { start, end: start + quote.length });
}

const json = (body: unknown) => ({ body: JSON.stringify(body) });

async function highlight(cookie: string, itemId: string, body: unknown) {
  const response = await call(`/items/${itemId}/highlights`, {
    method: "POST",
    cookie,
    ...json(body),
  });
  return { response, body: (await response.json()) as { highlight: Highlight; note: Note | null } };
}

async function listed(cookie: string, itemId: string) {
  return ItemHighlights.parse(await (await call(`/items/${itemId}/highlights`, { cookie })).json());
}

describe("reading progress", () => {
  it("is saved and restored", async () => {
    const { id, cookie } = await createUser();
    const { item } = await readyItem(id);
    expect(item).toMatchObject({ progress: "unread", readingOffset: null, readingFraction: 0 });

    const saved = await call(`/items/${item.id}/progress`, {
      method: "PUT",
      cookie,
      ...json({ offset: 120, fraction: 0.4 }),
    });
    expect(saved.status).toBe(200);
    const restored = Item.parse(await (await call(`/items/${item.id}`, { cookie })).json());
    expect(restored).toMatchObject({
      progress: "in_progress",
      readingOffset: 120,
      readingFraction: 0.4,
    });

    // Reaching the end marks it finished; scrolling back up later does not undo that. It stays on
    // its shelf: only the owner moves an item to Done (decision 206).
    await call(`/items/${item.id}/progress`, {
      method: "PUT",
      cookie,
      ...json({ offset: 300, fraction: 1 }),
    });
    await call(`/items/${item.id}/progress`, {
      method: "PUT",
      cookie,
      ...json({ offset: 10, fraction: 0.1 }),
    });
    expect(Item.parse(await (await call(`/items/${item.id}`, { cookie })).json())).toMatchObject({
      progress: "finished",
      readingOffset: 10,
      shelf: "reading",
    });
    // The owner can set it explicitly.
    await call(`/items/${item.id}/progress`, {
      method: "PUT",
      cookie,
      ...json({ offset: 0, fraction: 0, progress: "unread" }),
    });
    expect(Item.parse(await (await call(`/items/${item.id}`, { cookie })).json()).progress).toBe(
      "unread",
    );

    // Each change of progress is a behaviour event, as is opening the item.
    expect((await call(`/items/${item.id}/opened`, { method: "POST", cookie })).status).toBe(200);
    const { results } = await env.DB.prepare(
      "SELECT kind, data FROM events WHERE target_id = ? AND kind IN ('progress', 'opened') ORDER BY created_at, rowid",
    )
      .bind(item.id)
      .all<{ kind: string; data: string | null }>();
    expect(results.map((r) => [r.kind, r.data && JSON.parse(r.data)])).toEqual([
      ["progress", { from: "unread", to: "in_progress" }],
      ["progress", { from: "in_progress", to: "finished" }],
      ["progress", { from: "finished", to: "unread" }],
      ["opened", null],
    ]);
  });

  it("rejects invalid positions and other users' items", async () => {
    const owner = await createUser();
    const other = await createUser();
    const { item } = await readyItem(owner.id);
    const bad = await call(`/items/${item.id}/progress`, {
      method: "PUT",
      cookie: owner.cookie,
      ...json({ offset: -1, fraction: 2 }),
    });
    expect(bad.status).toBe(400);
    const foreign = await call(`/items/${item.id}/progress`, {
      method: "PUT",
      cookie: other.cookie,
      ...json({ offset: 1, fraction: 0.5 }),
    });
    expect(foreign.status).toBe(404);
  });
});

describe("highlights and notes", () => {
  it("creates a highlight from a selection, and a note can be added, edited and removed", async () => {
    const { id, cookie } = await createUser();
    const { item } = await readyItem(id);
    const selector = selectorFor(BLOCKS, "anchored to the canonical text");
    const created = await highlight(cookie, item.id, selector);
    expect(created.response.status).toBe(201);
    expect(created.body.highlight).toMatchObject({
      quote: "anchored to the canonical text",
      prefix: selector.prefix,
      suffix: selector.suffix,
      position: selector.position,
    });
    expect(created.body.note).toBeNull();
    const highlightId = created.body.highlight.id;

    const added = await call("/notes", {
      method: "POST",
      cookie,
      ...json({ targetType: "highlight", targetId: highlightId, body: "Same as decision 20." }),
    });
    expect(added.status).toBe(201);
    const note = Note.parse(await added.json());
    expect(note).toMatchObject({ itemId: item.id, targetType: "highlight", targetId: highlightId });

    const again = await call("/notes", {
      method: "POST",
      cookie,
      ...json({ targetType: "highlight", targetId: highlightId, body: "A second note" }),
    });
    expect(again.status).toBe(409); // one note per highlight

    const edited = await call(`/notes/${note.id}`, {
      method: "PATCH",
      cookie,
      ...json({ body: "Decision 20, in practice." }),
    });
    expect(Note.parse(await edited.json()).body).toBe("Decision 20, in practice.");
    expect((await listed(cookie, item.id)).notes.map((n) => n.body)).toEqual([
      "Decision 20, in practice.",
    ]);

    expect((await call(`/notes/${note.id}`, { method: "DELETE", cookie })).status).toBe(204);
    const after = await listed(cookie, item.id);
    expect(after.notes).toEqual([]);
    expect(after.highlights.map((h) => h.id)).toEqual([highlightId]);

    // A highlight can be made with its note in one request.
    const withNote = await highlight(cookie, item.id, {
      ...selectorFor(BLOCKS, "A closing paragraph."),
      note: "Short and sweet",
    });
    expect(withNote.body.note).toMatchObject({ targetType: "highlight", body: "Short and sweet" });
  });

  it("keeps exact text, line breaks and indentation for highlights in code blocks", async () => {
    const { id, cookie } = await createUser();
    const { item } = await readyItem(id);
    const quote = "let x = 1;\n\tif x > 0 {\n        println!";
    const { response, body } = await highlight(cookie, item.id, selectorFor(BLOCKS, quote));
    expect(response.status).toBe(201);
    expect(body.highlight.quote).toBe(quote);
    const [stored] = (await listed(cookie, item.id)).highlights;
    expect(stored?.quote).toBe(quote);
    const text = contentText(BLOCKS);
    expect(text.slice(stored?.position?.start, stored?.position?.end)).toBe(quote);
  });

  it("finds a quote sent without a position, and refuses one that is not in the content", async () => {
    const { id, cookie } = await createUser();
    const { item } = await readyItem(id);
    const found = await highlight(cookie, item.id, { quote: "each stores its context" });
    expect(found.response.status).toBe(201);
    expect(found.body.highlight.prefix.endsWith("text for highlights, and ")).toBe(true);

    const wrongPosition = await highlight(cookie, item.id, {
      quote: "A closing paragraph.",
      position: { start: 0, end: 20 },
    });
    expect(wrongPosition.response.status).toBe(201);
    const text = contentText(BLOCKS);
    expect(wrongPosition.body.highlight.position?.start).toBe(text.indexOf("A closing paragraph."));

    const missing = await highlight(cookie, item.id, { quote: "words that were never there" });
    expect(missing.response.status).toBe(422);
  });

  it("removes a highlight together with its note", async () => {
    const { id, cookie } = await createUser();
    const { item } = await readyItem(id);
    const { body } = await highlight(cookie, item.id, {
      ...selectorFor(BLOCKS, "Reading well"),
      note: "Title",
    });
    expect(
      (await call(`/highlights/${body.highlight.id}`, { method: "DELETE", cookie })).status,
    ).toBe(204);
    expect(await listed(cookie, item.id)).toEqual({ highlights: [], notes: [] });
    expect(
      (await call(`/highlights/${body.highlight.id}`, { method: "DELETE", cookie })).status,
    ).toBe(404);
  });

  it("lists all of an item's highlights and notes together, in reading order", async () => {
    const { id, cookie } = await createUser();
    const { item } = await readyItem(id);
    await highlight(cookie, item.id, {
      ...selectorFor(BLOCKS, "A closing paragraph."),
      note: "Last",
    });
    await highlight(cookie, item.id, selectorFor(BLOCKS, "Reading well"));
    const itemNote = await call("/notes", {
      method: "POST",
      cookie,
      ...json({ targetType: "item", targetId: item.id, body: "Worth rereading." }),
    });
    expect(itemNote.status).toBe(201);
    const { highlights, notes } = await listed(cookie, item.id);
    expect(highlights.map((h) => h.quote)).toEqual(["Reading well", "A closing paragraph."]);
    expect(notes.map((n) => [n.targetType, n.body])).toEqual([
      ["highlight", "Last"],
      ["item", "Worth rereading."],
    ]);
    expect(notes[0]?.targetId).toBe(highlights[1]?.id);
  });

  it("is scoped to the user", async () => {
    const owner = await createUser();
    const other = await createUser();
    const { item } = await readyItem(owner.id);
    const { body } = await highlight(owner.cookie, item.id, {
      ...selectorFor(BLOCKS, "Reading well"),
      note: "Mine",
    });
    const noteId = body.note?.id as string;
    const cookie = other.cookie;
    expect((await call(`/items/${item.id}/highlights`, { cookie })).status).toBe(404);
    expect(
      (await highlight(cookie, item.id, selectorFor(BLOCKS, "Reading well"))).response.status,
    ).toBe(404);
    expect(
      (await call(`/highlights/${body.highlight.id}`, { method: "DELETE", cookie })).status,
    ).toBe(404);
    expect(
      (await call(`/notes/${noteId}`, { method: "PATCH", cookie, ...json({ body: "x" }) })).status,
    ).toBe(404);
    expect((await call(`/notes/${noteId}`, { method: "DELETE", cookie })).status).toBe(404);
    for (const target of [
      { targetType: "highlight", targetId: body.highlight.id },
      { targetType: "item", targetId: item.id },
    ]) {
      const response = await call("/notes", {
        method: "POST",
        cookie,
        ...json({ ...target, body: "x" }),
      });
      expect(response.status).toBe(404);
    }
    expect((await listed(owner.cookie, item.id)).notes.map((n) => n.body)).toEqual(["Mine"]);
  });

  it("re-anchors existing highlights after the content is regenerated", async () => {
    const { id, cookie } = await createUser();
    const { library, item } = await readyItem(id);
    const moved = (
      await highlight(cookie, item.id, selectorFor(BLOCKS, "the canonical text for highlights"))
    ).body.highlight;
    const code = (
      await highlight(cookie, item.id, selectorFor(BLOCKS, "\tif x > 0 {\n        println!"))
    ).body.highlight;
    const gone = (await highlight(cookie, item.id, selectorFor(BLOCKS, "A closing paragraph.")))
      .body.highlight;

    // A better extractor finds an introduction, rewords the text around the first highlight and
    // drops the closing paragraph.
    const regenerated: Block[] = [
      { type: "heading", level: 1, content: [{ text: "Reading well" }] },
      para("An introduction the first extraction missed, which moves everything down."),
      para("Highlights are anchored to the canonical text of the snapshot."),
      { type: "code", language: "rust", text: CODE },
      para("Today the snapshot is the canonical text for highlights; every one keeps its context."),
    ];
    await library.recordContent(item.id, {
      blocks: regenerated,
      extractor: { name: "test", version: "2" },
      quality: 1,
      trace: [],
      title: "Reading well",
      author: null,
      language: "en",
    });

    const text = contentText(regenerated);
    const { highlights } = await listed(cookie, item.id);
    const byId = new Map(highlights.map((h) => [h.id, h]));
    const now = byId.get(moved.id) as Highlight;
    expect(now.quote).toBe("the canonical text for highlights");
    expect(now.position?.start).toBe(text.indexOf("the canonical text for highlights"));
    expect(now.position?.start).not.toBe(moved.position?.start);
    expect(now.prefix.endsWith("Today the snapshot is ")).toBe(true);

    const codeNow = byId.get(code.id) as Highlight;
    expect(codeNow.quote).toBe("\tif x > 0 {\n        println!");
    expect(text.slice(codeNow.position?.start, codeNow.position?.end)).toBe(codeNow.quote);

    // A passage that no longer exists keeps its highlight, without a position, listed last.
    expect(highlights.at(-1)).toMatchObject({
      id: gone.id,
      quote: "A closing paragraph.",
      position: null,
    });

    // The moves reach syncing clients through the change log.
    const page = ChangePage.parse(
      await (await call("/changes?cursor=0&limit=1000", { cookie })).json(),
    );
    const state = new Map<string, Record<string, unknown>>();
    for (const change of page.changes as Change[]) {
      if (change.entity !== "highlight") continue;
      if (change.op === "delete") state.delete(change.id);
      else state.set(change.id, { ...state.get(change.id), ...change.fields });
    }
    for (const h of highlights) {
      const { id: hid, ...fields } = h;
      expect(state.get(hid)).toEqual(fields);
    }
  });
});
