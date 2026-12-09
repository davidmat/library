import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { api, config } from "./config";
import { routeTree } from "./routeTree.gen";
import { enableOriginTrial, registerWebMcp } from "./webmcp";
import "./riso.css";

const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

// WebMCP: tools for the browser's own agent, where the browser has the API (decision 323).
enableOriginTrial(config.webmcpTrialToken);
registerWebMcp(api, () => router.state.location.pathname);

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
