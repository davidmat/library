import type { ReactNode } from "react";

/**
 * A Chat answer as the models write it: short paragraphs, `-` or `1.` lists, `**bold**`,
 * `*emphasis*` and `` `code` ``, with `#` headings read as bold lines. Built as elements, never
 * as HTML, so nothing in the text can become markup (acceptance round 1: answers showed raw `**`).
 */
export function ChatText({ text, className }: { text: string; className?: string }) {
  const blocks = text.replace(/\r\n/g, "\n").split(/\n{2,}/);
  return (
    <div className={className}>
      {blocks.map((block, b) => {
        const lines = block.split("\n").filter((l) => l.trim());
        if (!lines.length) return null;
        const bullet = /^\s*[-*•]\s+/;
        const numbered = /^\s*\d+[.)]\s+/;
        const out: ReactNode[] = [];
        let list: { ordered: boolean; items: string[] } | null = null;
        let para: string[] = [];
        const flushPara = () => {
          if (para.length)
            out.push(
              <p key={`p${out.length}`}>
                {para.map((l, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: lines of fixed text.
                  <span key={i}>
                    {i ? <br /> : null}
                    {inline(l)}
                  </span>
                ))}
              </p>,
            );
          para = [];
        };
        const flushList = () => {
          if (!list) return;
          const items = list.items.map((item, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: items of fixed text.
            <li key={i}>{inline(item)}</li>
          ));
          out.push(
            list.ordered ? (
              <ol key={`l${out.length}`}>{items}</ol>
            ) : (
              <ul key={`l${out.length}`}>{items}</ul>
            ),
          );
          list = null;
        };
        for (const line of lines) {
          const ordered = numbered.test(line);
          if (bullet.test(line) || ordered) {
            flushPara();
            if (!list || list.ordered !== ordered) {
              flushList();
              list = { ordered, items: [] };
            }
            list.items.push(line.replace(ordered ? numbered : bullet, ""));
          } else if (/^\s*#{1,6}\s+/.test(line)) {
            flushPara();
            flushList();
            out.push(
              <p key={`h${out.length}`}>
                <strong>{inline(line.replace(/^\s*#{1,6}\s+/, ""))}</strong>
              </p>,
            );
          } else if (list && /^\s{2,}\S/.test(line)) {
            // A wrapped list item continues on the next line.
            list.items[list.items.length - 1] += ` ${line.trim()}`;
          } else {
            flushList();
            para.push(line);
          }
        }
        flushPara();
        flushList();
        // biome-ignore lint/suspicious/noArrayIndexKey: blocks of fixed text.
        return <div key={b}>{out}</div>;
      })}
    </div>
  );
}

/** `**bold**`, `*em*` or `_em_`, and `` `code` `` inside a line. */
export function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|(?<!\w)_[^_\s][^_]*_(?!\w))/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const token = match[0];
    const key = `${at}`;
    if (token.startsWith("**")) out.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith("`")) out.push(<code key={key}>{token.slice(1, -1)}</code>);
    else out.push(<em key={key}>{token.slice(1, -1)}</em>);
    last = at + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
