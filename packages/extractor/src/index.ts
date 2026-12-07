import { type Block, type ExtractorInfo, inlineText } from "@library/schema";
import { Readability } from "@mozilla/readability";
import Defuddle from "defuddle";
import { codeLanguage, codeText, htmlToBlocks } from "./blocks";
import { parseDocument, parseFragment, prepareForExtraction } from "./dom";
import { markdownToBlocks } from "./markdown";
import { assessQuality, pageWords } from "./quality";
import { siteExtractors } from "./sites";

export { codeLanguage, codeText, htmlToBlocks } from "./blocks";
export { flattenShadowRoots, parseDocument, parseFragment } from "./dom";
export { blocksToMarkdown, markdownToBlocks } from "./markdown";
export { assessQuality, blockWords } from "./quality";
export { siteExtractors } from "./sites";
export type { SiteExtractor } from "./sites/types";

/** Installed versions, recorded with every extraction. A test keeps them in step with package.json. */
export const DEFUDDLE_VERSION = "0.19.13";
export const READABILITY_VERSION = "0.6.0";
/** Version of the block conversion and model repair prompt in this package. */
export const EXTRACTOR_VERSION = "1";

/** The stages, in the order they run (docs/architecture.md, "Capture and ingestion flow"). */
export const STAGES = ["site", "defuddle", "readability", "repair"] as const;
export type Stage = (typeof STAGES)[number];

/** Converts raw page HTML to Markdown with a model. Supplied by the caller (the `repair` workload). */
export type Repair = (input: { html: string; url: string }) => Promise<string>;

export interface ExtractInput {
  html: string;
  url: string;
  /** Model repair, used only when every other stage produced a thin result. */
  repair?: Repair;
  /** Limits which stages may run (for tests). */
  stages?: readonly Stage[];
}

export interface StageOutcome {
  stage: Stage;
  extractor?: ExtractorInfo;
  outcome: "skipped" | "no-match" | "thin" | "accepted" | "failed";
  quality?: number;
  error?: string;
}

export interface Extraction {
  blocks: Block[];
  title: string | null;
  author: string | null;
  language: string | null;
  extractor: ExtractorInfo;
  quality: number;
  /** What each stage did, in order. */
  trace: StageOutcome[];
}

interface Candidate {
  blocks: Block[];
  title: string | null;
  extractor: ExtractorInfo;
  quality: number;
}

/**
 * Runs the extraction chain: a site-specific extractor if one matches, then Defuddle, then
 * Readability if the result is thin, then model repair if both fail the quality check.
 */
export async function extract(input: ExtractInput): Promise<Extraction> {
  const url = new URL(input.url);
  const allowed = new Set(input.stages ?? STAGES);
  const trace: StageOutcome[] = [];
  const meta = metadata(input.html, input.url);
  const words = pageWords(parseDocument(input.html));
  let best: Candidate | null = null;

  const consider = (
    stage: Stage,
    extractor: ExtractorInfo,
    blocks: Block[],
    title: string | null,
  ) => {
    const quality = assessQuality(blocks, words);
    const candidate = { blocks, title, extractor, quality: quality.score };
    if (!best || candidate.quality > best.quality) best = candidate;
    trace.push({
      stage,
      extractor,
      outcome: quality.thin ? "thin" : "accepted",
      quality: quality.score,
    });
    return !quality.thin;
  };

  const finish = (candidate: Candidate): Extraction => ({
    blocks: ensureTitle(candidate.blocks, meta.heading),
    title: candidate.title ?? meta.heading ?? meta.title,
    author: meta.author,
    language: meta.language,
    extractor: candidate.extractor,
    quality: candidate.quality,
    trace,
  });

  // 1. Site-specific extractor.
  if (allowed.has("site")) {
    const site = siteExtractors.find((candidate) => candidate.matches(url));
    if (!site) trace.push({ stage: "site", outcome: "no-match" });
    else {
      const info = { name: site.name, version: site.version };
      try {
        const result = site.extract(parseDocument(input.html), url);
        if (!result) trace.push({ stage: "site", extractor: info, outcome: "no-match" });
        else if (consider("site", info, result.blocks, result.title ?? null) && best)
          return finish(best);
      } catch (error) {
        trace.push({ stage: "site", extractor: info, outcome: "failed", error: String(error) });
      }
    }
  } else trace.push({ stage: "site", outcome: "skipped" });

  // 2. Defuddle.
  if (allowed.has("defuddle")) {
    const info = { name: "defuddle", version: DEFUDDLE_VERSION };
    try {
      const page = parseDocument(input.html);
      prepareForExtraction(page);
      const result = new Defuddle(page, {
        url: input.url,
        useAsync: false,
      }).parse();
      const blocks = withSourceCode(
        htmlToBlocks(parseFragment(result.content), { baseUrl: input.url }),
        input.html,
      );
      if (consider("defuddle", info, blocks, result.title || null) && best) return finish(best);
    } catch (error) {
      trace.push({ stage: "defuddle", extractor: info, outcome: "failed", error: String(error) });
    }
  } else trace.push({ stage: "defuddle", outcome: "skipped" });

  // 3. Readability, because the result so far is thin.
  if (allowed.has("readability")) {
    const info = { name: "readability", version: READABILITY_VERSION };
    try {
      const page = parseDocument(input.html);
      prepareForExtraction(page);
      const article = new Readability<Node>(page, {
        serializer: (node) => node,
      }).parse();
      const content = article?.content;
      if (!content) trace.push({ stage: "readability", extractor: info, outcome: "failed" });
      else {
        const blocks = htmlToBlocks(content as Element, { baseUrl: input.url });
        if (consider("readability", info, blocks, article.title ?? null) && best)
          return finish(best);
      }
    } catch (error) {
      trace.push({
        stage: "readability",
        extractor: info,
        outcome: "failed",
        error: String(error),
      });
    }
  } else trace.push({ stage: "readability", outcome: "skipped" });

  // 4. Model repair, because both generic extractors failed the quality check.
  if (allowed.has("repair") && input.repair) {
    const info = { name: "model-repair", version: EXTRACTOR_VERSION };
    try {
      const markdown = await input.repair({ html: repairInput(input.html), url: input.url });
      const blocks = markdownToBlocks(markdown);
      if (consider("repair", info, blocks, null) && best) return finish(best);
    } catch (error) {
      trace.push({ stage: "repair", extractor: info, outcome: "failed", error: String(error) });
    }
  } else trace.push({ stage: "repair", outcome: "skipped" });

  // Every stage was thin: keep the best result so the item stays usable.
  const fallback: Candidate = best ?? {
    blocks: [],
    title: null,
    extractor: { name: "none", version: EXTRACTOR_VERSION },
    quality: 0,
  };
  return finish(fallback);
}

