/**
 * Reads RSS (0.9x, 1.0 and 2.0), Atom and JSON Feed (1.0 and 1.1) into one shape. Feeds in the wild
 * are often malformed: undeclared HTML entities, unescaped ampersands, unclosed tags, a byte-order
 * mark or blank lines before the declaration, dates in a dozen formats. The XML parser used here
 * (linkedom's, in XML mode) recovers from all of those, and each field is read on its own, so one
 * bad entry or field never loses the rest.
 */
import { DOMParser, parseHTML } from "linkedom";
import { SourceError } from "../connector";
import { decodeLeftovers, htmlToText, oneLine, tidy } from "../text";

/**
 * The parts of linkedom's DOM read here. Declared locally because the API Worker compiles
 * without the DOM library.
 */
interface XmlElement {
  tagName: string;
  textContent: string | null;
  children: Iterable<XmlElement>;
  getAttribute(name: string): string | null;
  querySelectorAll(selector: string): Iterable<XmlElement>;
}

interface XmlDocument {
  getElementsByTagName(tag: string): ArrayLike<XmlElement>;
  querySelectorAll(selector: string): Iterable<XmlElement>;
}

export type FeedFormat = "rss" | "rdf" | "atom" | "json";

/** One entry as the feed gives it, before mapping. Text fields are plain text. */
export interface FeedItem {
  /** The guid, Atom id or JSON Feed id. */
  id: string | null;
  url: string | null;
  title: string | null;
  author: string | null;
  published: number | null;
  /** The feed's short description of the entry. */
  summary: string | null;
  /** The entry's full content, where the feed carries it. */
  content: string | null;
}

export interface Feed {
  format: FeedFormat;
  title: string | null;
  siteUrl: string | null;
  items: FeedItem[];
}

/** A web page instead of a feed, and the feeds it names. */
export interface FeedPage {
  format: "html";
  feeds: string[];
}

const FEED_LINK_TYPES = new Set([
  "application/rss+xml",
  "application/atom+xml",
  "application/feed+json",
  "application/rdf+xml",
  "application/json",
]);

/** Parses a feed; `address` is where it came from, for relative links. */
export function parseFeed(body: string, address: string): Feed | FeedPage {
  const text = body.replace(/^﻿/, "").trimStart();
  if (text.startsWith("{")) return parseJsonFeed(text, address);
  const start = text.indexOf("<");
  if (start < 0) throw new SourceError("the address did not return a feed");
  const markup = text.slice(start);
  const head = markup.slice(0, 2000).toLowerCase();
  if (/<!doctype html|<html[\s>]/.test(head) && !/<(rss|feed|rdf:rdf)[\s>]/.test(head))
    return { format: "html", feeds: feedLinks(markup, address) };
  return parseXmlFeed(markup, address);
}

function parseXmlFeed(markup: string, address: string): Feed {
  const doc = new DOMParser().parseFromString(markup, "text/xml") as unknown as XmlDocument;
  const root =
    first(doc, "rss") ?? first(doc, "rdf:RDF") ?? first(doc, "feed") ?? first(doc, "atom:feed");
  if (!root) throw new SourceError("the address did not return a feed");
  const tag = name(root);
  if (tag === "feed") return parseAtom(root, address);
  const channel = child(root, "channel") ?? root;
  const siteUrl = rssLink(channel, address);
  const base = siteUrl ?? address;
  // Items anywhere under the root: RSS 1.0 puts them next to the channel, and an unclosed
  // <item> makes the next one its child.
  const items = descendants(root, "item");
  return {
    format: tag === "rdf:rdf" ? "rdf" : "rss",
    title: oneLine(text(child(channel, "title"))),
    siteUrl,
    items: items.map((item) => rssItem(item, base)),
  };
}

function rssItem(item: XmlElement, base: string): FeedItem {
  const guid = child(item, "guid");
  const guidText = text(guid)?.trim() || null;
  const permalink = guid?.getAttribute("isPermaLink")?.toLowerCase() !== "false";
  const url =
    rssLink(item, base) ??
    (permalink ? webAddress(guidText, base) : null) ??
    absolute(item.getAttribute("rdf:about"), base);
  const description = text(child(item, "description"));
  const encoded = text(child(item, "content:encoded"));
  return {
    id: guidText ?? item.getAttribute("rdf:about") ?? null,
    url,
    title: oneLine(text(child(item, "title"))),
    author: rssAuthor(text(child(item, "dc:creator")) ?? text(child(item, "author"))),
    published: parseDate(
      text(child(item, "pubDate")) ??
        text(child(item, "dc:date")) ??
        text(child(item, "published")) ??
        text(child(item, "updated")),
    ),
    summary: description ? htmlToText(decodeLeftovers(description)) || null : null,
    content: encoded ? htmlToText(decodeLeftovers(encoded)) || null : null,
  };
}

