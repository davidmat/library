import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extract, parseDocument } from "../src/index";
import { mergeXPosts, readXPosts, renderXCapture, selectThread, threadEnded } from "../src/sites/x";
import { contentText } from "./text";

const fixture = (name: string) =>
  readFileSync(new URL(`fixtures/x/${name}`, import.meta.url), "utf8");
const THREAD = "https://x.com/adalovelace/status/1900000000000000001";

describe("X threads", () => {
  it("reads every post of a signed-in page with its author, text, media and quoted post", () => {
    const posts = readXPosts(parseDocument(fixture("signed-in-thread.html")));
    expect(posts.map((post) => post.handle)).toEqual([
      "adalovelace",
      "adalovelace",
      "adalovelace",
      "adalovelace",
      "charlesb",
    ]);
    const [first, second, third, fourth] = posts;
    expect(first?.name).toBe("Ada Lovelace");
    expect(first?.time).toBe("2025-03-03T10:00:00.000Z");
    expect(first?.text).toEqual([
      [{ text: "A short thread on why legacy code deserves respect. 🧵" }],
      [{ text: "First: it works. It has survived years of real use." }],
    ]);
    expect(first?.media).toEqual([
      {
        kind: "image",
        src: "https://pbs.twimg.com/media/DIAGRAM1?format=jpg&name=small",
        alt: "Diagram of a system that has run for ten years",
      },
    ]);
    // The quoted post's text and image belong to the quote, not to the post quoting it.
    expect(second?.media).toEqual([]);
    expect(second?.quoted).toMatchObject({
      handle: "graceh",
      name: "Grace Hopper",
      text: [
        [
          {
            text: 'The most dangerous phrase in the language is "we\'ve always done it this way."',
          },
        ],
      ],
      media: [{ kind: "image", alt: "A nanosecond of wire" }],
    });
    expect(third?.media).toEqual([
      {
        kind: "video",
        src: "https://pbs.twimg.com/amplify_video_thumb/1800/img/VIDEOPOSTER.jpg",
        alt: "Embedded video",
      },
    ]);
    expect(fourth?.text).toEqual([
      [
        { text: "Finally, the longer version is on my blog: " },
        { text: "https://example.com/legacy-code-respect", href: "https://t.co/ARTICLE" },
      ],
    ]);
    expect(fourth?.card).toEqual({ url: "https://t.co/ARTICLE", title: "example.com" });
  });

  it("selects the author's unbroken run of posts, from any post in it", () => {
    const posts = readXPosts(parseDocument(fixture("signed-in-thread.html")));
    const ids = (url: string) => selectThread(posts, url).map((post) => post.id.slice(-1));
    expect(ids(THREAD)).toEqual(["1", "2", "3", "4"]);
    expect(ids("https://x.com/adalovelace/status/1900000000000000003")).toEqual([
      "1",
      "2",
      "3",
      "4",
    ]);
    expect(threadEnded(posts, THREAD)).toBe(true);
    expect(threadEnded(posts.slice(0, 3), THREAD)).toBe(false);
  });

  it("merges posts read at different scroll positions in conversation order", () => {
    const posts = readXPosts(parseDocument(fixture("signed-in-thread.html")));
    const [a, b, c, d, e] = posts;
    if (!a || !b || !c || !d || !e) throw new Error("fixture changed");
    const merged = [
      [a, b],
      [b, c, d],
      [d, e],
    ].reduce(mergeXPosts, []);
    expect(merged.map((post) => post.id)).toEqual(posts.map((post) => post.id));
  });

  it("extracts a captured thread as one tweet item with quotes and media", async () => {
    const posts = readXPosts(parseDocument(fixture("signed-in-thread.html")));
    const html = renderXCapture(selectThread(posts, THREAD), THREAD);
    const result = await extract({ html, url: THREAD });
    expect(result.extractor.name).toBe("site-x");
    expect(result.type).toBe("tweet");
    expect(result.author).toBe("Ada Lovelace (@adalovelace)");
    expect(result.title).toBe(
      'Ada Lovelace on X: "A short thread on why legacy code deserves respect. 🧵"',
    );
    const text = contentText(result.blocks);
    for (const passage of [
      "First: it works.",
      "Ask before you delete it.",
      "we've always done it this way.",
      "A walkthrough of my notes:",
      "the longer version is on my blog",
    ])
      expect(text).toContain(passage);
    expect(text).not.toContain("test before you touch");
    expect(
      result.blocks
        .filter((block) => block.type === "image")
        .map((block) => block.type === "image" && block.src),
    ).toEqual([
      "https://pbs.twimg.com/media/DIAGRAM1?format=jpg&name=small",
      "https://pbs.twimg.com/amplify_video_thumb/1800/img/VIDEOPOSTER.jpg",
    ]);
    const quote = result.blocks.find((block) => block.type === "quote");
    expect(quote && contentText([quote])).toContain("Grace Hopper (@graceh)");
  });

  it("extracts an uncaptured signed-in page by reading the posts on it", async () => {
    const result = await extract({ html: fixture("signed-in-thread.html"), url: THREAD });
    expect(result.extractor.name).toBe("site-x");
    expect(contentText(result.blocks)).toContain("Ask before you delete it.");
  });

  it("reads X's signed-out page structure", async () => {
    const url = "https://x.com/fabianstelzer/status/1893632058049610185";
    const result = await extract({ html: fixture("signed-out-post.html"), url });
    expect(result.extractor.name).toBe("site-x");
    expect(result.type).toBe("tweet");
    expect(result.author).toBe("fabian (@fabianstelzer)");
    const text = contentText(result.blocks);
    expect(text).toContain("fascinating: you can insert glitch tokens into Grok 3");
    expect(text).toContain("for example, if you put FriedGangliaPartyTrap");
    expect(text).not.toContain("not part of the thread");
  });
});
