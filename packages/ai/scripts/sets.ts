/**
 * Builds the evaluation sets of the workloads scored on required content: repair (corpus pages
 * and their expected Markdown), watch (videos and what they say) and agent (questions over a small
 * library, answered with citations).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { MentionSet } from "../src/eval/index.ts";
import { REPAIR_INPUT_LIMIT, REPAIR_PROMPT } from "../src/repair.ts";

const here = dirname(fileURLToPath(import.meta.url));
const EVAL_DIR = join(here, "..", "eval");
const CORPUS_DIR = join(here, "..", "..", "..", "corpus");

const read = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;

/** The page without scripts, styles and comments, as the repair stage would send it. */
export function trimHtml(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\s+/g, " ")
    .slice(0, REPAIR_INPUT_LIMIT);
}

/** Up to `count` prose and code lines of the expected Markdown, spread over the page. */
export function sampleLines(markdown: string, count: number): string[] {
  const lines = markdown
    .split("\n")
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 30 &&
        !line.startsWith("```") &&
        !line.startsWith("|") &&
        !line.startsWith("!["),
    )
    .map((line) =>
      line.replace(/^([-*+]|\d+\.|#+|>)\s+/, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1"),
    )
    .map((line) => line.slice(0, 60));
  if (lines.length <= count) return lines;
  const step = lines.length / count;
  return Array.from({ length: count }, (_, i) => lines[Math.floor(i * step)] as string);
}

export function loadMentionSet(workload: string): MentionSet {
  if (workload === "repair") {
    const { cases } = read<{ cases: { slug: string }[] }>(join(EVAL_DIR, "repair.json"));
    return {
      cases: cases.map(({ slug }) => {
        const meta = read<{ url: string }>(join(CORPUS_DIR, slug, "meta.json"));
        return {
          id: slug,
          messages: [
            { role: "system", content: REPAIR_PROMPT },
            {
              role: "user",
              content: `URL: ${meta.url}\n\n${trimHtml(readFileSync(join(CORPUS_DIR, slug, "source.html"), "utf8"))}`,
            },
          ],
          mentions: sampleLines(readFileSync(join(CORPUS_DIR, slug, "expected.md"), "utf8"), 12),
        };
      }),
    };
  }
  if (workload === "watch") {
    const { cases } = read<{ cases: { id: string; url: string; mentions: string[] }[] }>(
      join(EVAL_DIR, "watch.json"),
    );
    return {
      cases: cases.map((c) => ({
        id: c.id,
        messages: [
          {
            role: "system",
            content:
              "You watch videos for a personal library. Describe what is said and shown, in order, with the main claims, names and on-screen text.",
          },
          { role: "user", content: c.url },
        ],
        mentions: c.mentions,
      })),
    };
  }
  if (workload === "agent") {
    const { library, cases } = read<{
      library: { id: string; title: string; text: string }[];
      cases: { id: string; question: string; cite: string[]; mentions: string[] }[];
    }>(join(EVAL_DIR, "agent.json"));
    const shelf = library.map((item) => `[${item.id}] ${item.title}\n${item.text}`).join("\n\n");
    return {
      cases: cases.map((c) => ({
        id: c.id,
        messages: [
          {
            role: "system",
            content: `You are the Librarian of the owner's personal library. Answer from the library only, citing items as [id] after each claim. If the library does not say, say so.\n\nThe library:\n${shelf}`,
          },
          { role: "user", content: c.question },
        ],
        mentions: [...c.cite.map((id) => `[${id}]`), ...c.mentions],
      })),
    };
  }
  throw new Error(`no mention set for ${workload}`);
}
