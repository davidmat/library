import { defineConfig } from "vitest/config";

// Datasets and scoring run in plain Node: the datasets are built from the repository's files, and
// the scorers are pure functions over recorded replies. The Worker's tests are vitest.config.ts.
export default defineConfig({
  test: { include: ["test/node/**/*.test.ts"] },
});
