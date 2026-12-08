import type { Collection, ConceptPage, Item, Link, Note } from "@library/schema";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Api } from "./api";
import { CollectionPage, CollectionsPage } from "./Collections";
import { ConceptPageView, renderBody } from "./Concepts";
import { ItemDetails } from "./ItemDetails";
import { hrefFor, SEARCH_DEBOUNCE_MS, Search } from "./Search";
import { emptyApi } from "./testing";

const ITEM: Item = {
  id: "item1",
  type: "article",
  url: "https://example.com/a",
  title: "Errors are values",
  author: null,
  site: "example.com",
  language: "en",
  status: "ready",
  error: null,
  progress: "unread",
  readingOffset: null,
  readingFraction: 0,
  shelf: "reading",
  shelfChangedAt: 1,
  shelfChangedBy: "system",
  touchedAt: 1,
  resurfaced: false,
  mediaPosition: null,
  page: null,
  triageScore: 0.75,
  notForPublication: false,
  doNotProcess: false,
  enrichment: "done",
  createdAt: 1,
  updatedAt: 1,
};

const collection = (over: Partial<Collection>): Collection => ({
  id: "c1",
  name: "Go",
  notForPublication: false,
  createdAt: 1,
  updatedAt: 1,
  ...over,
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const flush = () => act(async () => {});

describe("search", () => {
  beforeEach(() => vi.useFakeTimers());

  it("searches as the owner types, with filters, and links each result", async () => {
    const api: Api = {
      ...emptyApi(),
      topics: vi.fn(async () => ({
        topics: [{ id: "t1", name: "Go", description: "", items: 2 }],
      })),
      search: vi.fn(async () => ({
        meaning: true,
        results: [
          {
            kind: "item" as const,
            id: "item1",
            itemId: "item1",
            title: "Errors are values",
            snippet: "errors are values",
            matchedBy: ["keyword" as const, "meaning" as const],
            score: 1,
          },
          {
            kind: "concept_page" as const,
            id: "p1",
            itemId: null,
            title: "Error handling",
            snippet: "",
            matchedBy: ["meaning" as const],
            score: 0.5,
          },
        ],
      })),
    };
    render(<Search api={api} />);
    await flush();
    fireEvent.change(screen.getByLabelText("Topic"), { target: { value: "t1" } });
    fireEvent.change(screen.getByLabelText("Search the library"), { target: { value: "errors" } });
    await act(async () => {
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    });
    expect(api.search).toHaveBeenCalledTimes(1);
    expect(api.search).toHaveBeenCalledWith({ q: "errors", topic: "t1" });
    const results = screen.getByRole("list", { name: "Search results" });
    expect(within(results).getByText("Errors are values").getAttribute("href")).toBe(
      "/items/item1",
    );
    expect(within(results).getByText("Error handling").getAttribute("href")).toBe("/concepts/p1");
    expect(
      within(results)
        .getAllByTestId("matched-by")
        .map((m) => m.textContent),
    ).toEqual(["keyword and meaning match", "meaning match"]);
  });

  it("says when meaning-based search is paused by the budget", async () => {
    const api: Api = {
      ...emptyApi(),
      search: vi.fn(async () => ({ meaning: false, results: [] })),
    };
    render(<Search api={api} />);
    fireEvent.change(screen.getByLabelText("Search the library"), { target: { value: "x" } });
    await act(async () => {
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    });
    expect(screen.getByText(/keyword matches only/)).toBeTruthy();
  });

  it("links notes on concept pages to the concept pages", () => {
    expect(hrefFor({ kind: "highlight", id: "h1", itemId: "i1" })).toBe("/items/i1");
    expect(hrefFor({ kind: "note", id: "n1", itemId: null })).toBe("/concepts");
  });
});

describe("Collections", () => {
  it("lists Collections and creates one", async () => {
    let list = [collection({ notForPublication: true })];
    const api: Api = {
      ...emptyApi(),
      listCollections: vi.fn(async () => ({ collections: list })),
      createCollection: vi.fn(async (name: string) => {
        const created = collection({ id: "c2", name });
        list = [created, ...list];
        return created;
      }),
    };
    render(<CollectionsPage api={api} />);
    await flush();
    expect(screen.getByTestId("not-for-publication")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("New Collection name"), { target: { value: "Rust" } });
    fireEvent.click(screen.getByText("Create"));
    await flush();
    expect(api.createCollection).toHaveBeenCalledWith("Rust");
    expect(
      within(screen.getByRole("list", { name: "Collections" })).getAllByRole("listitem"),
    ).toHaveLength(2);
  });

  it("browses a Collection, removes an item, flags it not for publication and removes it", async () => {
    let items = [ITEM];
    let current = collection({});
    const api: Api = {
      ...emptyApi(),
      getCollection: vi.fn(async () => ({ collection: current, items })),
      removeFromCollection: vi.fn(async () => {
        items = [];
      }),
      updateCollection: vi.fn(async (_id, update) => {
        current = { ...current, ...update } as Collection;
        return current;
      }),
    };
    render(<CollectionPage api={api} collectionId="c1" />);
    await flush();
    expect(screen.getByText("Errors are values")).toBeTruthy();
    fireEvent.click(screen.getByText("Remove from Collection"));
    await flush();
    expect(api.removeFromCollection).toHaveBeenCalledWith("c1", "item1");
    expect(screen.getByText("No items in this Collection yet.")).toBeTruthy();

    fireEvent.click(screen.getByLabelText(/Not for publication/));
    await flush();
    expect(api.updateCollection).toHaveBeenCalledWith("c1", { notForPublication: true });
    expect((screen.getByLabelText(/Not for publication/) as HTMLInputElement).checked).toBe(true);

    fireEvent.click(screen.getByText("Remove Collection"));
    await flush();
    expect(api.deleteCollection).toHaveBeenCalledWith("c1");
    expect(screen.getByText(/Collection removed/)).toBeTruthy();
  });
});

describe("the item's details", () => {
  const link: Link = {
    id: "l1",
    source: {
      type: "highlight",
      id: "h1",
      itemId: "item1",
      title: "Errors are values",
      quote: "errors are values",
    },
    target: {
      type: "highlight",
      id: "h2",
      itemId: "item2",
      title: "Exceptions",
      quote: "exceptions hide control flow",
    },
    relation: { key: "contradicts", name: "contradicts" },
    explanation: "One treats errors as values, the other hides them in control flow.",
    evidence: { source: "errors are values", target: "exceptions hide control flow" },
    confidence: 0.9,
    decidedBy: "decision",
    dismissed: false,
    createdAt: 1,
  };

  it("shows renditions, tags and Topics, and dismisses a link", async () => {
    const api: Api = {
      ...emptyApi(),
      getEnrichment: vi.fn(async () => ({
        itemId: "item1",
        summary: "Go treats errors as ordinary values.",
        keyPoints: ["Errors are values", "Program with them"],
        whyItMatters: "You write Go parsers.",
        tags: [{ id: "g", name: "go" }],
        topics: [{ id: "t1", name: "Programming", description: "" }],
      })),
      itemLinks: vi.fn(async () => ({ links: [link] })),
    };
    render(<ItemDetails api={api} item={ITEM} onItem={() => {}} />);
    await flush();
    expect(screen.getByText("Go treats errors as ordinary values.")).toBeTruthy();
    expect(
      within(screen.getByRole("list", { name: "Key points" })).getAllByRole("listitem"),
    ).toHaveLength(2);
    expect(screen.getByText(/You write Go parsers/)).toBeTruthy();
    expect(screen.getByText("Programming").getAttribute("href")).toBe("/topics/t1");
    expect(screen.getByTestId("tags").textContent).toBe("#go");

    const links = screen.getByRole("region", { name: "Links" });
    expect(within(links).getByText("contradicts")).toBeTruthy();
    expect(within(links).getByText("Exceptions").getAttribute("href")).toBe("/items/item2");
    fireEvent.click(within(links).getByText("Dismiss"));
    await flush();
    expect(api.dismissLink).toHaveBeenCalledWith("l1");
    expect(screen.queryByRole("region", { name: "Links" })).toBeNull();
  });

  it("puts the item in Collections and sets its flags", async () => {
    const onItem = vi.fn();
    const api: Api = {
      ...emptyApi(),
      listCollections: vi.fn(async () => ({ collections: [collection({})] })),
      updateItem: vi.fn(async (_id, update) => ({ ...ITEM, ...update }) as Item),
    };
    render(<ItemDetails api={api} item={ITEM} onItem={onItem} />);
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    await flush();
    expect(api.setItemCollections).toHaveBeenCalledWith("item1", ["c1"]);
    expect(screen.getByRole("button", { name: "Go" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByLabelText("Not for publication"));
    await flush();
    expect(api.updateItem).toHaveBeenCalledWith("item1", { notForPublication: true });
    expect(onItem).toHaveBeenCalledWith(expect.objectContaining({ notForPublication: true }));
  });
});

describe("concept pages", () => {
  const note: Note = {
    id: "n1",
    itemId: null,
    targetType: "concept_page",
    targetId: "p1",
    body: "My own view.",
    createdAt: 1,
    updatedAt: 1,
  };
  const PAGE: ConceptPage = {
    id: "p1",
    title: "Errors as values",
    description: "Handling errors with ordinary values.",
    body: "## Overview\n\nGo treats errors as values [1].\n\n- One\n- Two",
    version: 3,
    generatedAt: 1,
    passages: [
      {
        highlightId: "h1",
        itemId: "item1",
        itemTitle: "Errors are values",
        quote: "errors are values",
      },
    ],
    notes: [note],
    createdAt: 1,
    updatedAt: 1,
  };

  it("shows the generated body apart from the owner's notes, and adds a note", async () => {
    let page = PAGE;
    const api: Api = {
      ...emptyApi(),
      concept: vi.fn(async () => page),
      addNote: vi.fn(async (body) => {
        const added = { ...note, id: "n2", body: body.body };
        page = { ...page, notes: [...page.notes, added] };
        return added;
      }),
    };
    render(<ConceptPageView api={api} conceptId="p1" />);
    await flush();
    const notes = screen.getByRole("region", { name: "Your notes" });
    expect(within(notes).getByText("My own view.")).toBeTruthy();
    const generated = screen.getByRole("region", { name: "Generated page" });
    expect(within(generated).getByText("Overview")).toBeTruthy();
    expect(within(generated).queryByText("My own view.")).toBeNull();

    fireEvent.click(within(notes).getByText("Add a note to this page"));
    fireEvent.change(within(notes).getByLabelText("Note"), {
      target: { value: "Second thought." },
    });
    fireEvent.click(within(notes).getByText("Save note"));
    await flush();
    expect(api.addNote).toHaveBeenCalledWith({
      targetType: "concept_page",
      targetId: "p1",
      body: "Second thought.",
    });
    expect(within(notes).getByText("Second thought.")).toBeTruthy();
  });

  it("renders headings, lists and paragraphs as text, never HTML", () => {
    const { container } = render(
      <div>{renderBody("## Title\n\n<b>bold</b> text\n\n- a\n- b")}</div>,
    );
    expect(container.querySelector("h3")?.textContent).toBe("Title");
    expect(container.querySelectorAll("li")).toHaveLength(2);
    expect(container.querySelector("b")).toBeNull();
  });
});
