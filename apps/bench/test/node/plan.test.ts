import { describe, expect, it } from "vitest";
import { parseTyped } from "../../src/plan";

describe("typed-in models", () => {
  it("reads one model and price a line, and takes a request without any", () => {
    expect(parseTyped("provider/model 0.5 3")).toEqual({
      models: [{ model: "provider/model", price: { input: 0.5, output: 3 } }],
      errors: [],
    });
    // A run started from Actions may leave `typed` out (it failed the plan step on 09/12).
    expect(parseTyped(undefined)).toEqual({ models: [], errors: [] });
  });
});
