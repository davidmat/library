import { arxiv } from "./arxiv";
import { hackerNews } from "./hacker-news";
import { mdn } from "./mdn";
import { selectorSites } from "./selectors";
import type { SiteExtractor } from "./types";
import { wikipedia } from "./wikipedia";

/** Site-specific extractors, added as the corpus shows a need (docs/architecture.md). */
export const siteExtractors: SiteExtractor[] = [
  wikipedia,
  mdn,
  hackerNews,
  arxiv,
  ...selectorSites,
];
