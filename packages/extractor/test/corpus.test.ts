/**
 * The corpus suite from docs/test-corpus.md: CI fails when the corpus-wide average of any measure
 * misses its target, or when a page in corpus/baseline.json stops passing.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { TARGETS } from "../src/scoring";
import {
  averages,
  corpusPages,
  type PageResult,
  readBaseline,
  scoreCorpusPage,
} from "./corpus-pages";

const results: PageResult[] = [];

describe("extraction corpus", () => {
  beforeAll(async () => {
    for (const slug of corpusPages()) results.push(await scoreCorpusPage(slug));
  }, 600_000);

  it("has at least 40 pages", () => {
    expect(results.length).toBeGreaterThanOrEqual(40);
  });

  it("meets every corpus-wide target", () => {
    const avg = averages(results);
    expect(avg.recall).toBeGreaterThanOrEqual(TARGETS.recall);
    expect(avg.leakage).toBeLessThanOrEqual(TARGETS.leakage);
    expect(avg.codeFidelity).toBeGreaterThanOrEqual(TARGETS.codeFidelity);
    expect(avg.structure).toBeGreaterThanOrEqual(TARGETS.structure);
  });

  it("keeps every baseline page passing", () => {
    const baseline = readBaseline();
    expect(baseline.length).toBeGreaterThan(0);
    const regressed = baseline.filter((slug) => !results.find((r) => r.slug === slug)?.passed);
    expect(regressed).toEqual([]);
  });
});
