import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Headless Chromium with the built extension: one browser per file, files one at a time.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
