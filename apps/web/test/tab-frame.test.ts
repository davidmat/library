// @vitest-environment node
/**
 * A picture of one element from the browser tab (a YouTube moment's frame), in a real browser:
 * the tab's picture is cut to the element, and a refusal gives no picture. Chromium says yes to
 * its own "let this page see this tab" prompt in the first test.
 */
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { type Browser, chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 30_000 });

const WEB = "https://library.test";
// The player changes all the time, as a playing video does: a tab that does not change may send
// no picture at all once it is cut to the element.
const PAGE = `<!DOCTYPE html><body style="margin:0;background:#fff">
<div style="height:100px">Above the player</div>
<style>@keyframes play{to{transform:translateX(1px)}}</style>
<div id="player" style="margin-left:120px;width:640px;height:360px;background:rgb(255,0,0);position:relative">
<div style="position:absolute;right:4px;bottom:4px;width:2px;height:2px;background:rgb(250,0,0);animation:play .1s steps(2) infinite"></div>
</div>
<script type="module" src="/harness.js"></script>`;

let script = "";
const browsers: Browser[] = [];

async function open(args: string[]) {
  const browser = await chromium.launch({
    // Full Chromium in its new headless mode: the headless shell cannot show a tab to a page.
    ...(process.env.PLAYWRIGHT_CHROMIUM_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH }
      : { channel: "chromium" }),
    args,
  });
  browsers.push(browser);
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  await page.route(`${WEB}/**`, (route) =>
    new URL(route.request().url()).pathname === "/harness.js"
      ? route.fulfill({ contentType: "text/javascript", body: script })
      : route.fulfill({ contentType: "text/html", body: PAGE }),
  );
  await page.goto(`${WEB}/`);
  await page.waitForFunction(() => "tabFrame" in window);
  return page;
}

/** The picture's size and the colour in its middle and at its corner. */
const take = () =>
  (async () => {
    const w = window as unknown as {
      tabFrame(e: Element, ready?: () => Promise<void>): Promise<{ data: string } | null>;
    };
    let ready = 0;
    const frame = await w.tabFrame(document.getElementById("player") as Element, async () => {
      ready += 1;
    });
    if (!frame) return { ready, picture: null };
    const image = new Image();
    image.src = `data:image/jpeg;base64,${frame.data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d") as CanvasRenderingContext2D;
    context.drawImage(image, 0, 0);
    const at = (x: number, y: number) => Array.from(context.getImageData(x, y, 1, 1).data);
    return {
      ready,
      picture: {
        ratio: image.width / image.height,
        middle: at(image.width >> 1, image.height >> 1),
        corner: at(2, 2),
      },
    };
  })();

beforeAll(async () => {
  const bundle = await build({
    stdin: {
      contents: 'import { tabFrame } from "./tab-frame"; Object.assign(window, { tabFrame });',
      resolveDir: fileURLToPath(new URL("../src", import.meta.url)),
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    target: "chrome125",
    write: false,
  });
  script = bundle.outputFiles[0]?.text ?? "";
}, 120_000);

afterAll(async () => {
  await Promise.all(browsers.map((browser) => browser.close()));
});

describe("a picture of the player from the tab", () => {
  it("is cut to the player, after the page has put the video back", async () => {
    const page = await open(["--auto-accept-this-tab-capture"]);
    const { ready, picture } = await page.evaluate(take);
    expect(ready).toBe(1);
    // Only the player (all red), not the white page around it.
    expect(picture?.ratio).toBeCloseTo(640 / 360, 1);
    for (const colour of [picture?.middle, picture?.corner]) {
      expect(colour?.[0]).toBeGreaterThan(200);
      expect(colour?.[1]).toBeLessThan(60);
    }
  });

  it("is not taken when the owner says no", async () => {
    const page = await open([]);
    // Chromium's answer to its prompt when the owner presses Cancel.
    await page.evaluate(() => {
      navigator.mediaDevices.getDisplayMedia = () =>
        Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
    });
    expect(await page.evaluate(take)).toEqual({ ready: 0, picture: null });
  });
});
