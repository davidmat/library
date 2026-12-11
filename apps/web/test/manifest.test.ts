// @vitest-environment node
/**
 * The web app manifest (epic #131, part 1; decision 520): what it names exists, and the build
 * writes it with the environment's name. The browser side (shortcuts opening their screens) is
 * in `install.test.ts`.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { afterAll, describe, expect, it, vi } from "vitest";
import { MANIFEST_PATH, SCREENSHOTS, webManifest } from "../manifest.ts";

vi.setConfig({ testTimeout: 120_000 });

const root = fileURLToPath(new URL("..", import.meta.url));
const publicFile = (src: string) => join(root, "public", src);

/** Width and height of a PNG, from its header. */
function pngSize(path: string): string {
  const bytes = readFileSync(path);
  expect(bytes.subarray(1, 4).toString("ascii")).toBe("PNG");
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}

/** The app's route paths, from the router's generated tree. */
function routePaths(): Set<string> {
  const tree = readFileSync(join(root, "src/routeTree.gen.ts"), "utf8");
  return new Set([...tree.matchAll(/fullPath: '([^']+)'/g)].map((m) => m[1] as string));
}

describe("the web app manifest", () => {
  const manifest = webManifest();

  it("has an id, a scope, a description, four shortcuts, screenshots and a launch handler", () => {
    expect(manifest.id).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.start_url).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.description.length).toBeGreaterThan(20);
    expect(manifest.shortcuts.map((s) => [s.name, s.url])).toEqual([
      ["Add", "/share"],
      ["Search", "/search"],
      ["Chat", "/chat"],
      ["Periodicals", "/periodicals"],
    ]);
    expect(manifest.screenshots.map((s) => s.form_factor)).toEqual(["wide", "narrow"]);
    expect(manifest.launch_handler).toEqual({ client_mode: ["navigate-existing", "auto"] });
  });

  it("names only paths, each a screen of the app", () => {
    const routes = routePaths();
    const addresses = [
      manifest.id,
      manifest.scope,
      manifest.start_url,
      ...manifest.shortcuts.map((s) => s.url),
    ];
    for (const address of addresses) {
      expect(address.startsWith("/") && !address.startsWith("//"), `${address} is a path`).toBe(
        true,
      );
      expect(routes.has(address), `${address} is a route`).toBe(true);
    }
  });

  it("names only files that exist, at the sizes it gives", () => {
    const images = [
      ...manifest.icons,
      ...manifest.shortcuts.flatMap((s) => s.icons),
      ...manifest.screenshots,
    ];
    for (const image of images) {
      expect(image.src, image.src).toMatch(/^\/[a-z0-9/_-]+\.png$/);
      expect(existsSync(publicFile(image.src)), `${image.src} exists`).toBe(true);
      expect(pngSize(publicFile(image.src)), image.src).toBe(image.sizes);
    }
    expect(manifest.icons.map((i) => i.src)).toEqual([
      "/icon-192.png",
      "/icon-512.png",
      "/icon-maskable-512.png",
    ]);
    expect(manifest.icons.at(-1)).toMatchObject({ purpose: "maskable" });
    // The screenshots are drawn from the screens harness (`pnpm manifest-screenshots`).
    expect(SCREENSHOTS.every((s) => s.screen === "library-reading")).toBe(true);
  });
});

describe("the build", () => {
  const out: string[] = [];
  afterAll(() => {
    for (const dir of out) rmSync(dir, { recursive: true, force: true });
  });

  async function built(name?: string) {
    const dir = mkdtempSync(join(tmpdir(), "library-web-"));
    out.push(dir);
    const before = process.env.VITE_APP_NAME;
    if (name === undefined) delete process.env.VITE_APP_NAME;
    else process.env.VITE_APP_NAME = name;
    try {
      await build({
        root,
        configFile: join(root, "vite.config.ts"),
        logLevel: "error",
        build: { outDir: dir, emptyOutDir: true },
      });
    } finally {
      if (before === undefined) delete process.env.VITE_APP_NAME;
      else process.env.VITE_APP_NAME = before;
    }
    return {
      manifest: JSON.parse(readFileSync(join(dir, MANIFEST_PATH), "utf8")) as { name: string },
      html: readFileSync(join(dir, "index.html"), "utf8"),
    };
  }

  it('writes a manifest named "Ink & Wit staging" for staging and "Ink & Wit" for production', async () => {
    const staging = await built("Ink & Wit staging");
    expect(staging.manifest.name).toBe("Ink & Wit staging");
    expect(staging.html).toContain(
      '<meta name="apple-mobile-web-app-title" content="Ink &amp; Wit staging"',
    );
    expect(staging.html).toContain('href="/manifest.webmanifest"');

    const production = await built("Ink & Wit");
    expect(production.manifest).toEqual(webManifest("Ink & Wit"));
    expect(production.html).toContain('content="Ink &amp; Wit"');

    // A build without the variable (a local one) is named as production.
    expect((await built()).manifest.name).toBe("Ink & Wit");
  });
});
