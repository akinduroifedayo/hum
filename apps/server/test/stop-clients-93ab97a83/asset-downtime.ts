// FROZEN TEST FIXTURE: the code clients built from 93ab97a83 run, copied from
// packages/session/src/asset-downtime.ts and parse.ts at that commit. Never bring it
// up to date: it stands for open tabs and installed phones that can't change.

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export interface DowntimeTimes {
  stopped_at: string;
  restarted_at: string | null;
}

export interface NewAssetDowntime extends DowntimeTimes {
  asset_id: string;
  work_order_id: string;
}

export interface AssetDowntime extends NewAssetDowntime {
  id: string;
  site_id: string;
  version: number;
}

const uuid = (value: unknown): string | null =>
  typeof value === "string" &&
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)
    ? value.toLowerCase()
    : null;

const instant = (value: unknown): string | null => {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(
      value,
    )
  )
    return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
};

export function downtimeTimesOf(
  value: Record<string, unknown>,
): DowntimeTimes | null {
  const stopped_at = instant(value.stopped_at);
  const restarted_at = instant(value.restarted_at);
  if (
    !stopped_at ||
    (value.restarted_at != null && !restarted_at) ||
    (restarted_at && restarted_at <= stopped_at)
  )
    return null;
  return { stopped_at, restarted_at };
}

export function newAssetDowntimeOf(value: unknown): NewAssetDowntime | null {
  if (!isObject(value)) return null;
  const asset_id = uuid(value.asset_id);
  const work_order_id = uuid(value.work_order_id);
  const times = downtimeTimesOf(value);
  return asset_id && work_order_id && times
    ? { asset_id, work_order_id, ...times }
    : null;
}

export function assetDowntimeOf(value: unknown): AssetDowntime | null {
  if (!isObject(value)) return null;
  const id = uuid(value.id);
  const site_id = uuid(value.site_id);
  const input = newAssetDowntimeOf(value);
  return id &&
    site_id &&
    input &&
    typeof value.version === "number" &&
    Number.isInteger(value.version) &&
    value.version >= 0
    ? { id, site_id, ...input, version: value.version }
    : null;
}
