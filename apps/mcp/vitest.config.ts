import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      remoteBindings: false,
      wrangler: { configPath: "./wrangler.jsonc" },
      // The API Worker is not running in tests: each test passes a stand-in for the library
      // (test/library.ts), and the binding itself answers nothing.
      miniflare: {
        serviceBindings: { LIBRARY: () => new Response("no API in tests", { status: 503 }) },
      },
    }),
  ],
  test: { isolate: false },
});
