/**
 * Milestone 17 (decision 328): a recall card asks a question and keeps its answer, and the
 * highlight it names, hidden until the owner asks for it; then they say whether they remembered.
 */
import type { Card } from "@library/schema";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CARDS } from "../screens/fixtures";
import type { Api } from "./api";
import { CardView } from "./Librarian";
import { emptyApi } from "./testing";

afterEach(cleanup);

describe("a recall card", () => {
  it("hides the answer until asked, then takes the owner's answer", async () => {
    const card = CARDS.find((c) => c.kind === "recall") as Card;
    const actOnCard = vi.fn(async (id: string, action: string) => ({
      card: { ...card, id, state: "acted" as const, actedWith: action, actions: [] },
      itemId: null,
      sourceId: null,
    }));
    const api: Api = { ...emptyApi(), actOnCard };
    render(<CardView card={card} api={api} />);
    const view = screen.getByRole("article", { name: "Recall" });
    expect(view.textContent).toContain(card.body);
    expect(view.textContent).not.toContain("win out");
    expect(within(view).queryByRole("button", { name: "I remembered" })).toBeNull();

    fireEvent.click(within(view).getByRole("button", { name: "Show the answer" }));
    expect(within(view).getByLabelText("Answer").textContent).toBe(card.answer);
    fireEvent.click(within(view).getByRole("button", { name: "I remembered" }));
    await waitFor(() => expect(actOnCard).toHaveBeenCalledWith(card.id, "remembered"));
  });
});
