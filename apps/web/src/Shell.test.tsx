import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isCurrent, Shell } from "./Shell";
import { emptyApi } from "./testing";

afterEach(cleanup);

const collection = (id: string, name: string) => ({
  id,
  name,
  notForPublication: false,
  createdAt: 1,
  updatedAt: 1,
});

function api(admin = false) {
  return {
    ...emptyApi(),
    me: vi.fn(async () => ({ id: "u1", name: "David", admin })),
    listCollections: vi.fn(async () => ({
      collections: [collection("c1", "Sync engines"), collection("c2", "Essays on memory")],
    })),
    save: vi.fn(async () => ({}) as never),
  };
}

async function renderShell(path: string, a = api()) {
  await act(async () => {
    render(
      <Shell api={a} path={path}>
        <p>Page</p>
      </Shell>,
    );
  });
  return a;
}

describe("Shell", () => {
  it("puts the daily places first, then Collections, then Browse", async () => {
    await renderShell("/queue");
    const nav = screen.getByRole("navigation", { name: "Sections" });
    const names = within(nav)
      .getAllByRole("link")
      .map((a) => a.textContent?.trim());
    // After the wordmark and the search button come the four daily places.
    expect(names.slice(2, 6)).toEqual(["Queue", "Library", "Bulletin", "Writing desk"]);
    expect(names).toContain("Sync engines");
    expect(names.indexOf("Sync engines")).toBeLessThan(names.indexOf("Periodicals"));
    expect(within(nav).getByRole("link", { name: /Queue/ }).getAttribute("aria-current")).toBe(
      "page",
    );
  });

  it("keeps settings in the account menu, with Admin only for admins", async () => {
    await renderShell("/", api(false));
    expect(screen.queryByRole("link", { name: "Membership" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /David/ }));
    expect(screen.getByRole("link", { name: "Membership" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Admin" })).toBeNull();
    cleanup();
    await renderShell("/", api(true));
    fireEvent.click(screen.getByRole("button", { name: /David/ }));
    expect(screen.getByRole("link", { name: "Admin" })).toBeTruthy();
  });

  it("saves a link from the sidebar", async () => {
    const a = await renderShell("/queue");
    fireEvent.click(screen.getAllByRole("button", { name: /Save/ })[1]);
    fireEvent.change(screen.getByLabelText("Link to save"), {
      target: { value: "https://example.com/a" },
    });
    await act(async () => {
      fireEvent.submit(screen.getByLabelText("Link to save"));
    });
    expect(a.save).toHaveBeenCalledWith("https://example.com/a");
    expect(screen.getByRole("status").textContent).toBe("Saved to your Library.");
  });

  it("treats the reader as part of the Library", () => {
    expect(isCurrent("/items/abc", "/")).toBe(true);
    expect(isCurrent("/queue", "/")).toBe(false);
    expect(isCurrent("/collections/c1", "/collections")).toBe(true);
  });
});
