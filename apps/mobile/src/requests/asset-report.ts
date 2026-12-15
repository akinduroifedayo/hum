import { DEFAULT_SITE_REQUESTS } from "@hum/session";
import type { DeviceStore, LocalRecord } from "@hum/sync/device";
import { placeOf, type RequestLabel, recordLabel } from "./place.ts";
import type { RequesterReportSeed } from "./report-api.ts";

/**
 * `Report a problem` on an asset page (#905): a staff phone holds the site's
 * own `asset` and `location` records, not a Requester's `request_label` rows,
 * so the report sheet's seed comes from those, as Hum last sent them. The
 * place reads as the public form shows it (`placeOf`).
 */
export function assetReportOf(
  store: Pick<DeviceStore, "confirmedRecords" | "record">,
  site: { id: string; name: string },
  assetId: string,
): RequesterReportSeed | null {
  const asset = store
    .confirmedRecords("asset")
    .find((record) => record.id === assetId);
  if (
    !asset ||
    asset.site_id !== site.id ||
    asset.data.deleted_at != null ||
    asset.data.state === "retired"
  )
    return null;
  const labels = new Map<string, RequestLabel>();
  for (const kind of ["location", "asset"] as const)
    for (const record of store.confirmedRecords(kind)) {
      if (record.site_id !== site.id) continue;
      const label = recordLabel(record, kind);
      if (label) labels.set(label.id, label);
    }
  const place = placeOf(labels, assetId);
  if (!place) return null;
  const limit = store.record("site", site.id)?.data.request_photo_limit;
  return {
    origin: "asset",
    ref: { kind: "asset", id: assetId },
    siteId: site.id,
    siteName: site.name,
    place,
    photoLimit:
      typeof limit === "number"
        ? limit
        : DEFAULT_SITE_REQUESTS.request_photo_limit,
    paused: asset.data.requests_paused === true,
  };
}

/**
 * Whether a site takes requests only from signed-in people, from the site
 * record this phone pulled. With no record yet it counts as required: a
 * Requester role exists only where sign-in is on (sign-in going off ends
 * them), so a held Requester role keeps sending as before, and Hum checks
 * again on send. Staff send either way.
 */
export function requestSignInRequired(site: LocalRecord | undefined): boolean {
  return site ? site.data.request_sign_in_required === true : true;
}
