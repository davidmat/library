/**
 * The text of a live page and highlights on it. Highlights are found by their quote and context
 * ignoring whitespace (the page and the text model space passages differently), and drawn with the
 * CSS Custom Highlight API so the page's own markup is never changed (decision 121).
 */
import {
  anchorIgnoringWhitespace,
  CONTEXT_LENGTH,
  type Squeezed,
  squeeze,
} from "@library/reader/text";

export const HIGHLIGHT_NAME = "library-highlight";

const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "TEXTAREA", "SELECT", "OPTION"]);

export interface PageText {
  text: string;
  nodes: Text[];
  /** Where each node's text starts in `text`. */
  starts: number[];
  squeezed: Squeezed;
}

/** All text in `root` in document order, leaving out `exclude` (the extension's interface). */
export function readPageText(root: Node, exclude: Node | null): PageText {
  const nodes: Text[] = [];
  const starts: number[] = [];
  let text = "";
  const walker = root.ownerDocument?.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      for (let el = node.parentElement; el; el = el.parentElement) {
        if (SKIP.has(el.tagName)) return NodeFilter.FILTER_REJECT;
        if (exclude && el === exclude) return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let node = walker?.nextNode(); node; node = walker?.nextNode()) {
    const data = (node as Text).data;
    if (!data) continue;
    nodes.push(node as Text);
    starts.push(text.length);
    text += data;
  }
  return { text, nodes, starts, squeezed: squeeze(text) };
}

/** The node holding page-text offset `at`, and the offset in it. */
function pointAt(page: PageText, at: number, end: boolean): [Text, number] | null {
  let lo = 0;
  let hi = page.nodes.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    const start = page.starts[mid] as number;
    if (start < at || (!end && start === at)) lo = mid;
    else hi = mid - 1;
  }
  const node = page.nodes[lo];
  return node ? [node, at - (page.starts[lo] as number)] : null;
}

export function rangeFor(page: PageText, start: number, end: number): Range | null {
  const from = pointAt(page, start, false);
  const to = pointAt(page, end, true);
  if (!from || !to) return null;
  const range = new Range();
  range.setStart(from[0], from[1]);
  range.setEnd(to[0], to[1]);
  return range;
}

/** Index of the first text node at or after a DOM boundary point. */
function firstTextFrom(page: PageText, node: Node): number {
  let lo = 0;
  let hi = page.nodes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const candidate = page.nodes[mid] as Text;
    const before =
      candidate !== node &&
      !node.contains(candidate) &&
      (node.compareDocumentPosition(candidate) & Node.DOCUMENT_POSITION_PRECEDING) !== 0;
    if (before) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Page-text offset of a DOM boundary point. */
function offsetOf(page: PageText, container: Node, offset: number): number {
  if (container.nodeType === Node.TEXT_NODE) {
    const index = page.nodes.indexOf(container as Text);
    if (index >= 0) return (page.starts[index] as number) + offset;
  }
  const child = container.childNodes[offset];
  let index: number;
  if (child) index = firstTextFrom(page, child);
  else {
    // After the container's last child: the first text node after the container.
    index = firstTextFrom(page, container);
    while (index < page.nodes.length && container.contains(page.nodes[index] as Text)) index++;
  }
  return index < page.nodes.length ? (page.starts[index] as number) : page.text.length;
}

/** The quote and context of a selection on the page. */
export function selectorForRange(
  page: PageText,
  range: Range,
): { quote: string; prefix: string; suffix: string } | null {
  const start = offsetOf(page, range.startContainer, range.startOffset);
  const end = offsetOf(page, range.endContainer, range.endOffset);
  const quote = page.text.slice(start, end);
  if (!quote.trim()) return null;
  return {
    quote,
    prefix: page.text.slice(Math.max(0, start - CONTEXT_LENGTH), start),
    suffix: page.text.slice(end, end + CONTEXT_LENGTH),
  };
}

export interface Findable {
  id: string;
  quote: string;
  prefix: string;
  suffix: string;
}

/** Finds each highlight on the page; returns the ranges found and the highlights that were not. */
export function findOnPage<T extends Findable>(
  page: PageText,
  highlights: T[],
): { found: { highlight: T; range: Range }[]; lost: T[] } {
  const found: { highlight: T; range: Range }[] = [];
  const lost: T[] = [];
  for (const highlight of highlights) {
    const position = anchorIgnoringWhitespace(page.squeezed, { ...highlight, position: null });
    const range = position ? rangeFor(page, position.start, position.end) : null;
    if (range) found.push({ highlight, range });
    else lost.push(highlight);
  }
  return { found, lost };
}

/** Draws these ranges as the page's highlights, replacing any drawn before. */
export function paint(ranges: Range[]): void {
  if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
  CSS.highlights.set(HIGHLIGHT_NAME, new Highlight(...ranges));
}
