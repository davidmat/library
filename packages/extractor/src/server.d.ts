/**
 * Types for `@library/extractor/server`: the extraction entry point for the API Worker, declared
 * without DOM types (the Workers runtime types define their own, incompatible Element). The
 * implementation is src/index.ts; src/server-check.ts proves these declarations match it.
 */
export * from "./types";

import type { Block } from "@library/schema";
import type { ExtractInput, Extraction } from "./types";

export declare function extract(input: ExtractInput): Promise<Extraction>;
/** The page as the repair stage sends it to the model (used by the model test bench). */
export declare function repairInput(html: string, limit?: number): string;
/** The bot-protection vendor whose wall (captcha, interstitial) this page is, or null. */
export declare function botWall(html: string): string | null;
export declare const DEFUDDLE_VERSION: string;
export declare const READABILITY_VERSION: string;
/** An entry's feed HTML as canonical blocks (Periodicals, decision 431). */
export declare function feedBlocks(html: string, baseUrl: string): Block[];
/** Words in a list of blocks. */
export declare function blockWords(blocks: Block[]): number;
export declare const EXTRACTOR_VERSION: string;
