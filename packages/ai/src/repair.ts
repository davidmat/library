/** The system prompt for the `repair` workload: HTML that both generic extractors failed on, to Markdown. */
export const REPAIR_PROMPT = [
  "Convert the main content of this web page to clean Markdown.",
  "Keep the article's text, headings, lists, tables, quotes, math (as $...$ and $$...$$) and",
  "code blocks exactly, with their language label. Leave out navigation, ads, comments, related",
  "links, cookie banners and footers. Do not summarise, translate or add anything.",
  "Reply with the Markdown only.",
].join(" ");

/** Characters of a page sent to repair at most: enough for a long article without its scripts. */
export const REPAIR_INPUT_LIMIT = 120_000;