/**
 * An RSS `<link>`: its text, or the `href` of an `<atom:link>` (which reads as `link` here) when
 * the feed has only that. A channel's `rel="self"` link is the feed, not the site.
 */
function rssLink(element: XmlElement, base: string): string | null {
  const links = children(element, "link");
  const written = links.map((l) => text(l)?.trim()).find((t) => t);
  const href = links
    .filter((l) => (l.getAttribute("rel") ?? "alternate") === "alternate")
    .map((l) => attr(l, "href"))
    .find((h) => h);
  return absolute(written ?? href ?? null, base);
}

/** RSS authors are often "name@example.com (Name)". */
function rssAuthor(value: string | null): string | null {
  const author = oneLine(value);
  if (!author) return null;
  const named = /^\S+@\S+\s+\((.+)\)$/.exec(author);
  return named?.[1]?.trim() || author;
}

function parseAtom(root: XmlElement, address: string): Feed {
  const base = absolute(root.getAttribute("xml:base"), address) ?? address;
  const feedAuthor = atomAuthor(root);
  return {
    format: "atom",
    title: oneLine(atomText(child(root, "title"))),
    siteUrl: atomLink(root, base),
    items: children(root, "entry").map((entry) => {
      const entryBase = absolute(entry.getAttribute("xml:base"), base) ?? base;
      const id = text(child(entry, "id"))?.trim() || null;
      return {
        id,
        url: atomLink(entry, entryBase) ?? webAddress(id, entryBase),
        title: oneLine(atomText(child(entry, "title"))),
        author: atomAuthor(entry) ?? feedAuthor,
        published: parseDate(text(child(entry, "published")) ?? text(child(entry, "updated"))),
        summary: atomText(child(entry, "summary")),
        content: atomText(child(entry, "content")),
      };
    }),
  };
}

/** An Atom text construct as plain text: `html` content is markup to strip, `xhtml` is elements. */
function atomText(element: XmlElement | null): string | null {
  if (!element) return null;
  const type = element.getAttribute("type")?.toLowerCase() ?? "text";
  const value =
    type === "xhtml" || type === "text" || type === "text/plain"
      ? decodeLeftovers(element.textContent ?? "")
      : htmlToText(decodeLeftovers(element.textContent ?? ""));
  return tidy(value) || null;
}

function atomAuthor(element: XmlElement): string | null {
  return oneLine(text(child(child(element, "author"), "name")));
}

/** The alternate (page) link of an Atom feed or entry. */
function atomLink(element: XmlElement, base: string): string | null {
  const links = children(element, "link");
  const alternate =
    links.find((l) => (l.getAttribute("rel") ?? "alternate") === "alternate" && isHtml(l)) ??
    links.find((l) => (l.getAttribute("rel") ?? "alternate") === "alternate");
  return absolute(attr(alternate ?? null, "href"), base);
}

function isHtml(link: XmlElement): boolean {
  const type = link.getAttribute("type");
  return !type || type.includes("html");
}

interface JsonFeedItem {
  id?: unknown;
  url?: unknown;
  external_url?: unknown;
  title?: unknown;
  content_html?: unknown;
  content_text?: unknown;
  summary?: unknown;
  date_published?: unknown;
  date_modified?: unknown;
  author?: { name?: unknown };
  authors?: { name?: unknown }[];
}

function parseJsonFeed(body: string, address: string): Feed {
  let feed: {
    version?: unknown;
    title?: unknown;
    home_page_url?: unknown;
    items?: unknown;
    author?: { name?: unknown };
    authors?: { name?: unknown }[];
  };
  try {
    feed = JSON.parse(body);
  } catch {
    throw new SourceError("the feed is not valid JSON");
  }
  if (typeof feed !== "object" || feed === null || !Array.isArray(feed.items))
    throw new SourceError("the address did not return a feed");
  const feedAuthor = jsonAuthor(feed);
  return {
    format: "json",
    title: oneLine(str(feed.title)),
    siteUrl: absolute(str(feed.home_page_url), address),
    items: (feed.items as unknown[])
      .filter((item): item is JsonFeedItem => typeof item === "object" && item !== null)
      .map((item) => {
        const html = str(item.content_html);
        const plain = str(item.content_text);
        const id =
          typeof item.id === "number" ? String(item.id) : (str(item.id)?.trim() ?? null) || null;
        return {
          id,
          url: absolute(str(item.url), address) ?? absolute(str(item.external_url), address),
          title: oneLine(str(item.title)),
          author: jsonAuthor(item) ?? feedAuthor,
          published: parseDate(str(item.date_published) ?? str(item.date_modified)),
          summary: str(item.summary)?.trim() || null,
          content: (html ? htmlToText(html) : plain?.trim()) || null,
        };
      }),
  };
}

