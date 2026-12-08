import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { extract } from "../src/index";
import { blocksToMarkdown, markdownToBlocks } from "../src/markdown";
import { type PageScore, passes, scorePage } from "../src/scoring";

export const corpusDir = new URL("../../../corpus/", import.meta.url).pathname;
export const baselinePath = join(corpusDir, "baseline.json");

export function corpusPages(): string[] {
  return readdirSync(corpusDir)
    .filter((name) => statSync(join(corpusDir, name)).isDirectory())
    .sort();
}

export interface PageResult extends PageScore {
  slug: string;
  extractor: string;
  passed: boolean;
}

/** Extracts one saved page and scores it against its expected.md. Offline: no repair stage. */
export async function scoreCorpusPage(slug: string): Promise<PageResult> {
  const dir = join(corpusDir, slug);
  const meta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")) as { url: string };
  const html = readFileSync(join(dir, "source.html"), "utf8");
  const expected = markdownToBlocks(readFileSync(join(dir, "expected.md"), "utf8"));
  const result = await extract({ html, url: meta.url });
  const score = scorePage(expected, result.blocks);
  if (process.env.CORPUS_DUMP) {
    const { mkdirSync, writeFileSync } = await import("node:fs");
    mkdirSync(process.env.CORPUS_DUMP, { recursive: true });
    writeFileSync(join(process.env.CORPUS_DUMP, `${slug}.md`), blocksToMarkdown(result.blocks));
  }
  return {
    slug,
    extractor: `${result.extractor.name}@${result.extractor.version}`,
    passed: passes(score),
    ...score,
  };
}

/** Pages left out of the corpus-wide averages until the extractor passes them (decision 136). */
export function readPending(): string[] {
  const path = join(corpusDir, "pending.json");
  if (!existsSync(path)) return [];
  return (JSON.parse(readFileSync(path, "utf8")) as { pending: string[] }).pending;
}

export function readBaseline(): string[] {
  if (!existsSync(baselinePath)) return [];
  return (JSON.parse(readFileSync(baselinePath, "utf8")) as { passing: string[] }).passing;
}

export function averages(results: PageResult[]) {
  const mean = (pick: (r: PageResult) => number) =>
    results.reduce((sum, r) => sum + pick(r), 0) / Math.max(1, results.length);
  return {
    recall: mean((r) => r.recall),
    leakage: mean((r) => r.leakage),
    codeFidelity: mean((r) => r.codeFidelity),
    structure: mean((r) => r.structure),
  };
}
