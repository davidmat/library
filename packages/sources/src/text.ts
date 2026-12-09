/** Plain text out of the HTML that feeds carry. */
import { decodeHTML } from "entities";

/** The five entities XML itself defines: a parser has already decoded these. */
const XML_ENTITIES = new Set(["amp", "lt", "gt", "quot", "apos"]);

/**
 * Decodes the HTML entities an XML parser leaves alone (`&nbsp;`, `&eacute;`): feeds use them
 * without declaring them.
 */
export function decodeLeftovers(text: string): string {
  return text.replace(/&([a-z][a-z0-9]*);/gi, (match, name: string) =>
    XML_ENTITIES.has(name.toLowerCase()) ? match : decodeHTML(match),
  );
}

/** Collapses runs of spaces and keeps paragraph breaks. */
export function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** One line of text: titles and names. */
export function oneLine(text: string | null | undefined): string | null {
  if (!text) return null;
  const line = decodeLeftovers(text).replace(/\s+/g, " ").trim();
  return line || null;
}

/** The text of an HTML fragment, with paragraphs on their own lines. */
export function htmlToText(html: string): string {
  return tidy(
    decodeHTML(
      html
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, " ")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(
          /<\/?(p|div|li|ul|ol|h[1-6]|blockquote|pre|tr|table|section|article|figure|figcaption|hr)\b[^>]*>/gi,
          "\n\n",
        )
        .replace(/<[^>]*>/g, ""),
    ),
  );
}

/** Plain text as HTML: blank lines separate paragraphs, single line breaks stay. */
export function textToHtml(text: string): string {
  const escaped = (value: string) =>
    value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return tidy(text)
    .split(/\n{2,}/)
    .filter((p) => p.trim())
    .map((p) => `<p>${escaped(p).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

/** At most `max` characters, cut at a word where there is one. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** A short, stable hash of a string (FNV-1a, 64 bits as hex), for keys built from content. */
export function hashText(text: string): string {
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i));
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, "0");
}