function jsonAuthor(value: { author?: { name?: unknown }; authors?: { name?: unknown }[] }) {
  const authors = Array.isArray(value.authors) ? value.authors : [];
  const names = authors.map((a) => oneLine(str(a?.name))).filter((n): n is string => n !== null);
  return names.length ? names.join(", ") : oneLine(str(value.author?.name));
}

/** The feeds a web page names in `<link rel="alternate">`, most specific type first. */
function feedLinks(markup: string, address: string): string[] {
  const { document } = parseHTML(markup) as unknown as { document: XmlDocument };
  const found: string[] = [];
  for (const link of document.querySelectorAll("link[rel][href]")) {
    const rel = (link.getAttribute("rel") ?? "").toLowerCase().split(/\s+/);
    const type = (link.getAttribute("type") ?? "").toLowerCase().split(";")[0]?.trim() ?? "";
    if (!rel.includes("alternate") || !FEED_LINK_TYPES.has(type)) continue;
    const url = absolute(link.getAttribute("href"), address);
    if (url && !found.includes(url)) found.push(url);
  }
  return found;
}

/** Day and month names a date may carry in other languages or abbreviations. */
const MONTHS: Record<string, string> = {
  sept: "Sep",
  june: "Jun",
  july: "Jul",
};

/**
 * Dates as feeds write them: RFC 822 (with or without a weekday, two-digit years, zone names),
 * ISO 8601 (with or without a zone or seconds), and a few common slips. Null when unreadable.
 */
export function parseDate(value: string | null | undefined): number | null {
  if (!value) return null;
  let date = value.trim().replace(/\s+/g, " ");
  if (!date) return null;
  // ISO 8601 without a zone is read as UTC, not local time.
  if (/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?$/.test(date))
    date = date.length === 10 ? `${date}T00:00:00Z` : `${date.replace(" ", "T")}Z`;
  else {
    date = date
      .replace(/^[A-Za-z]+,\s*/, "") // the weekday, in any language or spelling
      .replace(/\b(Sept|June|July)\b/gi, (m) => MONTHS[m.toLowerCase()] ?? m)
      .replace(/\bUT\b/, "GMT")
      .replace(/^(\d{1,2} [A-Za-z]{3} )(\d{2})( )/, (_m, a: string, y: string, b: string) => {
        const year = Number(y);
        return `${a}${year < 50 ? 2000 + year : 1900 + year}${b}`;
      });
  }
  const parsed = Date.parse(date);
  if (Number.isNaN(parsed)) return null;
  // Years before the web, or far in the future, are mistakes.
  const year = new Date(parsed).getUTCFullYear();
  return year < 1990 || year > 2200 ? null : parsed;
}

function absolute(value: string | null | undefined, base: string): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed, base);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

/** A guid or id that is itself a web address. */
function webAddress(value: string | null, base: string): string | null {
  return value && /^https?:\/\//i.test(value) ? absolute(value, base) : null;
}

function name(element: XmlElement): string {
  const tag = element.tagName.toLowerCase();
  return tag.startsWith("atom:") ? tag.slice(5) : tag;
}

function children(element: XmlElement | null, tag: string): XmlElement[] {
  if (!element) return [];
  const wanted = tag.toLowerCase();
  return [...element.children].filter((c) => name(c) === wanted);
}

function descendants(element: XmlElement, tag: string): XmlElement[] {
  const wanted = tag.toLowerCase();
  return [...element.querySelectorAll("*")].filter((c) => name(c) === wanted);
}

function child(element: XmlElement | null, tag: string): XmlElement | null {
  return children(element, tag)[0] ?? null;
}

function first(doc: XmlDocument, tag: string): XmlElement | null {
  return doc.getElementsByTagName(tag)[0] ?? null;
}

function text(element: XmlElement | null): string | null {
  return element ? (element.textContent ?? null) : null;
}

function attr(element: XmlElement | null, attribute: string): string | null {
  return element?.getAttribute(attribute) ?? null;
}

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}
