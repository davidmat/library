/**
 * Draws every screen of the web app on the fixtures and saves a PNG per screen, size, theme and
 * state: `pnpm --filter @library/web screens [out dir] [screen name filter]`.
 * Used for the before and after pictures of design pull requests (milestone 15).
 */
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Page } from "playwright";
import { createServer } from "vite";

type State = "ready" | "empty" | "loading" | "error" | "signed-out";

interface Screen {
  name: string;
  path: string;
  states: State[];
  /** Something to do once the page is drawn, such as opening a dialog. */
  act?: (page: Page) => Promise<void>;
}

export const SCREENS: Screen[] = [
  { name: "library-reading", path: "/", states: ["ready", "empty", "loading", "error"] },
  { name: "library-reference", path: "/?shelf=reference", states: ["ready"] },
  { name: "library-stacks", path: "/?shelf=stacks", states: ["ready"] },
  { name: "library-all", path: "/?shelf=all", states: ["ready"] },
  {
    name: "add-dialog",
    path: "/",
    states: ["ready"],
    act: async (page) => {
      await page.getByRole("button", { name: /^Add/ }).first().click();
    },
  },
  { name: "reader-article", path: "/items/a1", states: ["ready", "loading", "error"] },
  { name: "reader-video", path: "/items/v1", states: ["ready"] },
  { name: "reader-failed", path: "/items/f1", states: ["ready"] },
  { name: "encyclopedia", path: "/encyclopedia", states: ["ready", "empty", "loading", "error"] },
  { name: "encyclopedia-kind", path: "/encyclopedia?kind=concept", states: ["ready"] },
  { name: "encyclopedia-page", path: "/encyclopedia/pg1", states: ["ready", "loading", "error"] },
  { name: "collections", path: "/collections", states: ["ready", "empty"] },
  { name: "collection", path: "/collections/c1", states: ["ready", "empty"] },
  { name: "chat", path: "/chat", states: ["ready", "empty", "error"] },
  { name: "bulletin", path: "/bulletin", states: ["ready", "empty", "error"] },
  { name: "desk", path: "/desk", states: ["ready", "empty"] },
  { name: "draft", path: "/desk/drafts/dr1", states: ["ready"] },
  {
    name: "search",
    path: "/search",
    states: ["ready", "empty"],
    act: async (page) => {
      const box = page.getByRole("searchbox").or(page.getByRole("textbox")).first();
      await box.fill("agent undo");
      await box.press("Enter");
    },
  },
  { name: "periodicals", path: "/periodicals", states: ["ready", "empty", "error"] },
  { name: "membership", path: "/membership", states: ["ready"] },
  { name: "activity", path: "/activity", states: ["ready", "empty"] },
  { name: "deleted", path: "/deleted", states: ["ready", "empty"] },
  { name: "admin", path: "/admin", states: ["ready"] },
  { name: "sign-in", path: "/", states: ["signed-out"] },
  { name: "register", path: "/register#invite=demo", states: ["signed-out"] },
];

const SIZES = {
  desktop: { width: 1440, height: 900 },
  phone: { width: 390, height: 844 },
} as const;

async function main() {
  const [outArg, filter] = process.argv.slice(2);
  const out = resolve(outArg ?? "screens-out");
  mkdirSync(out, { recursive: true });
  const root = fileURLToPath(new URL("..", import.meta.url));
  const server = await createServer({
    root,
    mode: "screens",
    configFile: join(root, "vite.config.ts"),
    server: { port: 5199, strictPort: true },
    logLevel: "error",
  });
  await server.listen();
  const browser = await chromium.launch(
    process.env.PLAYWRIGHT_CHROMIUM_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH }
      : {},
  );
  try {
    for (const screen of SCREENS.filter((s) => !filter || s.name.includes(filter))) {
      for (const [size, viewport] of Object.entries(SIZES)) {
        for (const theme of ["light", "dark"] as const) {
          for (const state of screen.states) {
            const page = await browser.newPage({
              viewport,
              colorScheme: theme,
              deviceScaleFactor: 1,
            });
            await page.clock.setFixedTime(new Date("2026-12-09T09:00:00Z"));
            await page.addInitScript((s) => localStorage.setItem("screens.state", s), state);
            await page.goto(`http://localhost:5199${screen.path}`);
            await page.waitForLoadState("networkidle");
            await screen.act?.(page);
            await page.waitForTimeout(400);
            const file = `${screen.name}--${size}-${theme}${state === "ready" ? "" : `--${state}`}.png`;
            await page.screenshot({ path: join(out, file) });
            await page.close();
            console.log(file);
          }
        }
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
}

await main();
