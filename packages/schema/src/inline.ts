/** Helpers on content that need no validation library, so browser bundles can leave zod out. */
import type { Inline } from "./content";

/** Plain text of a run of inlines, as a reader would select it. */
export function inlineText(content: Inline[]): string {
  return content.map((part) => ("math" in part ? part.math : part.text)).join("");
}
