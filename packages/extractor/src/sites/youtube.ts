/**
 * YouTube videos. A saved YouTube page becomes a video item whose content is the title, channel,
 * thumbnail and description; the transcript arrives with milestone 6.
 *
 * YouTube is a single-page app: after the owner clicks from one video to another, the page's
 * embedded player data and meta tags still describe the first video. The rendered watch page
 * (what the extension captures) is read first, and the embedded data only when it is for the
 * video in the URL (a server fetch, or the first video opened in a tab).
 */
import { type Block, youtubeVideoId } from "@library/schema";
import type { SiteExtractor } from "./types";

interface VideoDetails {
  videoId?: string;
  title?: string;
  author?: string;
  channelId?: string;
  shortDescription?: string;
}

/** Reads the JSON object assigned after `marker` in a script, respecting strings and nesting. */
export function jsonAfter(source: string, marker: string): unknown {
  const at = source.indexOf(marker);
  if (at < 0) return null;
  const start = source.indexOf("{", at + marker.length);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  for (let i = start; i < source.length; i++) {
    const char = source[i];
    if (inString) {
      if (char === "\\") i++;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) {
      try {
        return JSON.parse(source.slice(start, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

function embeddedDetails(document: Document, id: string): VideoDetails | null {
  for (const script of Array.from(document.querySelectorAll("script"))) {
    const text = script.textContent ?? "";
    if (!text.includes("ytInitialPlayerResponse")) continue;
    const data = jsonAfter(text, "ytInitialPlayerResponse") as {
      videoDetails?: VideoDetails;
    } | null;
    if (data?.videoDetails?.videoId === id) return data.videoDetails;
  }
  return null;
}

function clean(text: string | null | undefined): string | null {
  const value = text?.replace(/\s+/g, " ").trim();
  return value ? value : null;
}

/** What the rendered watch page shows, when it is showing this video. */
function renderedDetails(document: Document, id: string): VideoDetails | null {
  const flexy = document.querySelector("ytd-watch-flexy[video-id]");
  if (flexy && flexy.getAttribute("video-id") !== id) return null;
  const title = clean(
    document.querySelector(
      "ytd-watch-metadata h1 yt-formatted-string, ytd-watch-metadata h1, h1.title",
    )?.textContent,
  );
  if (!title) return null;
  const channel = clean(
    document.querySelector(
      "ytd-watch-metadata ytd-channel-name a, #owner ytd-channel-name a, ytd-channel-name a",
    )?.textContent,
  );
  const descriptionEl = document.querySelector(
    "ytd-watch-metadata #description-inline-expander #expanded yt-attributed-string, ytd-watch-metadata #description-inline-expander yt-attributed-string, ytd-text-inline-expander yt-attributed-string, #description yt-formatted-string",
  );
  return {
    videoId: id,
    title,
    ...(channel ? { author: channel } : {}),
    ...(descriptionEl ? { shortDescription: descriptionEl.textContent ?? "" } : {}),
  };
}

/** Meta tags, trusted only when the canonical URL names this video. */
function metaDetails(document: Document, id: string): VideoDetails | null {
  const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? "";
  const ogUrl = document.querySelector('meta[property="og:url"]')?.getAttribute("content") ?? "";
  if (!canonical.includes(id) && !ogUrl.includes(id)) return null;
  const meta = (selector: string) =>
    clean(document.querySelector(selector)?.getAttribute("content"));
  const title = meta('meta[name="title"]') ?? meta('meta[property="og:title"]');
  if (!title) return null;
  const author = clean(
    document.querySelector('[itemprop="author"] [itemprop="name"]')?.getAttribute("content"),
  );
  const description = meta('meta[property="og:description"]') ?? meta('meta[name="description"]');
  return {
    videoId: id,
    title,
    ...(author ? { author } : {}),
    ...(description ? { shortDescription: description } : {}),
  };
}

function descriptionBlocks(description: string): Block[] {
  return description
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/[ \t]+\n/g, "\n").trim())
    .filter((paragraph) => paragraph.length > 0)
    .map((paragraph) => ({ type: "paragraph", content: [{ text: paragraph }] }));
}

export const youtube: SiteExtractor = {
  name: "site-youtube",
  version: "1",
  matches: (url) => youtubeVideoId(url) !== null,
  extract(document, url) {
    const id = youtubeVideoId(url);
    if (!id) return null;
    const details =
      renderedDetails(document, id) ?? embeddedDetails(document, id) ?? metaDetails(document, id);
    if (!details?.title) return null;
    const watch = `https://www.youtube.com/watch?v=${id}`;
    const blocks: Block[] = [
      { type: "heading", level: 1, content: [{ text: details.title }] },
      {
        type: "image",
        src: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        alt: details.title,
        caption: [{ text: "Watch on YouTube", href: watch }],
      },
    ];
    if (details.author)
      blocks.push({ type: "paragraph", content: [{ text: `Video by ${details.author}` }] });
    blocks.push(...descriptionBlocks(details.shortDescription ?? ""));
    return {
      blocks,
      title: details.title,
      type: "video",
      ...(details.author ? { author: details.author } : {}),
      final: true,
    };
  },
};
