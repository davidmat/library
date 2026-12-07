import { describe, expect, it } from "vitest";
import { Health } from "./index";

describe("Health", () => {
  it("accepts a deployed commit", () => {
    expect(Health.parse({ status: "ok", commit: "abc1234", environment: "staging" })).toBeTruthy();
  });

  it("rejects an empty commit", () => {
    expect(() => Health.parse({ status: "ok", commit: "", environment: "staging" })).toThrow();
  });
});
