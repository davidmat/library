import type { Block } from "@library/schema";

export const CODE =
  // biome-ignore lint/suspicious/noTemplateCurlyInString: JavaScript source held as data
  'function greet(name) {\n  if (!name) {\n    return "hello";\n  }\n\treturn `hello ${name}`;\n}';

/** One of every block type, with marks, links, line breaks and inline math. */
export const ALL_BLOCKS: Block[] = [
  { type: "heading", level: 2, content: [{ text: "A heading" }] },
  {
    type: "paragraph",
    content: [
      { text: "Plain, " },
      { text: "bold", marks: ["bold"] },
      { text: " and " },
      { text: "linked code", marks: ["code"], href: "https://example.com/" },
      { text: ", then " },
      { math: "e^{i\\pi}+1=0" },
      { text: " and a\nline break." },
    ],
  },
  { type: "code", language: "js", text: CODE },
  { type: "code", language: null, text: "plain text\n  indented" },
  {
    type: "list",
    ordered: true,
    start: 3,
    items: [
      [{ type: "paragraph", content: [{ text: "First item" }] }],
      [
        { type: "paragraph", content: [{ text: "Second item" }] },
        {
          type: "list",
          ordered: false,
          items: [[{ type: "paragraph", content: [{ text: "Nested" }] }]],
        },
      ],
    ],
  },
  { type: "quote", blocks: [{ type: "paragraph", content: [{ text: "A quoted line." }] }] },
  {
    type: "image",
    src: "https://example.com/a.png",
    alt: "A picture",
    caption: [{ text: "Its caption" }],
  },
  { type: "image", src: "https://example.com/b.png", alt: "No caption" },
  {
    type: "table",
    rows: [
      {
        cells: [
          { header: true, content: [{ text: "Name" }] },
          { header: true, content: [{ text: "Value" }] },
        ],
      },
      {
        cells: [
          { header: false, content: [{ text: "x" }] },
          { header: false, content: [{ text: "42" }] },
        ],
      },
    ],
  },
  { type: "math", latex: "\\int_0^1 x\\,dx = \\tfrac12" },
  { type: "paragraph", content: [{ text: "The end." }] },
];
