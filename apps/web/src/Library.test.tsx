import type { Item } from "@library/schema";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Api } from "./api";
import { Home } from "./Home";
import { Library, PAGE_SIZE, POLL_MS } from "./Library";
import { inviteToken } from "./Register";
import { emptyApi } from "./testing";

const item = (over: Partial<Item>): Item => ({
  id: "1",
  type: "article",
  url: "https://example.com/a",
  title: null,
  author: null,
  site: "example.com",
  language: null,
  status: "queued",
  error: null,
  progress: "unread",
  readingOffset: null,
  readingFraction: 0,
  queued: true,
  queueRank: null,
  dismissed: false,
  triageScore: null,
  notForPublication: false,
  doNotProcess: false,
  enrichment: "done",
  createdAt: 1,
  updatedAt: 1,
  ...over,
});

function fakeApi(over: Partial<Api> = {}): Api {
  return {
    ...emptyApi(),
    me: vi.fn(async () => null),
    listItems: vi.fn(async () => ({ items: [], next: null })),
    save: vi.fn(async () => ({ id: "new", type: "article" as const, status: "queued" as const })),
    register: vi.fn(),
    signIn: vi.fn(async () => ({ id: "u", name: "David", admin: false })),
    signOut: vi.fn(async () => {}),
    getItem: vi.fn(),
    getContent: vi.fn(),
    saveProgress: vi.fn(),
    opened: vi.fn(async () => {}),
    listHighlights: vi.fn(async () => ({ highlights: [], notes: [] })),
    createHighlight: vi.fn(),
    deleteHighlight: vi.fn(async () => {}),
    addNote: vi.fn(),
    editNote: vi.fn(),
    deleteNote: vi.fn(async () => {}),
    ...over,
  };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Library", () => {
  it("lists saved items with their processing state", async () => {
    const api = fakeApi({
      listItems: vi.fn(async () => ({
        items: [
          item({ id: "1", status: "queued" }),
          item({ id: "2", status: "extracting", url: "https://example.com/b" }),
          item({ id: "3", status: "ready", title: "A good read" }),
          item({ id: "4", status: "failed", error: "site unreachable" }),
        ],
        next: null,
      })),
    });
    render(
      <Library api={api} me={{ id: "u", name: "David", admin: false }} onSignOut={() => {}} />,
    );
    const list = await screen.findByRole("list", { name: "Saved items" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows.map((row) => within(row).getByTestId("status").textContent)).toEqual([
      "Saving…",
      "Extracting…",
      "Ready",
      "Failed",
    ]);
    const link = within(rows[2] as HTMLElement).getByRole("link", { name: "A good read" });
    expect(link.getAttribute("href")).toBe("/items/3"); // opens the reading view
    expect(within(rows[2] as HTMLElement).getByRole("link", { name: "example.com" })).toBeTruthy();
    expect(rows[3]?.textContent).toContain("site unreachable");
  });

  it("names the type of items that are not articles", async () => {
    const api = fakeApi({
      listItems: vi.fn(async () => ({
        items: [
          item({ id: "1", type: "video", status: "ready" }),
          item({ id: "2", type: "tweet", status: "ready" }),
          item({ id: "3", status: "ready" }),
        ],
        next: null,
      })),
    });
    render(
      <Library api={api} me={{ id: "u", name: "David", admin: false }} onSignOut={() => {}} />,
    );
    const rows = within(await screen.findByRole("list", { name: "Saved items" })).getAllByRole(
      "listitem",
    );
    expect(rows.map((row) => within(row).queryByTestId("type")?.textContent ?? null)).toEqual([
      "Video",
      "Thread",
      null,
    ]);
  });

  it("saves a URL and refreshes until processing finishes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let status: Item["status"] = "queued";
    const listItems = vi.fn(async () => ({ items: [item({ status })], next: null }));
    const api = fakeApi({ listItems });
    render(
      <Library api={api} me={{ id: "u", name: "David", admin: false }} onSignOut={() => {}} />,
    );
    fireEvent.change(await screen.findByLabelText("Address to save"), {
      target: { value: "https://example.com/a" },
    });
    await act(async () => {
      fireEvent.submit(
        screen.getByRole("button", { name: "Save" }).closest("form") as HTMLFormElement,
      );
    });
    expect(api.save).toHaveBeenCalledWith("https://example.com/a");
    expect((await screen.findByTestId("status")).textContent).toBe("Saving…");
    status = "ready";
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS);
    });
    expect(screen.getByTestId("status").textContent).toBe("Ready");
    const calls = listItems.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS * 3);
    });
    expect(listItems.mock.calls.length).toBe(calls); // stops polling once nothing is processing
  });
});

describe("Library paging", () => {
  it("shows more items on request", async () => {
    const all = Array.from({ length: PAGE_SIZE + 3 }, (_, i) =>
      item({ id: String(i), status: "ready", title: `Item ${i}` }),
    );
    const listItems = vi.fn(async ({ limit = PAGE_SIZE }: { limit?: number } = {}) => ({
      items: all.slice(0, limit),
      next: limit < all.length ? "cursor" : null,
    }));
    render(
      <Library
        api={fakeApi({ listItems })}
        me={{ id: "u", name: "David", admin: false }}
        onSignOut={() => {}}
      />,
    );
    expect(await screen.findAllByRole("listitem")).toHaveLength(PAGE_SIZE);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    });
    expect(await screen.findAllByRole("listitem")).toHaveLength(PAGE_SIZE + 3);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });
});

describe("Home", () => {
  it("offers passkey sign-in when signed out, then shows the library", async () => {
    const api = fakeApi();
    render(<Home api={api} />);
    const button = await screen.findByRole("button", { name: "Sign in with a passkey" });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(api.signIn).toHaveBeenCalled();
    expect(await screen.findByLabelText("Address to save")).toBeTruthy();
  });

  it("shows why sign-in failed", async () => {
    const api = fakeApi({
      signIn: vi.fn(async () => Promise.reject(new Error("This passkey is not registered."))),
    });
    render(<Home api={api} />);
    const button = await screen.findByRole("button", { name: "Sign in with a passkey" });
    await act(async () => {
      fireEvent.click(button);
    });
    expect((await screen.findByRole("alert")).textContent).toBe("This passkey is not registered.");
  });
});

describe("invite links", () => {
  it("read the token from the fragment", () => {
    expect(inviteToken("#invite=abc_123")).toBe("abc_123");
    expect(inviteToken("")).toBeNull();
  });
});
