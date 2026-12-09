import { describe, expect, it } from "vitest";
import { extractEpub } from "../src/epub";
import { makeEpub, sampleBook } from "./make-epub";

describe("EPUB extraction", () => {
  it("reads the chapters in spine order as content blocks, with the book's metadata", () => {
    const book = extractEpub(sampleBook());
    expect(book.title).toBe("A Quiet Library");
    expect(book.author).toBe("Ann Author");
    expect(book.language).toBe("en");
    expect(book.blocks).toEqual([
      { type: "heading", level: 1, content: [{ text: "Chapter One" }] },
      {
        type: "paragraph",
        content: [
          { text: "It was a " },
          { text: "quiet", marks: ["italic"] },
          { text: " library, and the next room was quieter." },
        ],
      },
      { type: "image", src: "epub-image:1-cover.jpg", alt: "cover" },
      { type: "heading", level: 1, content: [{ text: "Chapter Two" }] },
      { type: "code", language: "python", text: "def shelve(book):\n    return book" },
      { type: "quote", blocks: [{ type: "paragraph", content: [{ text: "Read slowly." }] }] },
    ]);
  });

  it("keeps the book's images with their bytes (decision 217)", () => {
    const book = extractEpub(sampleBook());
    expect(book.images).toEqual([
      { name: "1-cover.jpg", mediaType: "image/jpeg", data: new Uint8Array([0xff, 0xd8, 0xff]) },
    ]);
  });

  it("reads a book whose image address has a malformed escape", () => {
    const book = extractEpub(
      makeEpub(
        [
          {
            file: "one.xhtml",
            html: `<h1>One</h1><p>Text.</p><p><img src="a%zz.png" alt="broken"/></p><p><img src="../images/cover.jpg" alt="cover"/></p>`,
          },
        ],
        { title: "Broken", author: "A", language: "en" },
      ),
    );
    expect(book.images.map((i) => i.name)).toEqual(["1-cover.jpg"]);
    expect(book.blocks.filter((b) => b.type === "image")).toHaveLength(1);
  });

  it("refuses a file that is not an EPUB", () => {
    expect(() => extractEpub(new Uint8Array([1, 2, 3]))).toThrow();
  });
});
