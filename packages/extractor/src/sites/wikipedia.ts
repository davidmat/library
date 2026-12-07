import { htmlToBlocks } from "../blocks";
import type { SiteExtractor } from "./types";

/** Boxes, navigation and apparatus around a MediaWiki article, in any language edition. */
const REMOVE = [
  ".infobox",
  ".infobox_v2",
  ".infobox_v3",
  ".navbox",
  ".navbox-styles",
  ".vertical-navbox",
  ".sidebar",
  ".reflist",
  ".references",
  ".mw-references-wrap",
  "sup.reference",
  ".reference",
  ".mw-editsection",
  ".thumb",
  "figure",
  ".gallery",
  ".hatnote",
  ".toc",
  "#toc",
  ".metadata",
  ".ambox",
  ".noprint",
  ".shortdescription",
  ".mw-empty-elt",
  ".portal",
  ".portail",
  ".bandeau-portail",
  ".bandeau-container",
  ".bandeau-section",
  ".homonymie",
  ".sisterproject",
  ".side-box",
  ".navigation-only",
  ".wikidata-linkback",
  ".mwe-math-fallback-image-inline",
  ".mwe-math-fallback-image-display",
  ".printfooter",
  ".catlinks",
  ".Z3988",
  "style",
];

/** End-matter sections, by heading, in the languages the corpus holds. */
const END_MATTER =
  /^(references|see also|external links|further reading|notes|sources|bibliography|citations|footnotes|voir aussi|notes et références|références|liens externes|bibliographie|articles connexes|zie ook|externe links?|referenties|bronnen|literatuur|literatur|weblinks|einzelnachweise|siehe auch|anmerkungen|véase también|referencias|enlaces externos|bibliografía|notas)$/i;

export const wikipedia: SiteExtractor = {
  name: "site-wikipedia",
  version: "1",
  matches: (url) => /(^|\.)wikipedia\.org$/.test(url.hostname) && url.pathname.startsWith("/wiki/"),
  extract(document, url) {
    const root = document.querySelector("#mw-content-text .mw-parser-output");
    if (!root) return null;
    for (const selector of REMOVE)
      for (const el of Array.from(root.querySelectorAll(selector))) el.remove();
    // Definition boxes are one-cell tables holding paragraphs: keep the paragraphs.
    for (const table of Array.from(root.querySelectorAll("table"))) {
      const cells = table.querySelectorAll("td, th");
      if (cells.length === 1 && cells[0]?.querySelector("p")) {
        const holder = document.createElement("div");
        for (const child of Array.from(cells[0].childNodes)) holder.appendChild(child);
        table.replaceWith(holder);
      }
    }
    for (const heading of Array.from(root.querySelectorAll("h2"))) {
      if (!END_MATTER.test((heading.textContent ?? "").trim())) continue;
      const start = heading.closest(".mw-heading") ?? heading;
      let node = start.nextElementSibling;
      start.remove();
      while (node) {
        const isSection = node.matches("h2, .mw-heading2");
        if (isSection && !END_MATTER.test((node.textContent ?? "").trim())) break;
        const next = node.nextElementSibling;
        node.remove();
        node = next;
      }
    }
    const title = document.querySelector("#firstHeading")?.textContent?.trim();
    const blocks = htmlToBlocks(root, { baseUrl: url.toString() });
    return title
      ? { blocks: [{ type: "heading", level: 1, content: [{ text: title }] }, ...blocks], title }
      : { blocks };
  },
};
