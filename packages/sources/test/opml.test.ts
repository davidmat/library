/** OPML import and export for feeds (src/feed/opml.ts, decision 438). */
import { describe, expect, it } from "vitest";
import { SourceError } from "../src";
import { feedConnector } from "../src/feed/connector";
import { fixture } from "./fixtures";

const read = (text: string) => feedConnector.importList?.(text) ?? [];

describe("OPML", () => {
  it("reads a Feedbin export with its folders, each feed once", () => {
    expect(read(fixture("feedbin.opml"))).toEqual([
      {
        settings: { address: "https://blog.cloudflare.com/rss/" },
        title: "The Cloudflare Blog",
        folder: "Engineering",
      },
      {
        settings: { address: "https://jvns.ca/atom.xml" },
        title: "Julia's blog",
        folder: "Engineering",
      },
      {
        settings: { address: "https://simonwillison.net/atom/everything/" },
        title: "Simon Willison",
        folder: "Reading & writing",
      },
      {
        settings: { address: "https://daringfireball.net/feeds/main" },
        title: "Daring Fireball",
        folder: null,
      },
    ]);
  });

  it("writes a list that reads back to the same subscriptions", () => {
    const listed = read(fixture("feedbin.opml"));
    const file = feedConnector.exportList?.(
      listed.map((l) => ({
        address: l.settings.address ?? "",
        settings: l.settings,
        title: l.title,
        siteUrl: null,
        folder: l.folder,
      })),
      Date.UTC(2026, 11, 9),
    );
    expect(file?.mediaType).toMatch(/opml/);
    const again = read(file?.body ?? "");
    expect(new Set(again.map((l) => JSON.stringify(l)))).toEqual(
      new Set(listed.map((l) => JSON.stringify(l))),
    );
  });

  it("refuses a list longer than it takes, rather than cutting it", () => {
    const outlines = (n: number) =>
      Array.from(
        { length: n },
        (_, i) => `<outline xmlUrl="https://f${i}.example.org/feed"/>`,
      ).join("");
    expect(read(`<opml><body>${outlines(2000)}</body></opml>`)).toHaveLength(2000);
    expect(() => read(`<opml><body>${outlines(2001)}</body></opml>`)).toThrow(/more than 2000/);
  });

  it("refuses a file that is not OPML", () => {
    expect(() => read("<rss><channel/></rss>")).toThrow(SourceError);
  });
});
