import type { Catalog } from "../../index.ts";

// English words for the mobile surface, keyed "mobile.<area>.<what>". Keys never
// change meaning: give changed words a new key so translations can't go stale.
export const mobile = {} as const satisfies Catalog;
