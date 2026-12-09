/**
 * EPUB extraction (docs/architecture.md, "Media": convert to canonical content blocks). The book's
 * chapters are read in spine order and converted with the same HTML-to-blocks conversion as web
 * pages, so the book reflows in the normal reading view. Images are kept (decision 217): each is
 * returned with its bytes, and its block points to it as `epub-image:<name>` until the API stores
 * it. Links inside the book are kept as text.
 */
import type { Block, Inline } from "@library/schema";
import { strFromU8, unzipSync } from "fflate";
import { DOMParser } from "linkedom";
import { htmlToBlocks } from "./blocks";
import { parseDocument } from "./dom";

export const EPUB_EXTRACTOR = { name: "epub", version: "2" } as const;

/** How an image block of a book names one of its images until the API stores them. */
export const EPUB_IMAGE_PREFIX = "epub-image:";

/** An image of the book that its content shows. */
export interface EpubImage {
  /** A file name, unique in the book: what `epub-image:<name>` names. */
  name: string;
  mediaType: string;
  data: Uint8Array;
}

const IMAGE_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  avif: "image/avif",
};

export interface EpubExtraction {
  blocks: Block[];
  images: EpubImage[];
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

/**
 * The book's files as addresses, so the HTML converter resolves relative image sources and links;
 * an address under it is a file inside the book.
 */
const BOOK = "https://book.epub.invalid/";

function resolvePath(base: string, href: string): string {
  const parts = base.split("/").slice(0, -1);
  for (const part of decodeURIComponent(href.split("#")[0] ?? "").split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

/** Joins neighbouring runs of text with the same marks and link (left apart by a dropped link). */
function merge(content: Inline[]): Inline[] {
  const out: Inline[] = [];
  for (const inline of content) {
    const last = out.at(-1);
    if (
      last &&
      "text" in last &&
      "text" in inline &&
      last.href === inline.href &&
      (last.marks ?? []).join() === (inline.marks ?? []).join()
    )
      out[out.length - 1] = { ...last, text: last.text + inline.text };
    else out.push(inline);
  }
  return out;
}

/**
 * Points image blocks at the book's images (`image` gives the new address of an image file, or
 * null for one that is not in the book) and drops links that point inside the book.
 */
function clean(blocks: Block[], image: (src: string) => string | null): Block[] {
  const inlines = (content: Inline[]): Inline[] =>
    merge(
      content.map((inline) => {
        if (
          !("text" in inline) ||
          !inline.href ||
          (/^https?:/i.test(inline.href) && !inline.href.startsWith(BOOK))
        )
          return inline;
        const { href: _href, ...rest } = inline;
        return rest;
      }),
    );
  return blocks.flatMap((block): Block[] => {
    switch (block.type) {
      case "image": {
        const src = block.src.startsWith(BOOK)
          ? image(bookPath(block.src))
          : /^https?:/i.test(block.src)
            ? block.src
            : null;
        if (src) return [{ ...block, src }];
        return block.caption?.length
          ? [{ type: "paragraph", content: inlines(block.caption) }]
          : [];
      }
      case "paragraph":
      case "heading":
        return [{ ...block, content: inlines(block.content) }];
      case "list":
        return [{ ...block, items: block.items.map((item) => clean(item, image)) }];
      case "quote":
        return [{ ...block, blocks: clean(block.blocks, image) }];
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
  const images = new Map<string, EpubImage>();
  /** An image file of the book by its path: kept once, under a name unique in the book. */
  const imageAt = (path: string): string | null => {
    const data = files[path];
    const declared = [...manifest.values()].find((m) => m.href === path)?.type;
    const extension = path.split(".").pop()?.toLowerCase() ?? "";
    const mediaType = declared?.startsWith("image/") ? declared : IMAGE_TYPES[extension];
    if (!data || !mediaType) return null;
    let image = images.get(path);
    if (!image) {
      const base = (path.split("/").pop() ?? "image").replace(/[^A-Za-z0-9._-]+/g, "-");
      image = { name: `${images.size + 1}-${base}`, mediaType, data };
      images.set(path, image);
    }
    return `${EPUB_IMAGE_PREFIX}${image.name}`;
  };
  for (const ref of byLocalName(opf, "itemref")) {
    if (ref.getAttribute("linear") === "no") continue;
    const entry = manifest.get(ref.getAttribute("idref") ?? "");
    if (!entry || !/html/.test(entry.type) || !files[entry.href]) continue;
    const document = parseDocument(read(entry.href));
    if (!document.body) continue;
    blocks.push(...clean(htmlToBlocks(document.body, { baseUrl: BOOK + entry.href }), imageAt));
  }
  return {
    blocks,
    images: [...images.values()],
    title: text("title"),
    author: text("creator"),
    language: text("language"),
  };
}

/** The archive path of an address inside the book; a bad escape is kept as written (then not found). */
function bookPath(src: string): string {
  const path = new URL(src).pathname.slice(1);
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}
