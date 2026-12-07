import type { SiteExtractor } from "./types";
import { mdn } from "./mdn";
import { wikipedia } from "./wikipedia";

/** Site-specific extractors, added as the corpus shows a need (docs/architecture.md). */
export const siteExtractors: SiteExtractor[] = [wikipedia, mdn];
