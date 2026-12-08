import { describe, expect, it } from "vitest";
import { SourceError } from "../src";
import { type Feed, parseDate, parseFeed } from "../src/feed/parse";
import { fixture } from "./fixtures";

function feed(name: string, address = "https://feed.example.com/feed"): Feed {
  const parsed = parseFeed(fixture(name), address);
  if (parsed.format === "html") throw new Error(`${name} parsed as a page`);
  return parsed;
}

describe("well-formed feeds", () => {
  it("reads RSS 2.0 with content:encoded, dc:creator and CDATA", () => {
    const parsed = feed("wordpress-rss2.xml");
    expect(parsed).toMatchObject({
      format: "rss",
      title: "Field Notes on Software",
      siteUrl: "https://fieldnotes.example.org/",
    });
    expect(parsed.items).toHaveLength(2);
    const [first] = parsed.items;
    expect(first).toMatchObject({
      id: "https://fieldnotes.example.org/?p=2201",
      url: "https://fieldnotes.example.org/2026/12/queues-beat-cron/",
      title: "Why queues beat cron jobs for pipelines",
      author: "Ana Lima",
      published: Date.UTC(2026, 11, 4, 9, 12, 40),
    });
    // HTML becomes text: paragraphs kept, scripts dropped, entities decoded.
    expect(first?.content).toContain("fail — and retry — on its own.\n\nIdempotent stages");
    expect(first?.content).not.toContain("trackView");
    expect(first?.summary).toMatch(/^A scheduled job/);
  });

  it("reads Atom with escaped HTML content and the alternate link", () => {
    const parsed = feed("github-atom.xml");
    expect(parsed).toMatchObject({
      format: "atom",
      title: "Release notes from widget",
      siteUrl: "https://github.com/example/widget/releases",
    });
    expect(parsed.items[0]).toMatchObject({
      id: "tag:github.com,2008:Repository/1234/v2.1.0",
      url: "https://github.com/example/widget/releases/tag/v2.1.0",
      title: "v2.1.0",
      author: "someone",
      published: Date.UTC(2026, 11, 2, 15, 20, 31),
      content: "What's Changed\n\nFaster parsing by @someone\n\nFix crash on empty input",
    });
  });

  it("reads Atom with xml:base, XHTML content, the feed's author and a date-only update", () => {
    const parsed = feed("blog-atom-xhtml.xml");
    expect(parsed.siteUrl).toBe("https://writing.example.net/");
    expect(parsed.items[0]).toMatchObject({
      url: "https://writing.example.net/posts/sourdough",
      title: "Sourdough & patience",
      author: "Mo Chen",
      published: Date.UTC(2026, 11, 1, 9),
      summary: "It took eleven tries.",
      content: "It took eleven tries.\nThe twelfth was edible.",
    });
    // rel="related" is not the entry's page.
    expect(parsed.items[1]?.url).toBe("https://writing.example.net/posts/link-post");
    expect(parsed.items[1]?.published).toBe(Date.UTC(2026, 10, 20));
  });

  it("reads JSON Feed 1.1 with authors, content_html and external_url", () => {
    const parsed = feed("microblog.json");
    expect(parsed).toMatchObject({ format: "json", title: "Daily Links" });
    expect(parsed.items).toEqual([
      {
        id: "https://links.example.com/2026/12/05/vector-search",
        url: "https://links.example.com/2026/12/05/vector-search",
        title: "Vector search, explained slowly",
        author: "Sam Ortiz",
        published: Date.UTC(2026, 11, 5, 13, 30),
        summary: null,
        content: "The best introduction I have read. Read it.",
      },
      {
        id: "2",
        url: "https://example.org/a-quiet-tool",
        title: null,
        author: "Guest Writer",
        published: Date.UTC(2026, 11, 4, 21),
        summary: null,
        content: "A quiet tool that does one thing well.",
      },
    ]);
  });

  it("reads JSON Feed 1.0 with numeric ids and relative URLs, skipping non-objects", () => {
    const parsed = feed("jsonfeed-v1.json", "https://old.example.com/feed.json");
    expect(parsed.items.map((i) => [i.id, i.url])).toEqual([
      ["42", "https://old.example.com/posts/42"],
      ["no-url", null],
    ]);
    expect(parsed.items[0]?.author).toBe("Pat");
  });

  it("reads RSS 1.0 (RDF), whose items sit beside the channel", () => {
    const parsed = feed("rss1-rdf.xml");
    expect(parsed.format).toBe("rdf");
    expect(parsed.items.map((i) => [i.url, i.author, i.published])).toEqual([
      ["https://science.example.edu/papers/101", "R. Okafor", Date.UTC(2026, 10, 30, 12)],
      ["https://science.example.edu/papers/102", null, Date.UTC(2026, 10, 29)],
    ]);
  });
});

