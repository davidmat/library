/**
 * Page clean-up that runs before the generic extractors (src/dom.ts), code block text
 * (src/blocks.ts) and the MathML-to-LaTeX conversion (src/mathml.ts). The corpus covers these
 * on real pages; these tests pin each rule on a small page.
 */
import { describe, expect, it } from "vitest";
import { codeLanguage, codeText } from "../src/blocks";
import { parseDocument, prepareForExtraction } from "../src/dom";
import { mathmlToLatex } from "../src/mathml";

const prepared = (body: string) => {
  const document = parseDocument(`<html><body>${body}</body></html>`);
  prepareForExtraction(document);
  return document;
};

describe("code block text", () => {
  it("drops trailing spaces and Twoslash query lines", () => {
    const document = parseDocument(
      `<pre class="twoslash"><code><div class="line">let x = 1;   </div><div class="meta-line">let x: number</div><div class="line">x = 2;</div></code></pre>`,
    );
    expect(codeText(document.querySelector("pre") as Element)).toBe("let x = 1;\nx = 2;");
  });

  it("keeps blank lines from the page's own line breaks", () => {
    const document = parseDocument("<pre><code>a\n\n\nb\n</code></pre>");
    expect(codeText(document.querySelector("pre") as Element)).toBe("a\n\n\nb");
  });

  it("reads the language from GitHub's grammar class without the dialect", () => {
    const document = parseDocument(
      `<div class="highlight highlight-text-html-basic"><pre>&lt;p&gt;</pre></div>`,
    );
    expect(codeLanguage(document.querySelector("pre") as Element)).toBe("html");
  });
});

describe("page clean-up", () => {
  it("removes hidden copies of a code block", () => {
    const document = prepared(`<pre hidden>copy</pre><pre><code>shown</code></pre>`);
    expect(Array.from(document.querySelectorAll("pre")).map((pre) => pre.textContent)).toEqual([
      "shown",
    ]);
  });

  it("turns Ace editor lines into one code block without the line numbers", () => {
    const document = prepared(
      `<pre><code class="ace_editor"><div class="ace_gutter">12</div><div class="ace_text-layer"><div class="ace_line">fn main() {</div><div class="ace_line">}</div></div></code></pre>`,
    );
    expect(document.querySelector("pre code")?.textContent).toBe("fn main() {\n}");
  });

  it("sets a bare <code> in a <figure> as a code block", () => {
    const document = prepared(`<figure data-lang="rust"><code>let x;\nx = 1;</code></figure>`);
    expect(document.querySelector("figure > pre > code")?.textContent).toBe("let x;\nx = 1;");
  });

  it("keeps a heading's words when they link to the heading itself", () => {
    const document = prepared(
      `<h3 id="ex"><a href="#ex">example 3: </a><a href="/x">x.org</a></h3>`,
    );
    expect(document.querySelector("h3")?.textContent).toBe("example 3: x.org");
    expect(document.querySelector('h3 a[href="#ex"]')).toBeNull();
  });

  it("keeps a heading whose id starts with ad-", () => {
    const document = prepared(`<h4 id="ad-hoc-tools">Ad-hoc tools</h4>`);
    expect(document.querySelector("h4")?.hasAttribute("id")).toBe(false);
  });

  it("removes a byline set inside the title heading", () => {
    const document = prepared(`<h1>Version SAT<div class="when">Posted on Tuesday.</div></h1>`);
    expect(document.querySelector("h1")?.textContent).toBe("Version SAT");
  });

  it("removes icon-font glyphs, pagers and edit links", () => {
    const document = prepared(
      `<span class="language-tag"></span><dl><dt>Next post ↑</dt><dd><a href="/n">N</a></dd></dl><a href="https://github.com/o/r/edit/main/a.md">Edit this page</a><p>Text</p>`,
    );
    expect(document.body.textContent?.trim()).toBe("Text");
  });

  it("drops a rendered preview set beside an example's code", () => {
    const document = prepared(
      `<figure><div class="not-prose"><p>198 others</p></div><div><pre><code>&lt;div&gt;</code></pre></div></figure>`,
    );
    expect(document.querySelector("figure")?.textContent).toBe("<div>");
  });

  it("puts a code block's file name before it", () => {
    const document = prepared(
      `<figure><span class="file-name">Filename: src/lib.rs</span><pre><code>fn a() {}</code></pre></figure>`,
    );
    expect(document.querySelector("figure > p")?.textContent).toBe("Filename: src/lib.rs");
  });
});

describe("MathML to LaTeX", () => {
  const latex = (markup: string) =>
    mathmlToLatex(
      parseDocument(`<html><body><math>${markup}</math></body></html>`).querySelector(
        "math",
      ) as Element,
    );

  it("writes fractions, scripts and Greek letters", () => {
    expect(latex("<mfrac><mn>1</mn><mi>n</mi></mfrac>")).toBe("\\frac{1}{n}");
    expect(latex("<msup><mi>e</mi><mrow><mi>i</mi><mi>θ</mi></mrow></msup>")).toBe("e^{i\\theta}");
    expect(latex("<msub><mi>x</mi><mn>1</mn></msub>")).toBe("x_1");
  });

  it("writes square roots and function names", () => {
    expect(latex("<msqrt><mi>x</mi></msqrt>")).toBe("\\sqrt{x}");
    expect(latex("<mi>sin</mi><mi>x</mi>")).toBe("\\sin x");
  });
});
