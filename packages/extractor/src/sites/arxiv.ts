import type { Block } from "@library/schema";
import { htmlToBlocks, inlineContent } from "../blocks";
import type { SiteExtractor } from "./types";

/** An arXiv abstract page: title, authors and abstract, without their "Title:" style labels. */
export const arxiv: SiteExtractor = {
  name: "site-arxiv",
  version: "1",
  matches: (url) => /(^|\.)arxiv\.org$/.test(url.hostname) && url.pathname.startsWith("/abs/"),
  extract(document, url) {
    const abs = document.querySelector("#abs");
    if (!abs) return null;
    for (const label of Array.from(abs.querySelectorAll(".descriptor"))) label.remove();
    const titleEl = abs.querySelector("h1.title");
    const title = titleEl?.textContent?.replace(/\s+/g, " ").trim();
    if (!title) return null;
    const blocks: Block[] = [{ type: "heading", level: 1, content: [{ text: title }] }];
    const authors = abs.querySelector(".authors");
    if (authors)
      blocks.push({ type: "paragraph", content: inlineContent(authors, url.toString()) });
    const abstract = abs.querySelector("blockquote.abstract");
    if (abstract) blocks.push(...htmlToBlocks(abstract, { baseUrl: url.toString() }));
    return { blocks, title };
  },
};
