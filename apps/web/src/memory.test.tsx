/**
 * Milestone 17 (decision 325): Membership shows what the Librarian knows about the owner, and the
 * owner adds, finishes and forgets memories there.
 */
import type { Membership, OwnerMemory, OwnerMemoryUpdate } from "@library/schema";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OWNER_MEMORIES } from "../screens/fixtures";
import type { Api } from "./api";
import { MembershipPage } from "./Membership";
import { emptyApi } from "./testing";

afterEach(cleanup);

const membership: Membership = {
  settings: {
    interests: [],
    exclusions: [],
    boldness: "balanced",
    bulletinFrequency: "daily",
    pushNotifications: false,
    recall: true,
    connectors: {},
    publicist: { formats: ["article"], pitchesPerWeek: 3, notes: "" },
  },
  budgetEur: 10,
  notes: "",
  connectorSections: [],
  updatedAt: null,
};

describe("What the Librarian knows about you", () => {
  it("lists memories with their dates and the owner's words, and acts on them", async () => {
    let memories: OwnerMemory[] = OWNER_MEMORIES.map((m) => ({ ...m }));
    const addMemory = vi.fn(async (body: { kind: OwnerMemory["kind"]; body: string }) => {
      const added = { ...OWNER_MEMORIES[1], ...body, id: "new" } as OwnerMemory;
      memories = [...memories, added];
      return added;
    });
    const updateMemory = vi.fn(async (id: string, body: OwnerMemoryUpdate) => {
      memories = memories.map((m) => (m.id === id ? ({ ...m, ...body } as OwnerMemory) : m));
      return memories.find((m) => m.id === id) as OwnerMemory;
    });
    const deleteMemory = vi.fn(async (id: string) => {
      memories = memories.filter((m) => m.id !== id);
    });
    const api: Api = {
      ...emptyApi(),
      membership: vi.fn(async () => membership),
      memories: vi.fn(async () => ({ memories })),
      addMemory,
      updateMemory,
      deleteMemory,
    };
    render(<MembershipPage api={api} />);
    const task = await screen.findByLabelText("Task: Send the tree chapter to the editor.");
    expect(task.textContent).toContain("due 2026-12-18");
    expect(task.textContent).toContain("you said “send the tree chapter to my editor”");
    expect(screen.getByLabelText("Task: Renew the library card.").textContent).toContain("done");

    fireEvent.click(within(task).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(updateMemory).toHaveBeenCalledWith("mem3", { state: "done" }));

    // The owner corrects the wording and the date of an event.
    fireEvent.click(
      screen.getByRole("button", { name: "Correct: Talk at the urban forestry meetup in Ghent." }),
    );
    fireEvent.change(screen.getByLabelText("Corrected wording"), {
      target: { value: "Talk at the urban forestry meetup in Bruges." },
    });
    fireEvent.change(screen.getByLabelText("Corrected date"), { target: { value: "2027-01-21" } });
    fireEvent.click(
      within(
        screen.getByRole("form", { name: "Correct: Talk at the urban forestry meetup in Ghent." }),
      ).getByRole("button", { name: "Save" }),
    );
    await waitFor(() =>
      expect(updateMemory).toHaveBeenCalledWith("mem2", {
        body: "Talk at the urban forestry meetup in Bruges.",
        onDate: "2027-01-21",
      }),
    );
    expect(
      await screen.findByLabelText("Event: Talk at the urban forestry meetup in Bruges."),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Forget: The owner is writing a book on urban trees." }),
    );
    await waitFor(() => expect(deleteMemory).toHaveBeenCalledWith("mem1"));
    await waitFor(() =>
      expect(
        screen.queryByLabelText("Fact: The owner is writing a book on urban trees."),
      ).toBeNull(),
    );

    fireEvent.change(screen.getByLabelText("Kind of memory"), { target: { value: "event" } });
    fireEvent.change(screen.getByLabelText("What the Librarian should know"), {
      target: { value: "Holiday in Porto" },
    });
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2027-04-02" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(addMemory).toHaveBeenCalledWith({
        kind: "event",
        body: "Holiday in Porto",
        onDate: "2027-04-02",
      }),
    );
  });
});
