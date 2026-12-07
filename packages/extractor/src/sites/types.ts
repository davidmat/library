import type { Block } from "@library/schema";

/** A site-specific extractor. It runs first when it matches the URL (decision 60). */
export interface SiteExtractor {
  name: string;
  version: string;
  matches(url: URL): boolean;
  /** Returns blocks for the page, or null when the page is not one it understands. */
  extract(document: Document, url: URL): { blocks: Block[]; title?: string } | null;
}
