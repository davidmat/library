import type { JobRun, JobState } from "@library/schema";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BackgroundJobs, describeResult } from "./BackgroundJobs";
import { emptyApi } from "./testing";

afterEach(cleanup);

const run = (over: Partial<JobRun> = {}): JobRun => ({
  id: "r1",
  job: "periodicals",
  trigger: "cron",
  by: null,
  status: "ok",
  result: { queued: 3, expired: 0 },
  error: null,
  queuedAt: Date.now() - 60_000,
  startedAt: Date.now() - 60_000,
  finishedAt: Date.now() - 58_000,
  ...over,
});

const states = (periodicals: Partial<JobState> = {}): JobState[] => [
  { job: "stalled", last: null, active: null },
  { job: "periodicals", last: run(), active: null, ...periodicals },
  {
    job: "librarian",
    last: run({ job: "librarian", status: "failed", result: null, error: "no answer" }),
    active: null,
  },
];

describe("background jobs on the admin page (decision 370)", () => {
  it("says what each job's last run did, in words", () => {
    expect(describeResult("periodicals", { queued: 1, expired: 4 })).toBe(
      "1 source checked, 4 entries expired",
    );
    expect(describeResult("periodicals", { queued: 0, expired: 0 })).toBe("nothing was due");
  });

  it("lists the jobs with their last run, and runs one now", async () => {
    let list = states();
    const api = emptyApi();
    api.jobs = vi.fn(async () => ({ jobs: list }));
    api.runJob = vi.fn(async () => {
      const queued = run({ id: "r2", trigger: "admin", by: "David", status: "queued" });
      list = states({ active: queued });
      return queued;
    });
    render(<BackgroundJobs api={api} />);

    const periodicals = await screen.findByRole("listitem", { name: "Periodicals" });
    expect(within(periodicals).getByText(/on schedule: 3 sources checked\./)).toBeTruthy();
    const librarian = screen.getByRole("listitem", { name: "The Librarian" });
    expect(within(librarian).getByText(/^Failed .*: no answer\.$/)).toBeTruthy();
    expect(screen.getByText("Not run yet.")).toBeTruthy();

    fireEvent.click(within(periodicals).getByRole("button", { name: "Run now" }));
    expect(api.runJob).toHaveBeenCalledWith("periodicals");
    // While it is queued the button cannot start a second run.
    const button = await within(periodicals).findByRole("button", { name: "Queued…" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows why a run could not start", async () => {
    const api = emptyApi();
    api.jobs = vi.fn(async () => ({ jobs: states() }));
    api.runJob = vi.fn(async () => {
      throw new Error("a run is already under way");
    });
    render(<BackgroundJobs api={api} />);
    const periodicals = await screen.findByRole("listitem", { name: "Periodicals" });
    fireEvent.click(within(periodicals).getByRole("button", { name: "Run now" }));
    await waitFor(() =>
      expect(within(periodicals).getByRole("alert").textContent).toBe("a run is already under way"),
    );
  });
});