/**
 * Defuddle re-derives code languages (sometimes wrongly: Go labelled "markdown") and trims code
 * text, which loses the first line's indentation. The page's own code block wins when its text
 * matches.
 */
function withSourceCode(blocks: Block[], html: string): Block[] {
  const source = new Map<string, { text: string; language: string | null }>();
  const page = parseDocument(html);
  prepareForExtraction(page);
  for (const pre of Array.from(page.querySelectorAll("pre"))) {
    const text = codeText(pre);
    source.set(codeKey(text), { text, language: codeLanguage(pre) });
  }
  const visit = (list: Block[]): Block[] =>
    list.map((block) => {
      if (block.type === "code") {
        const original = source.get(codeKey(block.text));
        return original
          ? { ...block, text: original.text, language: original.language ?? block.language }
          : block;
      }
      if (block.type === "list") return { ...block, items: block.items.map(visit) };
      if (block.type === "quote") return { ...block, blocks: visit(block.blocks) };
      return block;
    });
  return visit(blocks);
}

/** Code compared without whitespace, since extractors only ever change whitespace in code. */
function codeKey(text: string): string {
  return text.replace(/\s+/g, "");
}

/** The page's own metadata, independent of which extractor wins. */
function metadata(html: string, url: string) {
  const document = parseDocument(html);
  const pageTitle = (document.querySelector("title")?.textContent ?? "")
    .replace(/\s+/g, " ")
    .trim();
  // The visible article title: the first <h1> whose text the document title contains.
  const heading =
    Array.from(document.querySelectorAll("h1"))
      .map((h1) => (h1.textContent ?? "").replace(/\s+/g, " ").trim())
      .filter((text) => text.length > 0 && pageTitle.toLowerCase().includes(text.toLowerCase()))
      .sort((a, b) => b.length - a.length)[0] ??
    // Some pages show their title as an image: its alt text is the title.
    Array.from(document.querySelectorAll("img[alt]"))
      .map((img) => (img.getAttribute("alt") ?? "").trim())
      .find((alt) => alt.length > 0 && alt.toLowerCase() === pageTitle.toLowerCase()) ??
    null;
  try {
    const result = new Defuddle(document, { url, useAsync: false }).parse();
    return {
      heading,
      title: result.title || null,
      author: result.author || null,
      language: result.language || null,
    };
  } catch {
    return { heading, title: pageTitle || null, author: null, language: null };
  }
}

/**
 * Canonical content starts with the article's title as a heading. Defuddle removes a first heading
 * that repeats the title, and some pages show the title only in <title>, so it is put back here.
 */
function ensureTitle(blocks: Block[], title: string | null): Block[] {
  if (!title) return blocks;
  const first = blocks.find((block) => block.type === "heading");
  const same = (text: string) =>
    text.trim().replace(/\s+/g, " ").toLowerCase() ===
    title.trim().replace(/\s+/g, " ").toLowerCase();
  if (first?.type === "heading" && same(inlineText(first.content))) return blocks;
  return [{ type: "heading", level: 1, content: [{ text: title }] }, ...blocks];
}

/** Strips scripts, styles and attributes so the page fits the repair model's input. */
export function repairInput(html: string, limit = 200_000): string {
  const document = parseDocument(html);
  for (const el of Array.from(
    document.querySelectorAll("script, style, noscript, svg, link, meta, iframe"),
  ))
    el.remove();
  for (const el of Array.from(document.querySelectorAll("*")))
    for (const attr of Array.from(el.attributes))
      if (!["href", "src", "alt", "class", "lang"].includes(attr.name))
        el.removeAttribute(attr.name);
  const body = document.body?.innerHTML ?? html;
  return body.replace(/\s+/g, " ").slice(0, limit);
}

/** The system prompt for the `repair` workload. */
export const REPAIR_PROMPT = [
  "Convert the main content of this web page to clean Markdown.",
  "Keep the article's text, headings, lists, tables, quotes, math (as $...$ and $$...$$) and",
  "code blocks exactly, with their language label. Leave out navigation, ads, comments, related",
  "links, cookie banners and footers. Do not summarise, translate or add anything.",
  "Reply with the Markdown only.",
].join(" ");
