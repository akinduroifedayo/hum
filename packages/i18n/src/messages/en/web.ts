import type { Catalog } from "../../index.ts";

// English words for the web surface, keyed "web.<area>.<what>". Keys never
// change meaning: give changed words a new key so translations can't go stale.
export const web = {} as const satisfies Catalog;
