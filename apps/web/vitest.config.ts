import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // Slow screens (the Bulletin's cards) pass the default 5 s when CI runs every package at once.
  test: { environment: "jsdom", setupFiles: ["./test/setup.ts"], testTimeout: 15_000 },
});
