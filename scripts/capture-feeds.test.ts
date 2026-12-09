import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  KEEP_ENTRIES,
  PLACEHOLDER_ADDRESS,
  parseFeedList,
  scrub,
  trim,
  trimJson,
  trimXml,
} from "./capture-feeds.ts";

const rss = (items: number, body = "x") =>
  Buffer.from(
    `<?xml version="1.0" encoding="ISO-8859-1"?>\n<rss><channel><title>caf\xe9</title>${Array.from(
      { length: items },
      (_, i) => `<item><title>${i}</title><description>${body}</description></item>`,
    ).join("\n")}\n</channel></rss>\n`,
    "latin1",
  );

describe("feed capture", () => {
  it("reads the capture list", () => {
    expect(parseFeedList("# a comment\n\njvns blog https://jvns.ca/atom.xml\n")).toEqual([
      { slug: "jvns", category: "blog", url: "https://jvns.ca/atom.xml" },
    ]);
    expect(() => parseFeedList("jvns blog")).toThrow("bad capture line");
  });

  it("cuts an XML feed after its first entries and keeps every other byte", () => {
    const whole = rss(12);
    const cut = trimXml(whole, 3);
    expect(cut).toMatchObject({ entries: 12, kept: 3 });
    const text = cut.body.toString("latin1");
    expect(text).toContain("caf\xe9");
    expect(text.match(/<item>/g)).toHaveLength(3);
    expect(text.endsWith("</item>\n</channel></rss>\n")).toBe(true);
    expect(whole.toString("latin1").startsWith(text.slice(0, text.lastIndexOf("</item>")))).toBe(
      true,
    );
  });

  it("leaves a short feed alone", () => {
    const whole = rss(2);
    expect(trimXml(whole, 3).body).toBe(whole);
  });

  it("cuts Atom entries and prefixed tags", () => {
    const atom = Buffer.from(`<feed>${"<entry><id>a</id></entry>".repeat(5)}</feed><!-- end -->`);
    expect(trimXml(atom, 2).body.toString()).toBe(
      "<feed><entry><id>a</id></entry><entry><id>a</id></entry></feed><!-- end -->",
    );
    const prefixed = Buffer.from(`<a:feed>${"<a:entry></a:entry>".repeat(4)}</a:feed>`);
    expect(trimXml(prefixed, 1).body.toString()).toBe("<a:feed><a:entry></a:entry></a:feed>");
  });

  it("cuts a JSON Feed to its first items", () => {
    const feed = Buffer.from(
      JSON.stringify({ version: "https://jsonfeed.org/version/1.1", items: [1, 2, 3, 4] }),
    );
    const cut = trimJson(feed, 2);
    expect(cut).toMatchObject({ entries: 4, kept: 2 });
    expect(JSON.parse(cut.body.toString()).items).toEqual([1, 2]);
  });

  it("scrubs signed tokens and e-mail addresses and nothing else", () => {
    const token = `${"eyJhbGciOiJIUzI1NiJ9"}.${"eyJzb3VyY2UiOiJ4In0"}.${"c2lnbmF0dXJlLXZhbHVl"}`;
    const feed = Buffer.from(
      `<author>jo.doe+feeds@mail.example.org (Jo Doe)</author><a href="https://example.com/a?accessToken=${token}&x=1">caf\xe9</a>`,
      "latin1",
    );
    expect(scrub(feed).toString("latin1")).toBe(
      `<author>${PLACEHOLDER_ADDRESS} (Jo Doe)</author><a href="https://example.com/a?accessToken=scrubbed&x=1">caf\xe9</a>`,
    );
    const plain = Buffer.from(
      "<item>eyJ is not a token, banner@2x.webp is a picture, git@github.com:a/b.git a remote, @jo@mastodon.social a handle</item>",
    );
    expect(scrub(plain)).toBe(plain);
  });

  it("finds nothing left to scrub in the saved feeds", () => {
    const corpus = new URL("../feed-corpus/", import.meta.url).pathname;
    const dirty: string[] = [];
    for (const slug of readdirSync(corpus)) {
      for (const name of ["source.xml", "source.json"]) {
        const file = join(corpus, slug, name);
        if (!existsSync(file)) continue;
        const bytes = readFileSync(file);
        if (scrub(bytes) !== bytes) dirty.push(`${slug}/${name}`);
      }
    }
    expect(dirty).toEqual([]);
  });

  it("keeps fewer entries when the first ones are very large", () => {
    const cut = trim(rss(KEEP_ENTRIES + 2, "y".repeat(100_000)));
    expect(cut.json).toBe(false);
    expect(cut.kept).toBe(3);
    expect(trim(rss(KEEP_ENTRIES + 2)).kept).toBe(KEEP_ENTRIES);
  });
});
