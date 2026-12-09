import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { api, config } from "./config";
import { handleAppLinks } from "./links";
import { routeTree } from "./routeTree.gen";
import { enableOriginTrial, registerWebMcp } from "./webmcp";
import "./riso.css";

// Back and forward return to where the page was scrolled; a screen's code (and an item's data)
// loads when a link to it is pointed at (decision 411).
const router = createRouter({ routeTree, scrollRestoration: true });
handleAppLinks({
  navigate: (options) => router.navigate(options),
  // The route's path is enough to load its code and its loader's data.
  preloadRoute: ({ href }) =>
    router.preloadRoute({ to: new URL(href, location.origin).pathname as "/" }),
});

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
