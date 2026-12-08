import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { APPEARANCE_KEY, AppearanceSetting } from "./Appearance";

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe("Appearance", () => {
  it("follows the system until a mode is picked", () => {
    render(<AppearanceSetting />);
    expect((screen.getByLabelText("Match system") as HTMLInputElement).checked).toBe(true);
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it("forces dark, then goes back to the system", () => {
    render(<AppearanceSetting />);
    fireEvent.click(screen.getByLabelText("Dark"));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem(APPEARANCE_KEY)).toBe("dark");
    fireEvent.click(screen.getByLabelText("Match system"));
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(localStorage.getItem(APPEARANCE_KEY)).toBeNull();
  });
});
