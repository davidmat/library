/**
 * The screen harness (decision 293): every screen of the web app with its states, served on the
 * fixtures by Vite in the `screens` mode and opened in Playwright's Chromium. `shoot.ts` saves
 * pictures of them; `test/a11y.test.ts` checks them for contrast and keyboard use.
 */

import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Browser, chromium, type Page } from "playwright";
import { createServer, type ViteDevServer } from "vite";
export type State = "ready" | "empty" | "loading" | "error" | "signed-out";

export interface Screen {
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
  {
    name: "account-menu",
    path: "/",
    states: ["ready"],
    act: async (page) => {
      // On a phone the account button is in the More drawer.
      const more = page.getByRole("button", { name: "More", exact: true });
      if (await more.isVisible()) await more.click();
      await page.locator(".account-button").click();
    },
  },
  { name: "reader-article", path: "/items/a1", states: ["ready", "loading", "error"] },
  {
    name: "reader-link",
    path: "/items/a1",
    states: ["ready"],
    act: async (page) => {
      await page.locator('[data-testid="reader"] a[href^="http"]').first().click();
    },
  },
  {
    name: "reader-highlight",
    path: "/items/a1",
    states: ["ready"],
    act: async (page) => {
      await page.locator('[data-testid="reader"] mark').first().click();
    },
  },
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

export const SIZES = {
  desktop: { width: 1440, height: 900 },
  phone: { width: 390, height: 844 },
} as const;

/** Starts the fixture server and Chromium; `open` draws one screen and gives its page. */
export async function startHarness(port = 5199) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const server: ViteDevServer = await createServer({
    root,
    mode: "screens",
    configFile: join(root, "vite.config.ts"),
    server: { port, strictPort: true },
    logLevel: "error",
  });
  await server.listen();
  const browser: Browser = await chromium.launch(
    process.env.PLAYWRIGHT_CHROMIUM_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH }
      : {},
  );
  return {
    async open(
      screen: Screen,
      size: keyof typeof SIZES,
      theme: "light" | "dark",
      state: State,
    ): Promise<Page> {
      const page = await browser.newPage({
        viewport: SIZES[size],
        colorScheme: theme,
        deviceScaleFactor: 1,
      });
      await page.clock.setFixedTime(new Date("2026-12-09T09:00:00Z"));
      await page.addInitScript((s) => localStorage.setItem("screens.state", s), state);
      await page.goto(`http://localhost:${port}${screen.path}`);
      await page.waitForLoadState("networkidle");
      await screen.act?.(page);
      await page.waitForTimeout(400);
      return page;
    },
    async close() {
      await browser.close();
      await server.close();
    },
  };
}
