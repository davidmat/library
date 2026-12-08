/**
 * EPUB extraction (docs/architecture.md, "Media": convert to canonical content blocks). The book's
 * chapters are read in spine order and converted with the same HTML-to-blocks conversion as web
 * pages, so the book reflows in the normal reading view. Images are left out in version one
 * (decision 141); links inside the book are kept as text.
 */
import type { Block, Inline } from "@library/schema";
import { strFromU8, unzipSync } from "fflate";
import { DOMParser } from "linkedom";
import { htmlToBlocks } from "./blocks";
import { parseDocument } from "./dom";

export const EPUB_EXTRACTOR = { name: "epub", version: "1" } as const;

export interface EpubExtraction {
  blocks: Block[];
  title: string | null;
  author: string | null;
  language: string | null;
}

function parseXml(text: string): Document {
  return new DOMParser().parseFromString(text, "text/xml") as unknown as Document;
}

/** Elements by local name, whatever namespace prefix the book uses (`dc:title`, `opf:item`). */
function byLocalName(root: Document | Element, name: string): Element[] {
  return Array.from(root.querySelectorAll("*")).filter(
    (el) => (el.localName ?? el.tagName).replace(/^.*:/, "").toLowerCase() === name,
  );
}

function resolvePath(base: string, href: string): string {
  const parts = base.split("/").slice(0, -1);
  for (const part of decodeURIComponent(href.split("#")[0] ?? "").split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

/** Drops image blocks and links that point inside the book. */
function clean(blocks: Block[]): Block[] {
  const inlines = (content: Inline[]): Inline[] =>
    content.map((inline) => {
      if (!("text" in inline) || !inline.href || /^https?:/i.test(inline.href)) return inline;
      const { href: _href, ...rest } = inline;
      return rest;
    });
  return blocks.flatMap((block): Block[] => {
    switch (block.type) {
      case "image":
        return block.caption?.length
          ? [{ type: "paragraph", content: inlines(block.caption) }]
          : [];
      case "paragraph":
      case "heading":
        return [{ ...block, content: inlines(block.content) }];
      case "list":
        return [{ ...block, items: block.items.map(clean) }];
      case "quote":
        return [{ ...block, blocks: clean(block.blocks) }];
      case "table":
        return [
          {
            ...block,
            rows: block.rows.map((row) => ({
              cells: row.cells.map((cell) => ({ ...cell, content: inlines(cell.content) })),
            })),
          },
        ];
      default:
        return [block];
    }
  });
}

export function extractEpub(data: Uint8Array): EpubExtraction {
  const files = unzipSync(data);
  const read = (path: string): string => {
    const file = files[path];
    if (!file) throw new Error(`the EPUB has no ${path}`);
    return strFromU8(file);
  };
  const container = parseXml(read("META-INF/container.xml"));
  const opfPath = byLocalName(container, "rootfile")[0]?.getAttribute("full-path");
  if (!opfPath) throw new Error("the EPUB names no package document");
  const opf = parseXml(read(opfPath));
  const text = (name: string) => byLocalName(opf, name)[0]?.textContent?.trim() || null;

  const manifest = new Map<string, { href: string; type: string }>();
  for (const item of byLocalName(opf, "item")) {
    const id = item.getAttribute("id");
    const href = item.getAttribute("href");
    if (id && href)
      manifest.set(id, {
        href: resolvePath(opfPath, href),
        type: item.getAttribute("media-type") ?? "",
      });
  }
  const blocks: Block[] = [];
  for (const ref of byLocalName(opf, "itemref")) {
    if (ref.getAttribute("linear") === "no") continue;
    const entry = manifest.get(ref.getAttribute("idref") ?? "");
    if (!entry || !/html/.test(entry.type) || !files[entry.href]) continue;
    const document = parseDocument(read(entry.href));
    if (!document.body) continue;
    blocks.push(...clean(htmlToBlocks(document.body)));
  }
  return {
    blocks,
    title: text("title"),
    author: text("creator"),
    language: text("language"),
  };
}
