/**
 * The WebMCP module on the real API client, for the WebMCP test in Chromium: registers the tools
 * and says whether the browser has the API.
 */
import { createApi } from "../src/api";
import { modelContextOf, registerWebMcp } from "../src/webmcp";

registerWebMcp(createApi("https://api.library.test"), () => location.pathname);
document.body.dataset.webmcp = modelContextOf() ? "on" : "off";
