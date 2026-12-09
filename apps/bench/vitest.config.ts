import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// The Worker's tests: offline (no AI, no API Worker). Each test passes stand-ins for the LIBRARY
// binding and the RUNS Workflow, and runs a run's steps directly (test/bench.test.ts).
export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  return {
    plugins: [
      cloudflareTest({
        remoteBindings: false,
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: { TEST_MIGRATIONS: migrations },
          serviceBindings: { LIBRARY: () => new Response("no API in tests", { status: 503 }) },
        },
      }),
    ],
    test: {
      include: ["test/*.test.ts", "test/*.test.tsx"],
      setupFiles: ["./test/apply-migrations.ts"],
      isolate: false,
    },
  };
});
