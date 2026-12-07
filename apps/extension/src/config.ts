/** Set at build time (build.ts): the API and web app of the environment this build is for. */
declare const __API_URL__: string;
declare const __WEB_URL__: string;

export const API_URL = __API_URL__;
export const WEB_URL = __WEB_URL__;
