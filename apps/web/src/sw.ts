/**
 * The web app's service worker (epic #131, part 2; decisions 482 and 524), bundled by
 * `sw-plugin.ts` with the build's file list and version written in.
 *
 * - The app's own files are kept on the device at install, so the app opens at once and without
 *   a network. A navigation is answered with the kept `index.html`; files over 500 KB are kept
 *   the first time they are used.
 * - A new version waits: it takes over when no window of the old one is left, or when the app
 *   asks (Reload on "A new version is ready"). The previous version's files are kept too, so a
 *   window still on it can open a screen it had not loaded yet.
 * - Requests to the API and other sites are not touched.
 * - Built with `VITE_SERVICE_WORKER=off`, it removes its caches and itself instead.
 */
/// <reference lib="webworker" />

// A module, so that `self` below is the service worker's own scope.
export type {};

declare const self: ServiceWorkerGlobalScope;
declare const __SW_OFF__: boolean;
declare const __SW_VERSION__: string;
declare const __SW_PRECACHE__: string[];

const PREFIX = "library-shell-";
const SHELL = `${PREFIX}${__SW_VERSION__}`;

if (__SW_OFF__) {
  self.addEventListener("install", () => {
    void self.skipWaiting();
  });
  self.addEventListener("activate", (event) => {
    event.waitUntil(
      (async () => {
        for (const key of await caches.keys()) {
          if (key.startsWith("library-")) await caches.delete(key);
        }
        await self.registration.unregister();
      })(),
    );
  });
} else {
  self.addEventListener("install", (event) => {
    event.waitUntil(
      caches
        .open(SHELL)
        .then((cache) =>
          cache.addAll(__SW_PRECACHE__.map((url) => new Request(url, { cache: "reload" }))),
        ),
    );
  });

  self.addEventListener("activate", (event) => {
    event.waitUntil(
      (async () => {
        // Keep this version's files and the one before (caches.keys() lists oldest first).
        const shells = (await caches.keys()).filter((key) => key.startsWith(PREFIX));
        const keep = new Set([SHELL, ...shells.filter((key) => key !== SHELL).slice(-1)]);
        for (const key of shells) if (!keep.has(key)) await caches.delete(key);
        await self.clients.claim();
      })(),
    );
  });

  self.addEventListener("message", (event) => {
    if ((event.data as { type?: string } | null)?.type === "skip-waiting") {
      void self.skipWaiting();
    }
  });

  self.addEventListener("fetch", (event) => {
    const request = event.request;
    if (request.method !== "GET") return;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin || url.pathname === "/sw.js") return;
    if (request.mode === "navigate" && !/\.[a-z0-9]+$/i.test(url.pathname)) {
      event.respondWith(navigation(request));
    } else {
      event.respondWith(file(request, url));
    }
  });
}

/** Any screen of the app: the kept index.html, else the network. */
async function navigation(request: Request): Promise<Response> {
  const shell = await (await caches.open(SHELL)).match("/");
  return shell ?? fetch(request);
}

/** A file of the app: kept (this version or the one before), else fetched and kept. */
async function file(request: Request, url: URL): Promise<Response> {
  const kept = await caches.match(request);
  if (kept) return kept;
  const response = await fetch(request);
  if (response.ok && url.pathname.startsWith("/assets/")) {
    const cache = await caches.open(SHELL);
    await cache.put(request, response.clone());
  }
  return response;
}
