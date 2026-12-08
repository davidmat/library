import type { Acquisition, Activity, BulletinEntry, Interest, Membership } from "@library/schema";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Api } from "./api";
import { AcquisitionsPage, ActivityPage, BulletinPage } from "./Librarian";
import { MembershipPage } from "./Membership";
import { emptyApi } from "./testing";

afterEach(cleanup);

const AT = Date.UTC(2026, 11, 8, 9);

const entry = (over: Partial<BulletinEntry>): BulletinEntry => ({
  id: "b1",
  kind: "change_summary",
  body: "Moved 1 item to the Stacks: “Forgotten essay”.",
  refs: [{ type: "item", id: "i1", label: "Forgotten essay" }],
  reply: null,
  repliedAt: null,
  createdAt: AT,
  ...over,
});

const acquisition = (over: Partial<Acquisition>): Acquisition => ({
  id: "a1",
  url: "https://e.example/idem",
  title: "Idempotent consumers",
  reason: "Answers your note on duplicate deliveries.",
  origin: "periodicals",
  entryId: "e1",
  highlightId: null,
  state: "pending",
  itemId: null,
  decidedAt: null,
  createdAt: AT,
  ...over,
});

const activity = (over: Partial<Activity>): Activity => ({
  id: "x1",
  role: "librarian",
  origin: null,
  action: "move_to_stacks",
  targetType: "item",
  targetId: "i1",
  summary: "Moved “Forgotten essay” to the Stacks",
  reason: "Untouched for 90 days.",
  undoneAt: null,
  createdAt: AT,
  ...over,
});

const membership = (over: Partial<Membership> = {}): Membership => ({
  settings: {
    interests: ["distributed systems"],
    exclusions: [],
    boldness: "balanced",
    bulletinFrequency: "daily",
    pushNotifications: false,
    connectors: {},
    publicist: { formats: ["x", "linkedin", "article"], pitchesPerWeek: 3, notes: "" },
  },
  budgetEur: 10,
  notes: "",
  connectorSections: [
    {
      kind: "newsletter",
      label: "Newsletters",
      fields: [{ name: "address", label: "Forwarding address", type: "text", required: false }],
    },
  ],
  updatedAt: null,
  ...over,
});

