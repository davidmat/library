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
});
