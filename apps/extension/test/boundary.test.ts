/**
 * The extension talks to the API only through the generated client (decision 204): no imports of
 * the API's code, and no network calls outside `src/api.ts`, which wraps the client.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const src = fileURLToPath(new URL("../src", import.meta.url));
const files = readdirSync(src).filter((name) => name.endsWith(".ts"));
const read = (name: string) => readFileSync(join(src, name), "utf8");

describe("the extension's boundary", () => {
  it("imports nothing from the API's internals", () => {
    const offenders = files.filter((name) =>
      /from\s+["'](?:[^"']*apps\/api\/|@library\/api(?!-client)|\.\.\/\.\.\/)/.test(read(name)),
    );
    expect(offenders).toEqual([]);
  });

  it("calls the API only through the generated client in api.ts", () => {
    const offenders = files.filter(
      (name) =>
        name !== "api.ts" && /\bfetch\(|XMLHttpRequest|sendBeacon|new EventSource/.test(read(name)),
    );
    expect(offenders).toEqual([]);
    expect(read("api.ts")).toContain('from "@library/api-client"');
  });
});
