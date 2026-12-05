import type { LabelRecord } from "@hum/session";
import type { PhoneScan } from "../labels/lookup.ts";

/** What `Scan a location label` in the flag form does with a scanned code. */
export type LocationScan =
  | { kind: "fill"; locationId: string }
  | { kind: "message" };

/**
 * Only a location label at the form's site, for a location the form can
 * offer, fills `Location` (Foundation rule 3 location labels). An asset
 * label, a label from another site, an unknown or refused label, a code that
 * isn't Hum's, or one this phone hasn't saved shows one plain message and
 * leaves the location as it was. The scan is read with the form's site as
 * the open site, so `open` already means "at this site".
 */
export function locationFromScan(
  scan: PhoneScan,
  places: readonly { id: string }[],
): LocationScan {
  if (
    scan.outcome === "open" &&
    scan.record.kind === "location" &&
    places.some((p) => p.id === scan.record.id)
  )
    return { kind: "fill", locationId: scan.record.id };
  return { kind: "message" };
}

/** `Type code` in the same scanner offers only locations the scan could fill. */
export function locationMatches<
  T extends { site_id: string; record: LabelRecord },
>(found: readonly T[], siteId: string, places: readonly { id: string }[]): T[] {
  return found.filter(
    (f) =>
      f.site_id === siteId &&
      locationFromScan({ outcome: "open", record: f.record }, places).kind ===
        "fill",
  );
}
