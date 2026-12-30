import { isObject } from "./parse.ts";
import { type Action, can, type Role } from "./roles.ts";
import { isAssignedTo, type SiteCrew, type WorkOrderPlan } from "./schedule.ts";
import { moveReasonProblem } from "./work-order-lifecycle.ts";

export interface DowntimeTimes {
  stopped_at: string;
  restarted_at: string | null;
}

/** Whether the stop was planned. Stops recorded before #1734 read as unknown. */
export const plannedChoices = ["planned", "unplanned", "unknown"] as const;
export type Planned = (typeof plannedChoices)[number];

export interface StopFacts {
  planned: Planned;
  /** It was already stopped: `stopped_at` is when it was seen, not when it stopped. */
  start_uncertain: boolean;
}

export interface NewAssetDowntime extends DowntimeTimes, StopFacts {
  asset_id: string;
  /** Null for a stop with no work order, or with one this reader can't open. */
  work_order_id: string | null;
}

export interface AssetDowntime extends NewAssetDowntime {
  id: string;
  site_id: string;
  version: number;
}

/** A stop with a work order its reader can open. */
export type LinkedDowntime = AssetDowntime & { work_order_id: string };

export type DowntimeCommand =
  | { kind: "downtime_restart"; restarted_at: string }
  | ({
      kind: "downtime_correct";
      reason: string;
      from_version: number;
    } & DowntimeTimes &
      Partial<StopFacts>)
  | { kind: "downtime_link"; work_order_id: string }
  | { kind: "downtime_unlink"; reason: string; from_version: number };

/** One stop as the asset's history shows it. */
export interface AssetStop extends AssetDowntime {
  /** Null when this reader can open none: the page then says nothing about it. */
  work_order: { id: string; code: string | null; title: string } | null;
  recorded_by: string | null;
  /** When Hum first held it, ISO 8601. */
  reached_at: string;
}

export const downtimeCommandAction = {
  downtime_restart: ["recordAssetDowntime", "recordStopWithoutWorkOrder"],
  downtime_correct: "correctAssetDowntime",
  downtime_link: "linkAssetDowntime",
  downtime_unlink: "correctAssetDowntime",
} as const satisfies Record<
  DowntimeCommand["kind"],
  Action | readonly [Action, ...Action[]]
>;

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

const plannedOf = (value: unknown): Planned | null =>
  plannedChoices.find((choice) => choice === value) ?? null;

/** Null when a field is there and unreadable; one left out reads as not known. */
export function stopFactsOf(value: Record<string, unknown>): StopFacts | null {
  const planned = plannedOf(value.planned ?? "unknown");
  const start_uncertain = value.start_uncertain ?? false;
  return planned && typeof start_uncertain === "boolean"
    ? { planned, start_uncertain }
    : null;
}

export function newAssetDowntimeOf(value: unknown): NewAssetDowntime | null {
  if (!isObject(value)) return null;
  const asset_id = uuid(value.asset_id);
  const work_order_id =
    value.work_order_id == null ? null : uuid(value.work_order_id);
  const times = downtimeTimesOf(value);
  const facts = stopFactsOf(value);
  return asset_id &&
    (work_order_id || value.work_order_id == null) &&
    times &&
    facts
    ? { asset_id, work_order_id, ...times, ...facts }
    : null;
}

/** One stop from `GET /api/assets/:id/downtime`. */
export function assetStopOf(value: unknown): AssetStop | null {
  const stop = assetDowntimeOf(value);
  if (!stop || !isObject(value) || typeof value.reached_at !== "string")
    return null;
  const order = value.work_order;
  return {
    ...stop,
    work_order:
      isObject(order) &&
      typeof order.id === "string" &&
      typeof order.title === "string"
        ? {
            id: order.id,
            code: typeof order.code === "string" ? order.code : null,
            title: order.title,
          }
        : null,
    recorded_by:
      typeof value.recorded_by === "string" ? value.recorded_by : null,
    reached_at: value.reached_at,
  };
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

export function linkedDowntimeOf(value: unknown): LinkedDowntime | null {
  const stop = assetDowntimeOf(value);
  return stop?.work_order_id
    ? { ...stop, work_order_id: stop.work_order_id }
    : null;
}

export function parseDowntimeCommand(value: unknown): DowntimeCommand | null {
  if (!isObject(value)) return null;
  if (value.kind === "downtime_restart") {
    const restarted_at = instant(value.restarted_at);
    return restarted_at ? { kind: value.kind, restarted_at } : null;
  }
  if (value.kind === "downtime_link") {
    const work_order_id = uuid(value.work_order_id);
    return work_order_id ? { kind: value.kind, work_order_id } : null;
  }
  if (
    (value.kind !== "downtime_correct" && value.kind !== "downtime_unlink") ||
    typeof value.reason !== "string" ||
    moveReasonProblem(value.reason) ||
    typeof value.from_version !== "number" ||
    !Number.isInteger(value.from_version) ||
    value.from_version < 1
  )
    return null;
  const reason = value.reason.trim();
  const { from_version } = value;
  if (value.kind === "downtime_unlink")
    return { kind: value.kind, reason, from_version };
  const times = downtimeTimesOf(value);
  const facts = stopFactsOf(value);
  // An older client corrects the times alone and leaves the rest as it was.
  return times && facts
    ? {
        kind: value.kind,
        ...times,
        ...(value.planned !== undefined && { planned: facts.planned }),
        ...(value.start_uncertain !== undefined && {
          start_uncertain: facts.start_uncertain,
        }),
        reason,
        from_version,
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

/** Planners and Supervisors link a stop to any work order they may open; the rest only to work they're on. */
// i18n-ignore: role keys, not words
const LINKS_ANY_STOP: readonly Role[] = ["Planner", "Supervisor"];

export function mayLinkDowntimeTo(
  roles: readonly Role[],
  plan: Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id">,
  personId: string,
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
): boolean {
  return (
    roles.some((role) => LINKS_ANY_STOP.includes(role)) ||
    (roles.some((role) => can(role, "linkAssetDowntime")) &&
      isAssignedTo(plan, personId, crews))
  );
}
