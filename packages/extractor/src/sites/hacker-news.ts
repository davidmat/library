import type { Block } from "@library/schema";
import { htmlToBlocks } from "../blocks";
import type { SiteExtractor } from "./types";

/** A Hacker News discussion: the submission, its text and every comment in thread order. */
export const hackerNews: SiteExtractor = {
  name: "site-hacker-news",
  version: "1",
  matches: (url) => url.hostname === "news.ycombinator.com" && url.pathname === "/item",
  extract(document, url) {
    const title = document.querySelector(".fatitem .titleline > a")?.textContent?.trim();
    if (!title) return null;
    const base = { baseUrl: url.toString() };
    const blocks: Block[] = [{ type: "heading", level: 1, content: [{ text: title }] }];
    const text = document.querySelector(".fatitem .toptext");
    if (text) blocks.push(...htmlToBlocks(text, base));
    for (const comment of Array.from(document.querySelectorAll(".comment-tree .commtext"))) {
      for (const reply of Array.from(comment.querySelectorAll(".reply"))) reply.remove();
      blocks.push(...htmlToBlocks(comment, base));
    }
    return { blocks, title };
  },
};
