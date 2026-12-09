/**
 * When what a source says was true (decision 327): the day the item says it was published, or,
 * when it gives none, the day it was saved; for the owner's note, the day they wrote it. Compile
 * runs see each source's day, so a page can say "as of" for a claim that can change, and upkeep
 * is told which pages rest on sources far apart in time, where an older claim may be superseded.
 */
import type { CitationAsOf } from "@library/schema";

/** Sources further apart than this make a page worth checking for superseded claims. */
export const SPREAD_DAYS = 365;

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** A source's day, from its item's publication day, its saved time, or a note's written time. */
export function asOfOf(source: {
  publishedOn: string | null;
  savedAt: number | null;
  notedAt?: number | null;
}): CitationAsOf | null {
  if (source.notedAt) return { day: day(source.notedAt), basis: "written" };
  if (source.publishedOn) return { day: source.publishedOn, basis: "published" };
  if (source.savedAt) return { day: day(source.savedAt), basis: "saved" };
  return null;
}

/** How a model is shown a source's day (compile runs and read_page). */
export function asOfLabel(asOf: CitationAsOf | null): string {
  if (!asOf) return "date unknown";
  if (asOf.basis === "published") return `published ${asOf.day}`;
  if (asOf.basis === "written") return `the owner wrote it ${asOf.day}`;
  // A saved day is only when the owner kept the source, not when what it says was true.
  return "date unknown";
}

/** The oldest and newest day among sources, and the days between them. */
export function spread(days: (string | null | undefined)[]): {
  oldest: string;
  newest: string;
  days: number;
} | null {
  const known = days.filter((d): d is string => !!d).sort();
  const oldest = known[0];
  const newest = known.at(-1);
  if (!oldest || !newest) return null;
  return {
    oldest,
    newest,
    days: Math.round((Date.parse(newest) - Date.parse(oldest)) / 86_400_000),
  };
}
