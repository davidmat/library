/**
 * What the web app keeps on the device for reading offline, and under which names (epic #131,
 * part 3; decisions 483 and 525). Shared by the service worker (`sw.ts`), the app and the tests,
 * so the never-kept list is one constant.
 */

/** API routes whose answers are never kept: a new route is kept unless it is named here. */
export const NEVER_KEPT = [
  "/auth",
  "/admin",
  "/chat",
  "/search",
  "/webmcp",
  "/usage",
  "/assistant-sign-in",
  "/bench-sign-in",
] as const;

export function keptRoute(path: string): boolean {
  return !NEVER_KEPT.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

/** An item's stored file (a PDF's or an EPUB's original) or a picture kept from it. */
export function isFileRoute(path: string): boolean {
  return /^\/items\/[^/]+\/(file|assets\/[^/]+)$/.test(path);
}

/** The newest items of the Reading shelf that are kept ahead of reading. */
export const READING_AHEAD = 100;
/** The largest file kept, and how much the files may take in all. */
export const FILE_LIMIT = 25 * 1024 * 1024;
export const FILES_LIMIT = 500 * 1024 * 1024;
/** How many article pictures are kept; the oldest go first. */
export const IMAGES_LIMIT = 1500;

/** What a screen says when the network is away and nothing is kept for it. */
export const OFFLINE_MESSAGE = "You are offline, and this is not kept on this device.";

/** The caches that hold one user's copies: API answers, files and pictures. */
export const userCaches = (user: string) =>
  [`library-api-${user}`, `library-files-${user}`, `library-images-${user}`] as const;

/** True for a cache that holds some user's copies (never the app's own files). */
export const isUserCache = (name: string) => /^library-(api|files|images)-/.test(name);
