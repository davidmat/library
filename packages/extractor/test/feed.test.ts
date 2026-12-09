/**
 * An entry's feed HTML as blocks (src/feed.ts, decision 431): what a feed sends never reaches a
 * reader as HTML, so scripts, handlers, forms and frames have nowhere to go.
 */
import { describe, expect, it } from "vitest";
import { feedBlocks } from "../src/feed";

describe("feed HTML to blocks", () => {
  const blocks = feedBlocks(
    `<script>alert(1)</script><style>p{}</style>
     <h2 onclick="steal()">A heading</h2>
     <p onmouseover="steal()">A <a href="/rel" onclick="x()">link</a>, a <a href="javascript:steal()">script link</a>.</p>
     <form action="https://evil.example.com"><input name="password"><button>Send</button></form>
     <iframe src="https://evil.example.com/frame"></iframe>
     <pre><code class="language-rust">fn main() {}</code></pre>
     <p><math><mi>x</mi><mo>=</mo><mn>1</mn></math></p>
     <img src="fig.png" alt="A figure">
     <img src="https://tracker.example.com/p.gif" width="1" height="1" alt="">
     <blockquote class="twitter-tweet"><a href="https://twitter.com/a/status/1"></a></blockquote>`,
    "https://blog.example.com/posts/one",
  );
  const json = JSON.stringify(blocks);

  it("keeps headings, links, code with its language, math and images", () => {
    expect(blocks.map((b) => b.type)).toEqual([
      "heading",
      "paragraph",
      "code",
      "paragraph",
      "image",
      "quote",
    ]);
    expect(json).toContain('"href":"https://blog.example.com/rel"');
    expect(blocks).toContainEqual({ type: "code", language: "rust", text: "fn main() {}" });
    expect(json).toContain('"math"');
    expect(json).toContain("https://blog.example.com/posts/fig.png");
    // An embedded post its script never filled is a link to it.
    expect(json).toContain("https://twitter.com/a/status/1");
  });

  it("drops scripts, handlers, forms, frames, script links and tracking pixels", () => {
    expect(json).not.toMatch(/alert|steal|onclick|onmouseover|evil|password|javascript:|tracker/);
  });
});
