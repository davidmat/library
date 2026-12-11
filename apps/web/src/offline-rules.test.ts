import { describe, expect, it } from "vitest";
import { isFileRoute, isUserCache, keptRoute, NEVER_KEPT, userCaches } from "./offline-rules";

describe("what is kept for reading offline", () => {
  it("keeps every API read but the never-kept routes", () => {
    for (const path of ["/items", "/items/a1/content", "/me", "/shelves", "/bulletin", "/pages/p1"])
      expect(keptRoute(path), path).toBe(true);
    for (const prefix of NEVER_KEPT) {
      expect(keptRoute(prefix), prefix).toBe(false);
      expect(keptRoute(`${prefix}/x`), `${prefix}/x`).toBe(false);
    }
    expect(keptRoute("/chat/m1/stream")).toBe(false);
    // A prefix is a whole segment: /searches would be kept.
    expect(keptRoute("/searches")).toBe(true);
  });

  it("tells an item's files from its answers", () => {
    expect(isFileRoute("/items/a1/file")).toBe(true);
    expect(isFileRoute("/items/a1/assets/cover.png")).toBe(true);
    expect(isFileRoute("/items/a1/content")).toBe(false);
  });

  it("names one user's caches, and never the app's own", () => {
    expect(userCaches("u1")).toEqual(["library-api-u1", "library-files-u1", "library-images-u1"]);
    expect(userCaches("u1").every(isUserCache)).toBe(true);
    expect(isUserCache("library-shell-abc")).toBe(false);
    expect(isUserCache("library-meta")).toBe(false);
  });
});
