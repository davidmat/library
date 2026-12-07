/**
 * Types for `@library/extractor/server`: the extraction entry point for the API Worker, declared
 * without DOM types (the Workers runtime types define their own, incompatible Element). The
 * implementation is src/index.ts; src/server-check.ts proves these declarations match it.
 */
export * from "./types";

import type { ExtractInput, Extraction } from "./types";

export declare function extract(input: ExtractInput): Promise<Extraction>;
/** The system prompt for the `repair` workload. */
export declare const REPAIR_PROMPT: string;
export declare const DEFUDDLE_VERSION: string;
export declare const READABILITY_VERSION: string;
