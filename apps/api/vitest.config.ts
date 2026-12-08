import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  return {
    plugins: [
      cloudflareTest({
        // Tests run offline: AI and Browser Rendering are not reached (repair is injected).
        remoteBindings: false,
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: { TEST_MIGRATIONS: migrations },
          // An empty database the data-migration tests build up one migration at a time.
          d1Databases: { MIGRATION_DB: "migration-test" },
        },
      }),
    ],
    test: { setupFiles: ["./test/apply-migrations.ts", "./test/agent.ts"], isolate: false },
  };
});
