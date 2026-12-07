import type { Catalog } from "../../index.ts";

// English words for the session surface, keyed "session.<area>.<what>". Keys never
// change meaning: give changed words a new key so translations can't go stale.
export const session = {} as const satisfies Catalog;
