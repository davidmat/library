import type { Item } from "@library/schema";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Api } from "./api";
import { Home } from "./Home";
import { Library, POLL_MS } from "./Library";
import { inviteToken } from "./Register";

const item = (over: Partial<Item>): Item => ({
  id: "1",
  url: "https://example.com/a",
  title: null,
  author: null,
  site: "example.com",
  language: null,
  status: "queued",
  error: null,
  createdAt: 1,
  updatedAt: 1,
  ...over,
});

function fakeApi(over: Partial<Api> = {}): Api {
  return {
    me: vi.fn(async () => null),
    listItems: vi.fn(async () => []),
    save: vi.fn(async () => ({ id: "new", status: "queued" as const })),
    register: vi.fn(),
    signIn: vi.fn(async () => ({ id: "u", name: "David" })),
    signOut: vi.fn(async () => {}),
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
      listItems: vi.fn(async () => [
        item({ id: "1", status: "queued" }),
        item({ id: "2", status: "extracting", url: "https://example.com/b" }),
        item({ id: "3", status: "ready", title: "A good read" }),
        item({ id: "4", status: "failed", error: "site unreachable" }),
      ]),
    });
    render(<Library api={api} me={{ id: "u", name: "David" }} onSignOut={() => {}} />);
    const list = await screen.findByRole("list", { name: "Saved items" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows.map((row) => within(row).getByTestId("status").textContent)).toEqual([
      "Saving…",
      "Extracting…",
      "Ready",
      "Failed",
    ]);
    expect(within(rows[2] as HTMLElement).getByRole("link").textContent).toBe("A good read");
    expect(rows[3]?.textContent).toContain("site unreachable");
  });

  it("saves a URL and refreshes until processing finishes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let status: Item["status"] = "queued";
    const listItems = vi.fn(async () => [item({ status })]);
    const api = fakeApi({ listItems });
    render(<Library api={api} me={{ id: "u", name: "David" }} onSignOut={() => {}} />);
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

describe("Home", () => {
  it("offers passkey sign-in when signed out, then shows the library", async () => {
    const api = fakeApi();
    render(<Home api={api} />);
    const button = await screen.findByRole("button", { name: "Sign in with a passkey" });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(api.signIn).toHaveBeenCalled();
    expect(await screen.findByText(/Signed in as David/)).toBeTruthy();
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
