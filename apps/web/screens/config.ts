/** Stands in for `src/config.ts` when the app is built for the screens (`vite --mode screens`). */
import { demoApi } from "./demo-api";

export const config = { apiUrl: "https://api.screens.test", commit: "screens" };
export const api = demoApi;
