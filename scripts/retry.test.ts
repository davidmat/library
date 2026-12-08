import { describe, expect, it } from "vitest";
import { ATTEMPTS, isTransient, retry } from "./retry.ts";

function runs(...results: { code: number; output: string }[]) {
  const calls: string[][] = [];
  const impl = async (command: string, args: string[]) => {
    calls.push([command, ...args]);
    const result = results.shift();
    if (!result) throw new Error("ran more often than expected");
    return result;
  };
  return { impl, calls };
}

const noSleep = async () => {};
const quiet = () => {};

describe("isTransient", () => {
  it("recognises Cloudflare's unknown-error code and server errors", () => {
    expect(
      isTransient(
        "✘ [ERROR] A request to the Cloudflare API failed. An unknown error [code: 10013]",
      ),
    ).toBe(true);
    expect(isTransient("received a 503 Service Unavailable from the API")).toBe(true);
    expect(isTransient("TypeError: fetch failed")).toBe(true);
    expect(isTransient("Error: read ECONNRESET")).toBe(true);
  });

  it("does not retry config errors or failed migrations", () => {
    expect(isTransient("✘ [ERROR] Processing wrangler.jsonc configuration: bad binding")).toBe(
      false,
    );
    expect(isTransient("✘ [ERROR] Migration 0014_x.sql failed: no such table: items")).toBe(false);
    expect(isTransient("Authentication error [code: 10000]")).toBe(false);
  });
});

describe("retry", () => {
  it("runs once when the command succeeds", async () => {
    const { impl, calls } = runs({ code: 0, output: "Deployed" });
    expect(await retry("wrangler", ["deploy"], impl, noSleep, quiet)).toBe(0);
    expect(calls).toEqual([["wrangler", "deploy"]]);
  });

  it("runs again after a transient failure", async () => {
    const { impl, calls } = runs(
      { code: 1, output: "An unknown error has occurred [code: 10013]" },
      { code: 0, output: "Deployed" },
    );
    const delays: number[] = [];
    const sleep = async (ms: number) => {
      delays.push(ms);
    };
    expect(await retry("wrangler", ["deploy"], impl, sleep, quiet)).toBe(0);
    expect(calls).toHaveLength(2);
    expect(delays).toEqual([15_000]);
  });

  it("stops at once on any other failure", async () => {
    const { impl, calls } = runs({ code: 1, output: "Processing wrangler.jsonc: bad binding" });
    expect(await retry("wrangler", ["deploy"], impl, noSleep, quiet)).toBe(1);
    expect(calls).toHaveLength(1);
  });

  it("gives up after the last attempt and returns its exit code", async () => {
    const transient = { code: 2, output: "[code: 10013]" };
    const { impl, calls } = runs(...Array.from({ length: ATTEMPTS }, () => ({ ...transient })));
    expect(await retry("wrangler", ["deploy"], impl, noSleep, quiet)).toBe(2);
    expect(calls).toHaveLength(ATTEMPTS);
  });
});
