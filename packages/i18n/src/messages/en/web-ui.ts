import type { Catalog } from "../../index.ts";

// English words for the copied web parts in apps/web/src/ui and their proof
// page in apps/web/src/ui-proof (#881), keyed "web-ui.<area>.<what>". Apart
// from the web catalog, so a shipped screen carries them only once it uses a
// part. Keys never change meaning: give changed words a new key.
export const webUi = {
  "web-ui.ProofPage.title": "Parts proof",
  "web-ui.spinner.loading": "Loading",
  "web-ui.label.optional": "(optional)",
  "web-ui.close-button.close": "Close",
  "web-ui.combobox.noResults": "No results",
  "web-ui.toast.dismiss": "Dismiss",
} as const satisfies Catalog;
