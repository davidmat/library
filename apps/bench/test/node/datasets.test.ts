import { WORKLOADS } from "@library/ai";
import { describe, expect, it } from "vitest";
import {
  buildDatasets,
  captionKeywords,
  missingDatasets,
  repairAnchors,
  spokenParagraphs,
} from "../../scripts/datasets";
import { MIN_CASES } from "../../src/cases";
import { hasScorer } from "../../src/scoring";

const built = buildDatasets();

describe("datasets (decision 334)", () => {
  it.each(WORKLOADS)("%s has a dataset of at least 20 cases and a scorer", (workload) => {
    expect(hasScorer(workload)).toBe(true);
    const set = (built as Record<string, { cases: { id: string }[]; version: string }>)[workload];
    expect(set, `no dataset for ${workload}`).toBeDefined();
    expect(set?.cases.length).toBeGreaterThanOrEqual(MIN_CASES);
    const ids = set?.cases.map((c) => c.id) ?? [];
    expect(new Set(ids).size).toBe(ids.length);
    expect(set?.version).toMatch(/^[0-9a-f]{12}$/);
  });

  it("names a workload added to WORKLOADS without a dataset", () => {
    const { summarise: _, ...rest } = built;
    expect(missingDatasets(rest)).toEqual(["summarise"]);
    expect(missingDatasets(built)).toEqual([]);
  });

  it("builds the same datasets twice (the version is stable)", () => {
    const again = buildDatasets();
    for (const workload of WORKLOADS)
      expect(again[workload as keyof typeof again].version).toBe(
        built[workload as keyof typeof built].version,
      );
  }, 60_000);

  it("repair keeps pages that fit one reply, sent as the extractor sends them (issue #78)", () => {
    for (const c of built.repair.cases) {
      expect(c.html).not.toMatch(/<(script|style|head)[\s>]/i);
      expect(c.anchors.length).toBeGreaterThanOrEqual(3);
    }
    expect(built.repair.cases.map((c) => c.id)).not.toContain("hn-dropbox-launch");
  });

  it("transcribe reads corpus paragraphs aloud in two languages and keeps the two recordings", () => {
    const spoken = built.transcribe.cases.filter((c) => c.kind === "spoken");
    expect(spoken.length).toBe(20);
    expect(new Set(spoken.map((c) => c.kind === "spoken" && c.language))).toEqual(
      new Set(["en", "es"]),
    );
    expect(built.transcribe.cases.filter((c) => c.kind === "recording")).toHaveLength(2);
  });

  it("describe uses raster figures with captions from several pages", () => {
    const pages = new Set(built.describe.cases.map((c) => c.page));
    expect(pages.size).toBeGreaterThanOrEqual(10);
    for (const c of built.describe.cases) {
      expect(c.imageUrl).toMatch(/^https:\/\/.+\.(png|jpe?g|webp)(\?.*)?$/i);
      expect(c.keywords.length).toBeGreaterThan(0);
    }
  });
});

describe("dataset helpers", () => {
  it("takes headings, the first paragraph and the first line of each code block as anchors", () => {
    const markdown = [
      "# Title here",
      "",
      "A first paragraph that is long enough to count as the opening of the page.",
      "",
      "A second paragraph that is also long enough but is not the opening one.",
      "",
      "## Usage",
      "",
      "```sh",
      "npm install something",
      "more lines",
      "```",
    ].join("\n");
    expect(repairAnchors(markdown)).toEqual([
      "Title here",
      "A first paragraph that is long enough to count as the openin",
      "Usage",
      "npm install something",
    ]);
  });

  it("keeps only plain prose paragraphs to read aloud", () => {
    const ok =
      "Spaced repetition is a learning technique in which reviews are spread over time. It works because each review comes just before the memory would otherwise fade, which makes the next review easier to remember again later.";
    expect(spokenParagraphs(`# Heading\n\n${ok}\n\n\`code\` here\n\nShort one.`)).toEqual([ok]);
    expect(spokenParagraphs(ok.replace("time.", "time (see below)."))).toEqual([]);
  });

  it("picks a caption's distinctive words", () => {
    expect(captionKeywords("The encoder-decoder model (Image source: Fig. 2 in Vaswani)")).toEqual([
      "encoder-decoder",
      "model",
    ]);
  });
});
