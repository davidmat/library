import { describe, expect, it } from "vitest";
import { markdownToBlocks } from "../src/markdown";
import { scorePage } from "../src/scoring";

describe("markdownToBlocks", () => {
  it("keeps the text and target of reference-style links", () => {
    expect(
      markdownToBlocks(
        "Read [the guide][g] and [this][missing].\n\n[g]: https://example.com/guide",
      ),
    ).toEqual([
      {
        type: "paragraph",
        content: [
          { text: "Read " },
          { text: "the guide", href: "https://example.com/guide" },
          { text: " and [this][missing]." },
        ],
      },
    ]);
  });
});

describe("scorePage", () => {
  it("does not count a repeated fragment more than once towards a split block", () => {
    const expected = markdownToBlocks(
      "The quick brown fox jumps over the lazy dog while the slow green turtle naps under an old oak tree.",
    );
    const repeated = Array.from({ length: 5 }, () => ({
      type: "paragraph" as const,
      content: [{ text: "The quick brown fox jumps" }],
    }));
    expect(scorePage(expected, repeated).recall).toBe(0);
  });
});
