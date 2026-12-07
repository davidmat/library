import { type Block, inlineText } from "@library/schema";

export function blockWords(blocks: Block[]): number {
  let words = 0;
  const count = (text: string) => {
    words += text.split(/\s+/).filter(Boolean).length;
  };
  const walk = (list: Block[]) => {
    for (const block of list) {
      if (block.type === "paragraph" || block.type === "heading") count(inlineText(block.content));
      else if (block.type === "code") count(block.text);
      else if (block.type === "math") count(block.latex);
      else if (block.type === "quote") walk(block.blocks);
      else if (block.type === "list") for (const item of block.items) walk(item);
      else if (block.type === "table")
        for (const row of block.rows) for (const cell of row.cells) count(inlineText(cell.content));
    }
  };
  walk(blocks);
  return words;
}

export function pageWords(document: Document): number {
  const body = document.body;
  if (!body) return 0;
  const clone = body.cloneNode(true) as Element;
  for (const el of Array.from(clone.querySelectorAll("script, style, noscript, template, svg")))
    el.remove();
  return (clone.textContent ?? "").split(/\s+/).filter(Boolean).length;
}

/** Minimum words for a result not to be thin. */
export const MIN_WORDS = 40;
/** A result holding less than this share of the page's words is thin. */
export const MIN_SHARE = 0.15;

/**
 * Quality of an extraction between 0 and 1, from how much of the page's text it kept.
 * A result is thin, and the next stage runs, when it has fewer than 40 words or less than 15%
 * of the page's words.
 */
export function assessQuality(blocks: Block[], words: number): { score: number; thin: boolean } {
  const kept = blockWords(blocks);
  const share = words ? kept / words : 0;
  const thin = kept < MIN_WORDS || share < MIN_SHARE;
  const score = Math.min(1, kept / Math.max(MIN_WORDS, words * 0.5));
  return { score: Math.round(score * 100) / 100, thin };
}
