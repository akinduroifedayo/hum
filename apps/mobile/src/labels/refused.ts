import type { Refusal } from "../locations/store.ts";
import { labelCopy } from "./copy.ts";

/**
 * A refused create's Needs review reason, with the note that a QR label may
 * have been printed for it (Foundation rule 3): the record never reached Hum,
 * so that label opens nothing on any other device.
 */
export function withLabelNote(reason: string, refusal: Refusal | null): string {
  return refusal?.neverAdded ? `${reason} ${labelCopy.refusedLabel}` : reason;
}
