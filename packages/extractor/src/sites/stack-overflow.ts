import type { Block } from "@library/schema";
import { htmlToBlocks } from "../blocks";
import { normaliseCodeBlocks } from "../dom";
import type { SiteExtractor } from "./types";

/** A Stack Overflow question: the question, then every answer in page order. */
export const stackOverflow: SiteExtractor = {
  name: "site-stack-overflow",
  version: "1",
  matches: (url) => url.hostname === "stackoverflow.com" && url.pathname.startsWith("/questions/"),
  extract(document, url) {
    const title = document
      .querySelector("#question-header h1")
      ?.textContent?.replace(/\s+/g, " ")
      .trim();
    if (!title) return null;
    normaliseCodeBlocks(document);
    const base = { baseUrl: url.toString() };
    const blocks: Block[] = [{ type: "heading", level: 1, content: [{ text: title }] }];
    for (const body of Array.from(document.querySelectorAll(".js-post-body")))
      blocks.push(...htmlToBlocks(body, base));
    return { blocks, title };
  },
};
