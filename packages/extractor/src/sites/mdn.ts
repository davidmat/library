import { htmlToBlocks } from "../blocks";
import { normaliseCodeBlocks } from "../dom";
import type { SiteExtractor } from "./types";

/** MDN page chrome, compatibility data and example toolbars. */
const REMOVE = [
  ".example-header",
  ".hidden",
  "aside",
  "nav",
  "header",
  ".article-footer",
  ".baseline-indicator",
  'section[aria-labelledby="specifications"]',
  'section[aria-labelledby="browser_compatibility"]',
  'section[aria-labelledby="see_also"]',
  ".document-toc-container",
  ".sidebar",
  ".breadcrumbs-container",
  "ul.prev-next",
  ".content-feedback",
  "mdn-content-feedback",
  ".metadata",
  "button",
  "iframe",
];

export const mdn: SiteExtractor = {
  name: "site-mdn",
  version: "1",
  matches: (url) => url.hostname === "developer.mozilla.org" && url.pathname.includes("/docs/"),
  extract(document, url) {
    const root = document.querySelector("main#content");
    if (!root) return null;
    normaliseCodeBlocks(document);
    for (const selector of REMOVE)
      for (const el of Array.from(root.querySelectorAll(selector))) el.remove();
    // Live-sample "Play" links sit beside each example.
    for (const el of Array.from(root.querySelectorAll("a, p")))
      if ((el.textContent ?? "").trim() === "Play") el.remove();
    const title = root.querySelector("h1")?.textContent?.trim();
    const blocks = htmlToBlocks(root, { baseUrl: url.toString() });
    return title ? { blocks, title } : { blocks };
  },
};
