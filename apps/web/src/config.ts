import { createApi } from "./api";

/** Build-time configuration, injected by the deploy pipeline through Vite environment variables. */
export const config = {
  apiUrl: import.meta.env.VITE_API_URL ?? "http://localhost:8787",
  commit: import.meta.env.VITE_COMMIT ?? "local",
};

export const api = createApi(config.apiUrl);
