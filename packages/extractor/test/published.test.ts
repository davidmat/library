/**
 * Milestone 17 (decision 327): the day a page says it was published, so the Encyclopedia can date
 * what each source says.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dayOf, extract } from "../src/index";

describe("the day a page was published", () => {
  it("reads a date or a time as its day, and refuses impossible ones", () => {
    const today = Date.UTC(2026, 11, 9);
    expect(dayOf("2020-09-28T13:00:00.000Z", today)).toBe("2020-09-28");
    expect(dayOf("2025-03-02", today)).toBe("2025-03-02");
    expect(dayOf("March 2, 2025 12:00 UTC", today)).toBe("2025-03-02");
    expect(dayOf("", today)).toBeNull();
    expect(dayOf("sometime last year", today)).toBeNull();
    expect(dayOf("1850-01-01", today)).toBeNull();
    expect(dayOf("2027-06-01", today)).toBeNull();
    expect(dayOf("2025-02-30", today)).toBeNull();
    expect(dayOf("2025-13-01", today)).toBeNull();
    expect(dayOf("2025-02-30T10:00:00Z", today)).toBeNull();
    expect(dayOf("2024-02-29", today)).toBe("2024-02-29");
    // The author's own day, not the day in UTC.
    expect(dayOf("2025-03-02T23:00:00-08:00", today)).toBe("2025-03-02");
    expect(dayOf("2025-03-02T01:00:00+09:00", today)).toBe("2025-03-02");
  });

  it("takes it from the page's metadata", async () => {
    const html = readFileSync(
      new URL("../../../corpus/cloudflare-blog-durable-objects/source.html", import.meta.url),
      "utf8",
    );
    const result = await extract({
      html,
      url: "https://blog.cloudflare.com/introducing-workers-durable-objects/",
    });
    expect(result.published).toBe("2020-09-28");
    // A whole corpus page, extracted cold, takes several seconds on a busy CI runner.
  }, 30_000);

  it("is null when the page gives none", async () => {
    const result = await extract({
      html: `<html><head><title>Undated</title></head><body><h1>Undated</h1>${"<p>Plain words about saving pages and reading them later, again and again.</p>".repeat(12)}</body></html>`,
      url: "https://example.com/undated",
    });
    expect(result.published).toBeNull();
  });
});
