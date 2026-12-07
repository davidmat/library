import { cloudflare } from "@cloudflare/vite-plugin";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The deploy pipeline sets VITE_COMMIT to the Git SHA; index.html and the app both read it.
process.env.VITE_COMMIT ??= "local";

export default defineConfig({
  plugins: [tanstackRouter({ target: "react", autoCodeSplitting: true }), react(), cloudflare()],
  server: { port: 5173 },
});
