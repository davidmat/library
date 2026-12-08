/** Checks the corpus layout from docs/test-corpus.md. Scoring is in packages/extractor/test/corpus.test.ts. */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const corpus = new URL("../corpus/", import.meta.url).pathname;
const pages = readdirSync(corpus).filter((name) => statSync(join(corpus, name)).isDirectory());

describe("corpus", () => {
  it("has at least 150 pages", () => {
    expect(pages.length).toBeGreaterThanOrEqual(150);
  });

  describe.each(pages)("%s", (slug) => {
    const dir = join(corpus, slug);

    it("has the required files", () => {
      for (const file of ["source.html", "meta.json", "expected.md"]) {
        expect(existsSync(join(dir, file)), file).toBe(true);
        expect(statSync(join(dir, file)).size, file).toBeGreaterThan(0);
      }
    });

    it("has complete metadata", () => {
      const meta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8"));
      expect(new URL(meta.url).protocol).toBe("https:");
      expect(Number.isNaN(Date.parse(meta.capturedAt))).toBe(false);
      expect(["client", "server"]).toContain(meta.captureMethod);
      expect(typeof meta.category).toBe("string");
    });

    it("holds no signed-in session data", () => {
      // Pages captured in a signed-in browser must be scrubbed before they are committed.
      const html = readFileSync(join(dir, "source.html"), "utf8");
      for (const pattern of [
        /"userEmail"/,
        /csrf_tokens/,
        /name="authenticity_token"/,
        /<meta name="user-login"/,
        /uploadToken/,
        /data-session-id=/,
      ]) {
        expect(html, String(pattern)).not.toMatch(pattern);
      }
    });

    it("uses a lowercase slug", () => {
      expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    });
  });
});
