import type { Block } from "@library/schema";

/** Every text run of some blocks, joined by line breaks (enough for "contains" checks). */
export function contentText(blocks: Block[]): string {
  const out: string[] = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === "object")
      for (const [key, inner] of Object.entries(value))
        if (key === "text" && typeof inner === "string") out.push(inner);
        else visit(inner);
  };
  visit(blocks);
  return out.join("\n");
}
