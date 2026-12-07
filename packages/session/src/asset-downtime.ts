import { isObject } from "./parse.ts";
import { type Action, can, type Role } from "./roles.ts";
import { isAssignedTo, type SiteCrew, type WorkOrderPlan } from "./schedule.ts";
import { moveReasonProblem } from "./work-order-lifecycle.ts";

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

export type DowntimeCommand =
  | { kind: "downtime_restart"; restarted_at: string }
  | ({
      kind: "downtime_correct";
      reason: string;
      from_version: number;
    } & DowntimeTimes);

export const downtimeCommandAction = {
  downtime_restart: "recordAssetDowntime",
  downtime_correct: "correctAssetDowntime",
} as const satisfies Record<DowntimeCommand["kind"], Action>;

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

export function parseDowntimeCommand(value: unknown): DowntimeCommand | null {
  if (!isObject(value)) return null;
  if (value.kind === "downtime_restart") {
    const restarted_at = instant(value.restarted_at);
    return restarted_at ? { kind: value.kind, restarted_at } : null;
  }
  if (
    value.kind !== "downtime_correct" ||
    typeof value.reason !== "string" ||
    moveReasonProblem(value.reason) ||
    typeof value.from_version !== "number" ||
    !Number.isInteger(value.from_version) ||
    value.from_version < 1
  )
    return null;
  const times = downtimeTimesOf(value);
  return times
    ? {
        kind: value.kind,
        ...times,
        reason: value.reason.trim(),
        from_version: value.from_version,
      }
    : null;
}

export function mayRecordDowntimeOn(
  roles: readonly Role[],
  plan: Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id">,
  personId: string,
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
): boolean {
  return (
    roles.some((role) => can(role, "recordAssetDowntime")) &&
    isAssignedTo(plan, personId, crews)
  );
}
