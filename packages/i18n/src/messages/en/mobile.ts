import type { Catalog } from "../../index.ts";

// English words for the mobile surface, keyed "mobile.<area>.<what>". Keys never
// change meaning: give changed words a new key so translations can't go stale.
export const mobile = {
  "mobile.documents.approveRefused":
    "You can't approve this version now. Hum's answer changed; ask an admin if that's wrong.",
  "mobile.documents.approveMismatch":
    "What's on screen doesn't match Hum's file. Open it again, then approve.",
} as const satisfies Catalog;
