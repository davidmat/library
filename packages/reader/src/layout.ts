/**
 * Where a span of a PDF's text model is drawn on its pages (DOM-free, so the API stores the same
 * rectangles the reader draws). Each layout span maps a run of the text model to a box; a span
 * covered in part gets the matching share of its box's width.
 */
import type { PageRect, PdfLayout } from "@library/schema";
import type { Position } from "./text";

export function rectsFor(layout: PdfLayout, position: Position): PageRect[] {
  const rects: PageRect[] = [];
  layout.pages.forEach((page, index) => {
    for (const span of page.spans) {
      const from = Math.max(position.start, span.o);
      const to = Math.min(position.end, span.o + span.l);
      if (to <= from) continue;
      const left = (from - span.o) / span.l;
      const right = (to - span.o) / span.l;
      const rect = {
        page: index,
        x: round(span.x + span.w * left),
        y: round(span.y),
        w: round(span.w * (right - left)),
        h: round(span.h),
      };
      // Runs on one line next to each other become one rectangle.
      const last = rects.at(-1);
      if (
        last &&
        last.page === rect.page &&
        Math.abs(last.y - rect.y) < rect.h / 2 &&
        Math.abs(last.x + last.w - rect.x) < rect.h
      ) {
        last.w = round(rect.x + rect.w - last.x);
        last.h = round(Math.max(last.h, rect.h));
      } else rects.push(rect);
    }
  });
  return rects;
}

function round(value: number): number {
  return Math.round(value * 100_000) / 100_000;
}
