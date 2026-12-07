import type { Catalog } from "../../index.ts";

// English words for the server surface, keyed "server.<area>.<what>". Keys never
// change meaning: give changed words a new key so translations can't go stale.
export const server = {} as const satisfies Catalog;
