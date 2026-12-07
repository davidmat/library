import type { Block } from "@library/schema";
import { leaves, ReaderView } from "../src/index";

export function mount(blocks: Block[], options: ConstructorParameters<typeof ReaderView>[2] = {}) {
  const root = document.createElement("div");
  document.body.replaceChildren(root);
  return new ReaderView(root, blocks, options);
}

function textNodes(root: HTMLElement): Text[] {
  const out: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) out.push(node as Text);
  return out;
}

/** The DOM point at a character offset of the root's concatenated text nodes. */
function pointAt(root: HTMLElement, offset: number, preferNext: boolean): [Text, number] {
  let pos = 0;
  const nodes = textNodes(root);
  for (const node of nodes) {
    const end = pos + node.data.length;
    if (offset < end || (offset === end && !preferNext)) return [node, offset - pos];
    pos = end;
  }
  const last = nodes.at(-1) as Text;
  return [last, last.data.length];
}

/** The text node and offset where `needle` starts in the root's text, searching from `from`. */
export function findText(root: HTMLElement, needle: string, from = 0): [Text, number] {
  const all = textNodes(root)
    .map((node) => node.data)
    .join("");
  const at = all.indexOf(needle, from);
  if (at === -1) throw new Error(`text not found: ${JSON.stringify(needle)}`);
  return pointAt(root, at, true);
}

/** A DOM range from the start of `from` to the end of the next `to`, as a reader's drag makes. */
export function rangeBetween(root: HTMLElement, from: string, to: string): Range {
  const all = textNodes(root)
    .map((node) => node.data)
    .join("");
  const start = all.indexOf(from);
  const end = all.indexOf(to, start) + to.length;
  if (start === -1 || end < start + to.length) throw new Error("text not found");
  const range = document.createRange();
  range.setStart(...pointAt(root, start, true));
  range.setEnd(...pointAt(root, end, false));
  return range;
}

export function select(range: Range) {
  const selection = document.getSelection() as Selection;
  selection.removeAllRanges();
  selection.addRange(range);
}

/** Model text a leaf shows: its text nodes in order, with atoms as their model slice. */
export function leafModelText(leaf: HTMLElement, text: string): string {
  let out = "";
  let pos = Number(leaf.dataset.o);
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += (node as Text).data;
      pos += (node as Text).data.length;
      return;
    }
    const el = node as HTMLElement;
    if (el.dataset?.l !== undefined) {
      const n = Number(el.dataset.l);
      out += text.slice(pos, pos + n);
      pos += n;
      return;
    }
    for (const child of Array.from(node.childNodes)) walk(child);
  };
  if ((leaf as HTMLElement).dataset.l !== undefined) walk(leaf);
  else for (const child of Array.from(leaf.childNodes)) walk(child);
  return out;
}

export { leaves };