describe("the Bulletin", () => {
  it("shows entries with what they reference, and a reply reaches the Librarian", async () => {
    const reply = vi.fn(async (id: string, body: string) =>
      entry({ id, reply: body, repliedAt: AT + 1 }),
    );
    const api: Api = {
      ...emptyApi(),
      bulletin: vi.fn(async () => ({ entries: [entry({})], next: null })),
      reply,
    };
    render(<BulletinPage api={api} />);
    const card = await screen.findByRole("article", { name: "Changes" });
    expect(within(card).getByText(/Moved 1 item to the Stacks/)).toBeTruthy();
    expect(within(card).getByRole("link", { name: "Forgotten essay" }).getAttribute("href")).toBe(
      "/items/i1",
    );
    fireEvent.change(within(card).getByLabelText("Reply"), {
      target: { value: "Keep that one queued." },
    });
    fireEvent.click(within(card).getByRole("button", { name: "Send" }));
    await waitFor(() => expect(reply).toHaveBeenCalledWith("b1", "Keep that one queued."));
    expect(await within(card).findByText("Keep that one queued.")).toBeTruthy();
  });

  it("answers a question with citations of items and highlights", async () => {
    const ask = vi.fn(async () => ({
      answer: "Add jitter to retries, with exponential backoff.",
      citations: [
        {
          type: "highlight" as const,
          id: "h1",
          itemId: "i9",
          title: "Retries and backoff",
          quote: "Retries need jitter",
        },
        {
          type: "item" as const,
          id: "i9",
          itemId: "i9",
          title: "Retries and backoff",
          quote: null,
        },
      ],
    }));
    render(<BulletinPage api={{ ...emptyApi(), ask }} />);
    fireEvent.change(screen.getByLabelText("Ask the Librarian"), {
      target: { value: "How should my consumers retry?" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    const sources = await screen.findByRole("list", { name: "Sources" });
    expect(ask).toHaveBeenCalledWith("How should my consumers retry?");
    expect(screen.getByText(/Add jitter to retries/)).toBeTruthy();
    expect(
      within(sources)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).toEqual(["/items/i9", "/items/i9"]);
    expect(within(sources).getByText("Retries need jitter")).toBeTruthy();
  });
});

describe("Acquisitions", () => {
  it("shows each suggestion's reason; accepting saves, declining is remembered", async () => {
    const acceptAcquisition = vi.fn(async (id: string) => ({
      acquisition: acquisition({ id, state: "accepted", itemId: "new" }),
      itemId: "new",
    }));
    const declineAcquisition = vi.fn(async (id: string) => acquisition({ id, state: "declined" }));
    const api: Api = {
      ...emptyApi(),
      acquisitions: vi.fn(async () => ({
        acquisitions: [
          acquisition({}),
          acquisition({
            id: "a2",
            title: "Celebrity gossip",
            reason: "Popular.",
            origin: "reference",
          }),
        ],
      })),
      acceptAcquisition,
      declineAcquisition,
    };
    render(<AcquisitionsPage api={api} />);
    const first = await screen.findByRole("article", { name: "Idempotent consumers" });
    expect(within(first).getByText("Answers your note on duplicate deliveries.")).toBeTruthy();
    expect(within(first).getByText("From Periodicals")).toBeTruthy();
    fireEvent.click(within(first).getByRole("button", { name: "Accept" }));
    expect((await within(first).findByRole("link", { name: "Open" })).getAttribute("href")).toBe(
      "/items/new",
    );
    expect(api.acquisitions).toHaveBeenCalledWith("pending");

    const second = screen.getByRole("article", { name: "Celebrity gossip" });
    expect(within(second).getByText("Cited in a highlight")).toBeTruthy();
    fireEvent.click(within(second).getByRole("button", { name: "Decline" }));
    expect(await within(second).findByText(/will not suggest it again/)).toBeTruthy();
    expect(declineAcquisition).toHaveBeenCalledWith("a2");
  });
});

describe("the activity log", () => {
  it("lists actions with their reasons and undoes one with one tap", async () => {
    const undo = vi.fn(async (id: string) => activity({ id, undoneAt: AT + 5 }));
    const api: Api = {
      ...emptyApi(),
      activity: vi.fn(async () => ({ activities: [activity({})], next: null })),
      undo,
    };
    render(<ActivityPage api={api} />);
    expect(await screen.findByText("Moved “Forgotten essay” to the Stacks")).toBeTruthy();
    expect(screen.getByText(/Untouched for 90 days/)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Undo: Moved “Forgotten essay” to the Stacks" }),
    );
    expect(await screen.findByText("Undone")).toBeTruthy();
    expect(undo).toHaveBeenCalledWith("x1");
  });
});

describe("Membership", () => {
  it("edits settings, Notes to the Librarian and connector account settings", async () => {
    const updateMembership = vi.fn(async () => membership({ notes: "Prefer primary sources." }));
    const api: Api = {
      ...emptyApi(),
      membership: vi.fn(async () => membership()),
      updateMembership,
    };
    render(<MembershipPage api={api} />);
    const interests = await screen.findByLabelText(/Interests/);
    expect((interests as HTMLTextAreaElement).value).toBe("distributed systems");
    fireEvent.change(interests, { target: { value: "distributed systems\nlinguistics" } });
    fireEvent.change(screen.getByLabelText(/Exclusions/), { target: { value: "sponsored" } });
    fireEvent.change(screen.getByLabelText(/How bold/), { target: { value: "cautious" } });
    fireEvent.change(screen.getByLabelText("Notes to the Librarian"), {
      target: { value: "Prefer primary sources." },
    });
    fireEvent.change(screen.getByLabelText(/Forwarding address/), {
      target: { value: "me@in.example" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("status")).toBeTruthy();
    expect(updateMembership).toHaveBeenCalledWith({
      settings: {
        interests: ["distributed systems", "linguistics"],
        exclusions: ["sponsored"],
        boldness: "cautious",
        bulletinFrequency: "daily",
        pushNotifications: false,
        connectors: { newsletter: { address: "me@in.example" } },
        publicist: { formats: ["x", "linkedin", "article"], pitchesPerWeek: 3, notes: "" },
      },
      budgetEur: 10,
      notes: "Prefer primary sources.",
    });
  });

  it("shows the learned interest profile and takes the owner's corrections", async () => {
    const learned: Interest = {
      id: "t1",
      kind: "topic",
      key: "crypto",
      learned: 0.6,
      evidence: 4,
      adjustment: 0,
      correction: null,
      weight: 0.6,
      updatedAt: AT,
    };
    let profile = [learned];
    const correctInterest = vi.fn(
      async (kind: Interest["kind"], key: string, correction: number | null) => {
        const corrected = {
          ...learned,
          kind,
          key,
          correction,
          weight: correction ?? learned.learned,
        };
        profile = [corrected];
        return corrected;
      },
    );
    const api: Api = {
      ...emptyApi(),
      membership: vi.fn(async () => membership()),
      interests: vi.fn(async () => ({ interests: profile })),
      correctInterest,
    };
    render(<MembershipPage api={api} />);
    const line = await screen.findByRole("listitem", { name: "Topic crypto" });
    expect(within(line).getByText(/learned from 4 signals/)).toBeTruthy();
    fireEvent.click(within(line).getByRole("button", { name: "Less" }));
    await waitFor(() => expect(correctInterest).toHaveBeenCalledWith("topic", "crypto", -1));
    const corrected = await screen.findByRole("listitem", { name: "Topic crypto" });
    await waitFor(() => expect(within(corrected).getByText("set by you")).toBeTruthy());
  });
});
