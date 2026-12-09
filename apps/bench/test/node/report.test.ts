import { describe, expect, it, vi } from "vitest";
import { instanceState, type WaitDeps, waitForRun } from "../../scripts/report.ts";
import { BENCH_AGENT, fetchBytes } from "../../src/media.ts";

type Instance = ReturnType<WaitDeps["describe"]>;

/** A wait whose reads and instance answers come from lists, one per call, the last repeating. */
function waiting(
  reads: (Record<string, string | number | null> | undefined)[],
  states: Instance[],
) {
  let clock = 0;
  const deps: WaitDeps = {
    read: vi.fn(() => (reads.length > 1 ? reads.shift() : reads[0])),
    describe: vi.fn(() => (states.length > 1 ? (states.shift() ?? null) : (states[0] ?? null))),
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    log: () => {},
  };
  return deps;
}

describe("waiting for a bench run (issue #141)", () => {
  it("reads a Workflow instance's status and error, wrapped or not", () => {
    expect(
      instanceState({
        result: { status: "errored", error: { name: "Error", message: "request without typed" } },
      }),
    ).toEqual({ status: "errored", error: "Error: request without typed" });
    expect(instanceState({ status: "running", error: null })).toEqual({
      status: "running",
      error: null,
    });
    expect(instanceState("not json")).toBeNull();
  });

  it("fails at once, with the Workflow's error, when the instance ended without the run", async () => {
    const deps = waiting([undefined], [{ status: "errored", error: "Error: bad input" }]);
    await expect(waitForRun("r1", 10 * 60_000, deps)).rejects.toThrow(
      "no run r1: its Workflow ended errored before the run started (Error: bad input)",
    );
  });

  it("keeps waiting while the instance runs or Wrangler cannot say, then returns the run", async () => {
    const done = { status: "done", cases_done: 20, cases_total: 20 };
    const deps = waiting(
      [...Array.from({ length: 12 }, () => undefined), done],
      [{ status: "queued", error: null }, null, { status: "running", error: null }],
    );
    await expect(waitForRun("r2", 10 * 60_000, deps)).resolves.toEqual(done);
    // Wrangler is asked every fourth poll, not on every one.
    expect(deps.describe).toHaveBeenCalledTimes(3);
  });

  it("reports a short run written and finished between the two reads", async () => {
    const done = { status: "done", cases_done: 1, cases_total: 1 };
    const deps = waiting([undefined, done], [{ status: "complete", error: null }]);
    await expect(waitForRun("r3", 10 * 60_000, deps)).resolves.toEqual(done);
  });

  it("gives up when the time is up and the run never appeared", async () => {
    const deps = waiting([undefined], [{ status: "running", error: null }]);
    await expect(waitForRun("r4", 60_000, deps)).resolves.toBeUndefined();
  });
});

describe("fetching a case's media", () => {
  it("sends the bench's own User-Agent", async () => {
    const fetch = vi.fn(
      async (_url: string, _init?: RequestInit) => new Response(new Uint8Array([1, 2, 3])),
    );
    vi.stubGlobal("fetch", fetch);
    try {
      const { bytes } = await fetchBytes("https://upload.wikimedia.org/a.png", 1000, "image");
      expect(bytes.byteLength).toBe(3);
      const init = fetch.mock.calls[0]?.[1] as RequestInit;
      expect(new Headers(init.headers).get("User-Agent")).toBe(BENCH_AGENT);
      expect(BENCH_AGENT).not.toMatch(/@/);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
