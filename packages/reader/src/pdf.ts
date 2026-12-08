/**
 * The text layer of a PDF page: invisible text placed over the rendered page, so the owner can
 * select it. Each run is a leaf with its text-model offset (`data-o`, as in render.ts), so the
 * reader's own selection mapping (dom.ts) turns a selection into a highlight position.
 */
import type { PageRect, PdfLayout } from "@library/schema";

export { rectsFor } from "./layout";

export class PdfTextLayer {
  readonly element: HTMLElement;

  /**
   * `page` is the page's index in `layout` and `text` the content's text model (text.ts); the
   * layer fills its positioned parent.
   */
  constructor(
    doc: Document,
    layout: PdfLayout,
    readonly page: number,
    text: string,
  ) {
    this.element = doc.createElement("div");
    this.element.className = "pdf-text-layer";
    const spans = layout.pages[page]?.spans ?? [];
    for (const span of spans) {
      const el = doc.createElement("span");
      el.dataset.o = String(span.o);
      el.dataset.h = String(span.h);
      el.dataset.w = String(span.w);
      el.style.left = `${span.x * 100}%`;
      el.style.top = `${span.y * 100}%`;
      el.style.width = `${span.w * 100}%`;
      el.style.height = `${span.h * 100}%`;
      el.textContent = text.slice(span.o, span.o + span.l);
      this.element.appendChild(el);
    }
  }

  /**
   * Sizes the text to the page as drawn `height` pixels high: each run's type is its box's
   * height, stretched so the run is as wide as its box (selection then matches the drawn text).
   */
  fit(height: number, width: number): void {
    const doc = this.element.ownerDocument;
    const canvas = doc.createElement("canvas");
    const context = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;
    for (const el of Array.from(this.element.children) as HTMLElement[]) {
      const size = Number(el.dataset.h) * height;
      el.style.fontSize = `${size}px`;
      if (!context) continue;
      context.font = `${size}px sans-serif`;
      const measured = context.measureText(el.textContent ?? "").width;
      if (measured > 0) el.style.transform = `scaleX(${(Number(el.dataset.w) * width) / measured})`;
    }
  }
}

/** Draws highlight rectangles on one page's overlay. */
export function drawPageHighlights(
  overlay: HTMLElement,
  page: number,
  highlights: { id: string; rects: PageRect[]; hasNote?: boolean }[],
): void {
  const doc = overlay.ownerDocument;
  overlay.replaceChildren();
  for (const highlight of highlights)
    for (const rect of highlight.rects) {
      if (rect.page !== page) continue;
      const box = doc.createElement("div");
      box.className = `pdf-highlight${highlight.hasNote ? " has-note" : ""}`;
      box.dataset.highlight = highlight.id;
      box.style.left = `${rect.x * 100}%`;
      box.style.top = `${rect.y * 100}%`;
      box.style.width = `${rect.w * 100}%`;
      box.style.height = `${rect.h * 100}%`;
      overlay.appendChild(box);
    }
}
