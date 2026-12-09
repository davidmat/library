import type { MembershipCard } from "@library/schema";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cardDigits, codabar, MembershipCardSection } from "./MembershipCard";
import { emptyApi } from "./testing";

const CARD: MembershipCard = {
  name: "Ada Reader",
  memberSince: Date.UTC(2026, 11, 7, 12),
  memberNumber: 42,
  items: 1234,
  highlights: 56,
  pages: 7,
};

function renderCard(reduce: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: reduce && query.includes("reduce"),
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );
  const raf = vi.fn(() => 1);
  vi.stubGlobal("requestAnimationFrame", raf);
  const api = { ...emptyApi(), membershipCard: vi.fn(async () => CARD) };
  render(<MembershipCardSection api={api} />);
  return { raf };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("membership card (decision 390)", () => {
  it("shows the member and the library's counts on the front, and the terms on the back", async () => {
    renderCard(false);
    const card = within(await screen.findByRole("region", { name: "Your membership card" }));
    expect(await card.findAllByText("Ada Reader")).toHaveLength(2);
    expect(card.getByText("00042")).toBeTruthy();
    expect(card.getByText((1234).toLocaleString())).toBeTruthy();
    expect(card.getByText("Encyclopedia pages")).toBeTruthy();
    expect(card.getByText("Late fees: none, ever.")).toBeTruthy();
    expect(card.getByRole("img", { name: "Barcode 2202600042" })).toBeTruthy();
  });

  it("turns over with the button", async () => {
    renderCard(false);
    const button = await screen.findByRole("button", { name: "Turn the card over" });
    const face = document.querySelector(".mc");
    expect(face?.getAttribute("data-flipped")).toBe("false");
    fireEvent.click(button);
    expect(face?.getAttribute("data-flipped")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Show the front" }));
    expect(face?.getAttribute("data-flipped")).toBe("false");
  });

  it("keeps the foil still with reduced motion", async () => {
    const { raf } = renderCard(true);
    await screen.findByRole("button", { name: "Turn the card over" });
    expect(raf).not.toHaveBeenCalled();
    const style = (document.querySelector(".mc") as HTMLElement).style;
    expect(style.getPropertyValue("--mx")).toBe("0.4000");
  });

  it("is hidden when the card cannot load", async () => {
    const api = {
      ...emptyApi(),
      membershipCard: vi.fn(async () => Promise.reject(new Error("x"))),
    };
    render(<MembershipCardSection api={api} />);
    await vi.waitFor(() => expect(document.querySelector(".mc-section")).toBeNull());
  });
});

describe("Codabar", () => {
  it("frames the digits with start and stop characters, 4 bars each", () => {
    expect(codabar("0")).toHaveLength(12);
    // A is 0011010: bar, space, wide bar, wide space, bar, wide space, bar.
    expect(codabar("").slice(0, 4)).toEqual([
      { x: 0, w: 1 },
      { x: 2, w: 3 },
      { x: 8, w: 1 },
      { x: 12, w: 1 },
    ]);
  });

  it("prints the year joined and the member number", () => {
    expect(cardDigits(CARD)).toBe("2202600042");
  });
});
