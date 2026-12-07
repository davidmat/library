import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** The extension and the native apps' web view embed this package, so it stands alone. */
describe("package boundaries", () => {
  const root = process.cwd();

  it("does not depend on the web app or a UI framework", () => {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
    };
    const runtime = Object.keys(pkg.dependencies ?? {});
    expect(runtime).not.toContain("@library/web");
    for (const name of runtime) expect(name).not.toMatch(/^(react|react-dom|@tanstack\/)/);
  });

  it("imports nothing from the apps", () => {
    const sources = readdirSync(join(root, "src")).filter((f) => f.endsWith(".ts"));
    expect(sources.length).toBeGreaterThan(0);
    for (const file of sources) {
      const text = readFileSync(join(root, "src", file), "utf8");
      const imports = [...text.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1] as string);
      for (const spec of imports) {
        expect(spec, `${file} imports ${spec}`).not.toMatch(/apps\/|@library\/web|^react/);
      }
    }
  });
});
