import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extract } from "../src/index";
import { jsonAfter } from "../src/sites/youtube";
import { contentText } from "./text";

const fixture = (name: string) =>
  readFileSync(new URL(`fixtures/youtube/${name}`, import.meta.url), "utf8");

describe("YouTube", () => {
  it("makes a video item from a fetched watch page", async () => {
    const result = await extract({
      html: fixture("watch-fetched.html"),
      url: "https://www.youtube.com/watch?v=abcDEF12345&t=42s",
    });
    expect(result.extractor.name).toBe("site-youtube");
    expect(result.type).toBe("video");
    expect(result.title).toBe("How SQLite Is Tested");
    expect(result.author).toBe("SQLite Talks");
    const text = contentText(result.blocks);
    expect(text).toContain('3:10 TH3 and "100% MC/DC" coverage');
    expect(result.blocks[1]).toMatchObject({
      type: "image",
      src: "https://i.ytimg.com/vi/abcDEF12345/hqdefault.jpg",
    });
  });

  it("reads the video on screen, not the stale data of the first video opened in the tab", async () => {
    const result = await extract({
      html: fixture("watch-rendered-after-navigation.html"),
      url: "https://www.youtube.com/watch?v=zyx98765432",
    });
    expect(result.type).toBe("video");
    expect(result.title).toBe("Designing Data-Intensive Applications, a review");
    expect(result.author).toBe("Book Club");
    expect(contentText(result.blocks)).toContain("Part one covers reliability");
    expect(contentText(result.blocks)).not.toContain("SQLite");
  });

  it("treats youtu.be and Shorts links as videos", async () => {
    for (const url of [
      "https://youtu.be/abcDEF12345",
      "https://www.youtube.com/shorts/abcDEF12345",
    ]) {
      const result = await extract({ html: fixture("watch-fetched.html"), url });
      expect(result.type).toBe("video");
    }
  });

  it("reads JSON after a marker without being fooled by braces in strings", () => {
    expect(jsonAfter('x = {"a":"}{","b":{"c":1}};', "x =")).toEqual({ a: "}{", b: { c: 1 } });
    expect(jsonAfter("nothing here", "x =")).toBeNull();
  });
});
