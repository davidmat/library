/**
 * OPML, the list format feed readers import and export (Feedbin among them; decision 438). An
 * outline with an `xmlUrl` is a subscription; the outline around it, if any, is its folder.
 */

import { decodeHTML } from "entities";
import { DOMParser } from "linkedom";
import type { ListedSource } from "../connector";
import { SourceError } from "../connector";
import { oneLine } from "../text";

interface OpmlElement {
  tagName: string;
  parentElement: OpmlElement | null;
  getAttribute(name: string): string | null;
  getElementsByTagName(tag: string): ArrayLike<OpmlElement>;
}

/** Files larger than this are no list of subscriptions. */
export const MAX_OPML_CHARS = 2_000_000;
/** At most this many subscriptions are read from one file. */
export const MAX_OPML_SOURCES = 2000;

/** The subscriptions in an OPML file, each address once, in the file's order. */
export function readOpml(text: string): ListedSource[] {
  if (text.length > MAX_OPML_CHARS) throw new SourceError("the file is too large", false);
  const markup = text.replace(/^﻿/, "").trimStart();
  if (!/<opml[\s>]/i.test(markup.slice(0, 2000)))
    throw new SourceError("the file is not an OPML list of subscriptions", false);
  const doc = new DOMParser().parseFromString(markup, "text/xml") as unknown as OpmlElement;
  const seen = new Set<string>();
  const listed: ListedSource[] = [];
  for (const outline of Array.from(doc.getElementsByTagName("outline"))) {
    const address = attribute(outline, "xmlUrl") ?? attribute(outline, "xmlurl");
    if (!address || seen.has(address)) continue;
    seen.add(address);
    // A longer list is refused whole rather than cut without a word (PR 157 review).
    if (listed.length === MAX_OPML_SOURCES)
      throw new SourceError(
        `the list has more than ${MAX_OPML_SOURCES} subscriptions; split it into smaller files`,
        false,
      );
    listed.push({
      settings: { address },
      title: name(outline),
      folder: folderOf(outline),
    });
  }
  return listed;
}

/** The nearest enclosing outline that is not itself a feed: its name is the folder. */
function folderOf(outline: OpmlElement): string | null {
  for (let parent = outline.parentElement; parent; parent = parent.parentElement) {
    if (parent.tagName.toLowerCase() !== "outline") return null;
    if (!attribute(parent, "xmlUrl")) return name(parent);
  }
  return null;
}

function name(outline: OpmlElement): string | null {
  return oneLine(attribute(outline, "text") ?? attribute(outline, "title"));
}

function attribute(element: OpmlElement, attr: string): string | null {
  const value = element.getAttribute(attr);
  return value?.trim() ? decodeHTML(value.trim()) : null;
}

/** One subscription to write into a list. */
export interface ExportedSource {
  address: string;
  title: string | null;
  siteUrl: string | null;
  folder: string | null;
}

/** An OPML 2.0 file of subscriptions, grouped by folder. */
export function writeOpml(sources: ExportedSource[], at: number): string {
  const line = (s: ExportedSource, indent: string) => {
    const title = xmlEscape(s.title ?? s.address);
    const site = s.siteUrl ? ` htmlUrl="${xmlEscape(s.siteUrl)}"` : "";
    return `${indent}<outline type="rss" text="${title}" title="${title}" xmlUrl="${xmlEscape(s.address)}"${site}/>`;
  };
  const folders = new Map<string, ExportedSource[]>();
  const loose: ExportedSource[] = [];
  for (const source of sources) {
    if (!source.folder) loose.push(source);
    else folders.set(source.folder, [...(folders.get(source.folder) ?? []), source]);
  }
  const body = [
    ...[...folders.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .flatMap(([folder, list]) => [
        `    <outline text="${xmlEscape(folder)}" title="${xmlEscape(folder)}">`,
        ...list.map((s) => line(s, "      ")),
        "    </outline>",
      ]),
    ...loose.map((s) => line(s, "    ")),
  ];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    "  <head>",
    "    <title>Library subscriptions</title>",
    `    <dateCreated>${new Date(at).toUTCString()}</dateCreated>`,
    "  </head>",
    "  <body>",
    ...body,
    "  </body>",
    "</opml>",
    "",
  ].join("\n");
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
