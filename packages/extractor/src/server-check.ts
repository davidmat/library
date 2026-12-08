// Compile-time check that server.d.ts matches the implementation it describes.

import * as Implemented from "./index";
import type * as Declared from "./server";

export const extract: typeof Declared.extract = Implemented.extract;
export const STAGES: typeof Declared.STAGES = Implemented.STAGES;