describe("malformed feeds", () => {
  it("survives a byte-order mark, undeclared HTML entities, raw ampersands and unclosed tags", () => {
    const parsed = feed("malformed-entities.xml");
    expect(parsed.title).toBe("Café & Code Weekly");
    expect(parsed.items.map((i) => i.title)).toEqual([
      "Tom & Jerry’s guide to bold",
      "No closing item tag",
      "Third, after the broken one",
    ]);
    expect(parsed.items[0]).toMatchObject({
      url: "https://cafe.example.com/post?id=1&ref=rss",
      author: "Tom Field",
      summary: "Escaped markup & an unclosed tag",
      published: Date.UTC(2026, 11, 1, 7, 5),
    });
    expect(parsed.items[2]?.published).toBe(Date.UTC(2026, 11, 3, 15));
  });

  it("keeps what arrived of a truncated feed", () => {
    expect(feed("truncated.xml").items.map((i) => i.url)).toEqual([
      "https://cut.example.com/1",
      "https://cut.example.com/2",
    ]);
  });

  it("reads each field on its own: bad dates, relative links, guid-only items, unsafe links", () => {
    const items = feed("odd-fields.xml", "https://odd.example.com/rss").items;
    expect(items.map((i) => i.url)).toEqual([
      "https://odd.example.com/posts/relative",
      "https://odd.example.com/posts/guid-only",
      null, // a guid that is not a permalink is no address
      "https://odd.example.com/posts/untitled",
      "https://odd.example.com/posts/dup",
      "https://odd.example.com/posts/dup",
      null, // javascript: is never an address
      "https://odd.example.com/posts/sept",
    ]);
    expect(items.map((i) => i.published)).toEqual([
      Date.UTC(2026, 10, 29, 8),
      null,
      null,
      Date.UTC(2026, 10, 28, 14, 30),
      null,
      null,
      null,
      Date.UTC(2026, 8, 15, 6),
    ]);
  });

  it("refuses broken JSON and text that is no feed, with a message for the owner", () => {
    expect(() => parseFeed(fixture("broken.json"), "https://x.example.com/")).toThrow(
      new SourceError("the feed is not valid JSON"),
    );
    expect(() => parseFeed(fixture("not-a-feed.txt"), "https://x.example.com/")).toThrow(
      SourceError,
    );
    expect(() => parseFeed("<html-ish><p>hello</p>", "https://x.example.com/")).toThrow(
      "the address did not return a feed",
    );
  });

  it("finds the feeds a web page names", () => {
    expect(parseFeed(fixture("site-page.html"), "https://fieldnotes.example.org/")).toEqual({
      format: "html",
      feeds: [
        "https://fieldnotes.example.org/feed/",
        "https://fieldnotes.example.org/comments/feed/",
      ],
    });
    expect(parseFeed(fixture("page-without-feed.html"), "https://x.example.com/")).toEqual({
      format: "html",
      feeds: [],
    });
  });
});

describe("parseDate", () => {
  it.each([
    ["Mon, 06 Sep 2021 16:45:00 +0000", Date.UTC(2021, 8, 6, 16, 45)],
    ["06 Sep 2021 16:45:00 GMT", Date.UTC(2021, 8, 6, 16, 45)],
    ["Mon, 6 Sep 21 16:45:00 UT", Date.UTC(2021, 8, 6, 16, 45)],
    ["Lun, 06 Sep 2021 16:45:00 +0200", Date.UTC(2021, 8, 6, 14, 45)],
    ["2021-09-06T16:45:00Z", Date.UTC(2021, 8, 6, 16, 45)],
    ["2021-09-06T16:45:00.123+02:00", Date.UTC(2021, 8, 6, 14, 45, 0, 123)],
    ["2021-09-06T16:45", Date.UTC(2021, 8, 6, 16, 45)],
    ["2021-09-06", Date.UTC(2021, 8, 6)],
  ])("reads %s", (value, expected) => {
    expect(parseDate(value)).toBe(expected);
  });

  it.each(["", "  ", "yesterday", "0000-00-00", "Mon, 01 Jan 1970 00:00:00 GMT", "31/12/2026"])(
    "gives up on %j",
    (value) => {
      expect(parseDate(value)).toBeNull();
    },
  );
});
