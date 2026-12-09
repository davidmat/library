// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AddDialog } from "./AddDialog";
import type { Api } from "./api";

afterEach(cleanup);

describe("AddDialog", () => {
  it("keeps focus in the dialog when its parent re-renders, and gives it back on close", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const api = {} as Api;
    const { rerender, unmount } = render(<AddDialog api={api} onClose={() => undefined} />);
    const field = screen.getByRole("textbox");
    expect(document.activeElement).toBe(field);
    const onClose = vi.fn();
    rerender(<AddDialog api={api} onClose={onClose} />);
    expect(document.activeElement).toBe(field);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("says when a save went to Reference, with a link there", async () => {
    let n = 0;
    const api = {
      save: vi.fn(async () => ({
        id: `i${++n}`,
        type: n === 1 ? ("article" as const) : ("repo" as const),
        status: "queued" as const,
      })),
    } as unknown as Api;
    render(<AddDialog api={api} onClose={() => undefined} />);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "https://a.example/post https://github.com/a/b" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save 2" }));
    const status = await screen.findByRole("status");
    expect(status.textContent).toContain("Saved 2 items, 1 of them to Reference.");
    expect(screen.getByRole("link", { name: "Open Reference" }).getAttribute("href")).toBe(
      "/?shelf=reference",
    );
  });
});
