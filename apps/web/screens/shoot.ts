/**
 * Draws every screen of the web app on the fixtures and saves a PNG per screen, size, theme and
 * state: `pnpm --filter @library/web screens [out dir] [screen name filter]`.
 * Used for the before and after pictures of design pull requests (milestone 15).
 */
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { SCREENS, SIZES, startHarness } from "./harness.ts";

async function main() {
  const [outArg, filter] = process.argv.slice(2);
  const out = resolve(outArg ?? "screens-out");
  mkdirSync(out, { recursive: true });
  const harness = await startHarness();
  try {
    for (const screen of SCREENS.filter((s) => !filter || s.name.includes(filter))) {
      for (const size of Object.keys(SIZES) as (keyof typeof SIZES)[]) {
        for (const theme of ["light", "dark"] as const) {
          for (const state of screen.states) {
            const page = await harness.open(screen, size, theme, state);
            const file = `${screen.name}--${size}-${theme}${state === "ready" ? "" : `--${state}`}.png`;
            await page.screenshot({ path: join(out, file) });
            await page.close();
            console.log(file);
          }
        }
      }
    }
  } finally {
    await harness.close();
  }
}

await main();
