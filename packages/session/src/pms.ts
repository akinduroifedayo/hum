import type { ChecklistStepFields } from "./checklist.ts";
import { numberInput } from "./meters.ts";
import { isObject } from "./parse.ts";
import type { PlannedPart, PmCarriesRefusal } from "./pm-carries.ts";
import {
  type PmPartDraft,
  pmContentsOf,
  pmPartDraftsOf,
  readPmPlannedParts,
  readPmSavedChecklist,
} from "./pm-contents.ts";
import {
  type PmDueSortable,
  type PmMeterInfo,
  type PmOpensAt,
  type PmTriggers,
  pmDueOrder,
  pmSortDay,
} from "./pm-meter.ts";
import {
  type PmDuePoint,
  type PmPreviewWait,
  type PmTriggerPreview,
  pmOpenedBy,
  pmPreviewWait,
  pmSaveStep,
  pmTriggerPreview,
} from "./pm-meter-preview.ts";
import { readPmMeterFields, readPmTriggerSettings } from "./pm-meter-read.ts";
import {
  PM_DEFAULT_SHARE,
  type PmAssetState,
  type PmCycleOutcome,
  type PmMode,
  type PmPlan,
  PmScheduleError,
  type PmScheduleErrorCode,
  type PmTrigger,
  pmDay,
  pmIsoDay,
  pmPlanError,
  pmTimeWindow,
  startPm,
  stepPm,
} from "./pm-schedule.ts";
import { can, type Role } from "./roles.ts";
import { isDay } from "./schedule.ts";
import {
  isWorkOrderStatus,
  type WorkOrderStatus,
} from "./work-order-lifecycle.ts";
import { isUrgency, type Urgency } from "./work-order-priority.ts";
import {
  estimateProblem,
  estimateValue,
  pmGroupKey,
  pmOnTimeWindow,
  titleProblem,
  type WorkOrder,
} from "./work-orders.ts";

const pmShownStates = ["on", "paused", "switched_off", "ended"] as const;
export type PmShownState = (typeof pmShownStates)[number];

const pmCycleOutcomes: readonly PmCycleOutcome[] = [
  "on_time",
  "early",
  "late",
  "overdue",
  "skipped",
  "paused",
  "switched_off",
];

const ASSET_STATES: readonly PmAssetState[] = [
  "in_service",
  "out_of_service",
  "in_storage",
  "retired",
];

function isPmCycleOutcome(value: unknown): value is PmCycleOutcome {
  return (pmCycleOutcomes as readonly unknown[]).includes(value);
}

function isPmAssetState(value: unknown): value is PmAssetState {
  return (ASSET_STATES as readonly unknown[]).includes(value);
}

/**
 * The shown state. A Retired asset ends its PM; an asset Out of service or
 * In storage pauses it, ahead of a switch-off (PM rules 1, 9).
 */
export function pmShownState(
  switchedOff: boolean,
  assetState: PmAssetState,
  ended = false,
): PmShownState {
  if (ended || assetState === "retired") return "ended";
  if (assetState !== "in_service") return "paused";
  return switchedOff ? "switched_off" : "on";
}

/**
 * A PM with a time trigger, a meter trigger or both (#519). The time fields
 * are all set or all null, and so are the meter fields.
 */
export interface PmRow {
  id: string;
  site_id: string;
  /** `PM-0001`; null only on a row from before numbers. */
  code: string | null;
  asset_id: string;
  title: string;
  sub_type_id: string | null;
  mode: PmMode;
  interval_days: number | null;
  start_on: string | null;
  lead_days: number | null;
  meter_id?: string | null;
  meter_interval?: number | null;
  start_reading?: number | null;
  /** Whole percent of the meter interval before the due reading; default 10. */
  meter_lead_percent?: number;
  next_due_reading?: number | null;
  meter?: PmMeterInfo | null;
  triggers?: PmTriggers | null;
  opens_at?: PmOpensAt | null;
  estimated_hours: number | null;
  default_crew_id: string | null;
  urgency: Urgency;
  /** This PM's override; null inherits the site's share. */
  tolerance_share: number | null;
  switched_off: boolean;
  next_due_on: string | null;
  /** The cycle a skip names: the open order's, or the next one. */
  cycle_index: number;
  version: number;
  /** Week grouping for the next due point (PM rule 6). */
  group_key: string | null;
  asset_state?: PmAssetState;
  asset_name?: string;
  asset_code?: string | null;
  location_name?: string | null;
  state?: PmShownState;
  effective_tolerance_share?: number;
  open_due_on?: string | null;
  open_due_reading?: number | null;
  /** Why it was switched off: `import`, or a person's reason (#520). */
  switched_off_reason?: string | null;
  switched_off_by_name?: string | null;
  switched_off_at?: string | null;
  switched_off_by_import?: boolean;
  /** REST rows only (#520): the list and detail hold these, synced rows don't. */
  needs_attention?: boolean;
  last_completed_on?: string | null;
  open_asset_paused?: boolean;
  /** The list names the open order; the detail sends its own. */
  open_work_order?: PmRowOpenOrder | null;
  /** The asset type whose default PM this copies; set once, at the asset's create (#527). */
  copied_from_type_id?: string | null;
  copied_from_type_name?: string | null;
  /** Its place in the type's list when copied, from 1. */
  copied_position?: number | null;
  /** A copy Hum switched off that nobody has switched on yet. */
  not_switched_on_yet?: boolean;
  /** False on a copy until someone sets its start date. */
  start_on_chosen?: boolean;
  last_outcome?: PmOutcome | null;
  /** What each work order it makes carries (#521); REST and synced rows hold both. */
  checklist?: ChecklistStepFields[];
  parts?: PlannedPart[];
}

/** A PM's schedule fields, whether it is for one asset or a route (#522), which has none. */
export type PmScheduleRow = Omit<PmRow, "asset_id"> & {
  asset_id: string | null;
};

export interface Pm extends PmRow {
  interval_days: number;
  start_on: string;
  lead_days: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (v: unknown): string | null =>
  typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null;
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
const number = (v: unknown): number | null => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const whole = (v: unknown): number | null => {
  const n = number(v);
  return n !== null && Number.isInteger(n) ? n : null;
};
/** A date column, sent as `YYYY-MM-DD` or a timestamp at midnight UTC. */
const day = (v: unknown): string | null => {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v !== "string") return null;
  const head = v.slice(0, 10);
  return isDay(head) ? head : null;
};

export function readPmRow(row: unknown): PmRow | null {
  const asset = isObject(row) ? id(row.asset_id) : null;
  const pm = asset ? readPmSchedule(row, asset) : null;
  return pm && asset ? { ...pm, asset_id: asset } : null;
}

/** Every field but the asset; `groupBy` is what its week band is keyed on. */
export function readPmSchedule(
  row: unknown,
  groupBy: string,
): Omit<PmRow, "asset_id"> | null {
  if (!isObject(row)) return null;
  const pmId = id(row.id);
  const site = id(row.site_id);
  const title = text(row.title);
  const trigger = readPmTriggerSettings(row);
  const cycle = whole(row.cycle_index);
  const version = whole(row.version);
  if (
    !pmId ||
    !site ||
    title === null ||
    (row.mode !== "fixed" && row.mode !== "floating") ||
    !trigger ||
    !isUrgency(row.urgency) ||
    cycle === null ||
    version === null
  )
    return null;
  const next = day(row.next_due_on);
  const code = text(row.code);
  const pm: Omit<PmRow, "asset_id"> = {
    id: pmId,
    site_id: site,
    code: code ? code : null,
    title,
    sub_type_id: id(row.sub_type_id),
    mode: row.mode,
    interval_days: trigger.interval_days,
    start_on: trigger.start_on,
    lead_days: trigger.lead_days,
    estimated_hours: number(row.estimated_hours),
    default_crew_id: id(row.default_crew_id),
    urgency: row.urgency,
    tolerance_share: number(row.tolerance_share),
    switched_off: row.switched_off === true,
    next_due_on: next,
    cycle_index: cycle,
    version,
    group_key: next ? pmGroupKey(groupBy, next) : null,
  };
  if (trigger.meter_id !== null) {
    pm.meter_id = trigger.meter_id;
    pm.meter_interval = trigger.meter_interval;
    pm.start_reading = trigger.start_reading;
    pm.meter_lead_percent = trigger.meter_lead_percent ?? 10;
    pm.next_due_reading = number(row.next_due_reading);
  }
  if (isPmAssetState(row.asset_state)) pm.asset_state = row.asset_state;
  if (typeof row.asset_name === "string") pm.asset_name = row.asset_name;
  if ("asset_code" in row) pm.asset_code = text(row.asset_code) || null;
  if ("location_name" in row) pm.location_name = text(row.location_name);
  if ((pmShownStates as readonly unknown[]).includes(row.state))
    pm.state = row.state as PmShownState;
  const effective = number(row.effective_tolerance_share);
  if (effective !== null) pm.effective_tolerance_share = effective;
  if ("open_due_on" in row) pm.open_due_on = day(row.open_due_on);
  if ("switched_off_reason" in row)
    pm.switched_off_reason = text(row.switched_off_reason);
  if ("switched_off_by_name" in row)
    pm.switched_off_by_name = text(row.switched_off_by_name);
  if ("switched_off_at" in row) pm.switched_off_at = text(row.switched_off_at);
  if (typeof row.switched_off_by_import === "boolean")
    pm.switched_off_by_import = row.switched_off_by_import;
  if (typeof row.needs_attention === "boolean")
    pm.needs_attention = row.needs_attention;
  if ("last_completed_on" in row)
    pm.last_completed_on = day(row.last_completed_on);
  if (typeof row.open_asset_paused === "boolean")
    pm.open_asset_paused = row.open_asset_paused;
  if ("open_work_order" in row)
    pm.open_work_order = readPmRowOpenOrder(row.open_work_order);
  if ("checklist" in row) pm.checklist = readPmSavedChecklist(row.checklist);
  if ("parts" in row) pm.parts = readPmPlannedParts(row.parts);
  if ("copied_from_type_id" in row)
    pm.copied_from_type_id = id(row.copied_from_type_id);
  if ("copied_from_type_name" in row)
    pm.copied_from_type_name = text(row.copied_from_type_name);
  if ("copied_position" in row) pm.copied_position = whole(row.copied_position);
  if (typeof row.not_switched_on_yet === "boolean")
    pm.not_switched_on_yet = row.not_switched_on_yet;
  if (typeof row.start_on_chosen === "boolean")
    pm.start_on_chosen = row.start_on_chosen;
  if ("last_outcome" in row)
    pm.last_outcome =
      row.last_outcome === null ? null : readPmOutcome(row.last_outcome);
  Object.assign(pm, readPmMeterFields(row));
  return pm;
}

export function readPm(row: unknown): Pm | null {
  const pm = readPmRow(row);
  return pm && pmHasTime(pm) ? pm : null;
}

export function pmHasTime<P extends PmScheduleRow>(
  pm: P,
): pm is P & Pick<Pm, "interval_days" | "start_on" | "lead_days"> {
  return (
    pm.interval_days !== null && pm.start_on !== null && pm.lead_days !== null
  );
}

export interface PmOutcome {
  id: string;
  pm_id: string | null;
  cycle_index: number;
  due_on: string | null;
  ended_on: string;
  outcome: PmCycleOutcome;
  reason: string | null;
  work_order_id: string | null;
  work_order_code: string | null;
  /** Meter and combined PMs (#519): the cycle's due reading and the reading it ended at. */
  due_reading?: number | null;
  ended_reading?: number | null;
  /** The trigger that governed, and how far through its interval each trigger was. */
  governing?: PmTrigger | null;
  time_share?: number | null;
  meter_share?: number | null;
  time_interval_days?: number | null;
  meter_interval?: number | null;
  /** The cycle's own meter's unit; a synced row comes without it. */
  meter_unit?: string | null;
  /** Failed checklist steps on its work order: the PM detail's newest outcome only. */
  failed_steps?: number;
}

export function readPmOutcome(row: unknown): PmOutcome | null {
  if (!isObject(row)) return null;
  const outcomeId = id(row.id);
  const cycle = whole(row.cycle_index);
  const ended = day(row.ended_on);
  if (!outcomeId || cycle === null || !ended || !isPmCycleOutcome(row.outcome))
    return null;
  const outcome: PmOutcome = {
    id: outcomeId,
    pm_id: id(row.pm_id),
    cycle_index: cycle,
    due_on: day(row.due_on),
    ended_on: ended,
    outcome: row.outcome,
    reason: text(row.reason),
    work_order_id: id(row.work_order_id),
    work_order_code: text(row.work_order_code) || null,
  };
  if (row.governing === "time" || row.governing === "meter") {
    outcome.governing = row.governing;
    outcome.due_reading = number(row.due_reading);
    outcome.ended_reading = number(row.ended_reading);
    outcome.time_share = number(row.time_share);
    outcome.meter_share = number(row.meter_share);
    outcome.time_interval_days = whole(row.time_interval_days);
    outcome.meter_interval = number(row.meter_interval);
    outcome.meter_unit = text(row.meter_unit) || null;
  }
  const failed = whole(row.failed_steps);
  if (failed !== null) outcome.failed_steps = failed;
  return outcome;
}

/** Newest cycle first, as the PM page lists them. */
export function pmHistory(outcomes: readonly PmOutcome[]): PmOutcome[] {
  return [...outcomes].sort((a, b) => b.cycle_index - a.cycle_index);
}

export function pmImportedOff(
  pm: Pick<
    PmRow,
    "switched_off" | "switched_off_reason" | "switched_off_by_import"
  >,
) {
  const onlyImportsHadNoReason = pm.switched_off_reason == null;
  return (
    pm.switched_off && (pm.switched_off_by_import ?? onlyImportsHadNoReason)
  );
}

export function pmNotSwitchedOnYet(
  pm: Pick<PmRow, "switched_off" | "not_switched_on_yet">,
): boolean {
  return pm.switched_off && pm.not_switched_on_yet === true;
}

export interface PmOpenOrder {
  id: string;
  code: string | null;
  status: WorkOrderStatus | null;
  cycle_index: number;
  due_on: string;
  version: number | null;
  on_time_from: string | null;
  on_time_through: string | null;
  group_key: string | null;
  /** Work ever started on it, even if it is back in Scheduled (REST detail only). */
  started?: boolean;
  /** Its window has closed, as Complete would score it now (REST detail only). */
  late?: boolean;
}

const ENDED_STATUSES: readonly WorkOrderStatus[] = [
  "complete",
  "closed",
  "cancelled",
];

export function readPmOpenOrder(row: unknown): PmOpenOrder | null {
  if (!isObject(row)) return null;
  const orderId = id(row.id);
  const due = day(row.pm_due_on);
  const cycle = whole(row.pm_cycle_index);
  if (!orderId || !due) return null;
  const tolerance = number(row.pm_tolerance_days);
  const window = tolerance === null ? null : pmOnTimeWindow(due, tolerance);
  return {
    id: orderId,
    code: text(row.code) || null,
    status: isWorkOrderStatus(row.status) ? row.status : null,
    cycle_index: cycle ?? 0,
    due_on: due,
    version: whole(row.pm_version),
    on_time_from: window?.from ?? null,
    on_time_through: window?.through ?? null,
    group_key: text(row.group_key),
    ...(typeof row.started === "boolean" && { started: row.started }),
    ...(typeof row.late === "boolean" && { late: row.late }),
  };
}

export interface PmRowOpenOrder extends Omit<PmOpenOrder, "due_on"> {
  due_on: string | null;
  due_reading: number | null;
  tolerance_reading: number | null;
  reading_from: number | null;
  reading_through: number | null;
}

/** A PM's open order, whether its reader keeps due readings or not. */
export type PmAnyOpenOrder = PmOpenOrder | PmRowOpenOrder;

export function readPmRowOpenOrder(row: unknown): PmRowOpenOrder | null {
  if (!isObject(row)) return null;
  const reading = number(row.pm_due_reading);
  const window = number(row.pm_tolerance_reading);
  const dated = readPmOpenOrder(row);
  const orderId = id(row.id);
  if (!orderId || (!dated && reading === null)) return null;
  return {
    ...(dated ?? {
      id: orderId,
      code: text(row.code) || null,
      status: isWorkOrderStatus(row.status) ? row.status : null,
      cycle_index: whole(row.pm_cycle_index) ?? 0,
      version: whole(row.pm_version),
      on_time_from: null,
      on_time_through: null,
      group_key: null,
      ...(typeof row.started === "boolean" && { started: row.started }),
      ...(typeof row.late === "boolean" && { late: row.late }),
    }),
    due_on: dated?.due_on ?? null,
    due_reading: reading,
    tolerance_reading: reading === null ? null : window,
    reading_from: reading !== null && window !== null ? reading - window : null,
    reading_through:
      reading !== null && window !== null ? reading + window : null,
  };
}

/**
 * The PM's open order among work orders the client holds (the phone's synced
 * rows): the one on the PM's current cycle that has not ended. A reopened
 * order from an earlier cycle has a lower cycle number, so it never counts.
 */
export function pmOpenOrderOf(
  pm: Pick<Pm, "id" | "cycle_index">,
  orders: readonly WorkOrder[],
): PmOpenOrder | null {
  const order = orders.find(
    (o) =>
      o.pm?.id === pm.id &&
      o.pm.cycle_index === pm.cycle_index &&
      !ENDED_STATUSES.includes(o.status),
  );
  if (!order?.pm) return null;
  return {
    id: order.id,
    code: order.code,
    status: order.status,
    cycle_index: order.pm.cycle_index,
    due_on: order.pm.due_on,
    version: order.pm.version,
    on_time_from: order.pm.on_time_from,
    on_time_through: order.pm.on_time_through,
    group_key: order.pm.group_key,
  };
}

/** A work order's PM line: its number and title from the PM the client holds. */
export function withPmNames(
  order: WorkOrder,
  pms: readonly Pick<PmRow, "id" | "code" | "title">[],
): WorkOrder {
  const made = order.pm ?? order.pm_meter;
  if (!made || (made.code && made.title)) return order;
  const id = order.pm?.id ?? order.pm_meter?.pm_id;
  const pm = pms.find((p) => p.id === id);
  if (!pm) return order;
  const names = { ...(pm.code && { code: pm.code }), title: pm.title };
  return {
    ...order,
    ...(order.pm && { pm: { ...order.pm, ...names } }),
    ...(order.pm_meter && { pm_meter: { ...order.pm_meter, ...names } }),
  };
}

export type PmNext =
  | { kind: "date"; due_on: string; group_key: string }
  /** Floating: the next due point is set when the open order completes. */
  | { kind: "after_completion" }
  | { kind: "switched_off"; imported: boolean }
  /** The asset is Retired: the PM keeps its history and makes no more work. */
  | { kind: "ended" }
  | { kind: "not_scheduled" };

export type PmPausedBy = "out_of_service" | "in_storage";

export interface PmTolerance {
  share: number;
  source: "pm" | "site";
  /** Days each side of the due point (`pmTimeWindow`); 0 without a time trigger. */
  days: number;
  /** Reading each side of the due reading, on a meter or combined PM (#519). */
  reading?: number;
}

export function pmTolerance(
  pm: Pick<PmRow, "tolerance_share" | "interval_days" | "meter_interval">,
  siteShare: number,
): PmTolerance {
  const share = pm.tolerance_share ?? siteShare;
  return {
    share,
    source: pm.tolerance_share === null ? "site" : "pm",
    days:
      pm.interval_days == null
        ? 0
        : pmTimeWindow({
            interval_days: pm.interval_days,
            tolerance_share: share,
          }),
    ...(pm.meter_interval != null && { reading: share * pm.meter_interval }),
  };
}

/** A share as a percent, to at most two decimals: 0.1 is 10. */
export function pmPercent(share: number): number {
  return Math.round(share * 10_000) / 100;
}

export interface PmView<P extends PmScheduleRow = Pm> {
  pm: P;
  state: PmShownState;
  pausedBy: PmPausedBy | null;
  next: PmNext;
  open: PmAnyOpenOrder | null;
  last: PmOutcome | null;
  tolerance: PmTolerance;
}

export function pmView<P extends PmScheduleRow = Pm>(
  pm: P,
  facts: {
    assetState: PmAssetState;
    siteShare: number;
    open: PmAnyOpenOrder | null;
    last: PmOutcome | null;
  },
): PmView<P> {
  const state = pm.state ?? pmShownState(pm.switched_off, facts.assetState);
  const pausedBy =
    state === "paused" &&
    (facts.assetState === "out_of_service" || facts.assetState === "in_storage")
      ? facts.assetState
      : null;
  const next: PmNext =
    state === "ended"
      ? { kind: "ended" }
      : pm.switched_off
        ? { kind: "switched_off", imported: pmImportedOff(pm) }
        : pm.next_due_on
          ? {
              kind: "date",
              due_on: pm.next_due_on,
              group_key:
                pm.group_key ??
                pmGroupKey(pm.asset_id ?? pm.id, pm.next_due_on),
            }
          : pm.mode === "floating" &&
              (facts.open || pm.open_due_on || pm.open_due_reading != null)
            ? { kind: "after_completion" }
            : { kind: "not_scheduled" };
  return {
    pm,
    state,
    pausedBy,
    next,
    open: facts.open,
    last: facts.last,
    tolerance: pmTolerance(pm, facts.siteShare),
  };
}

export interface PmCapabilities {
  read: boolean;
  /** Create and edit (Planner, Supervisor, Manager, Admin). */
  build: boolean;
  /** Skip a cycle with a reason (Team lead, Planner, Supervisor). */
  skip: boolean;
  /** Set the site default and a PM's override (Admin). */
  editTolerance: boolean;
  /** Update the open work order to the saved version (Planner). */
  apply: boolean;
  /** Save a PM's checklist as a site template (Planner). */
  templates: boolean;
}

/** What a person may do with PMs at a site. A guest sees none. */
export function pmCapabilities(
  roles: readonly Role[],
  guest = false,
): PmCapabilities {
  const any = (action: Parameters<typeof can>[1]) =>
    !guest && roles.some((r) => can(r, action));
  return {
    read: any("readSiteRecords"),
    build: any("buildPms"),
    skip: any("skipPmCycle"),
    editTolerance: any("editSites"),
    apply: any("planWorkOrders"),
    templates: any("buildChecklists"),
  };
}

export type PmStateFilter = "all" | PmShownState;
export const pmStateFilters: readonly PmStateFilter[] = [
  "all",
  ...pmShownStates,
];

export interface PmListAsset {
  id: string;
  name: string;
  code: string | null;
  location: string | null;
}

/** One asset and its PMs; rows due in one week sit in one band. */
interface PmListGroup<P extends PmRow = Pm> {
  asset: PmListAsset;
  items: PmListItem<P>[];
}

export type PmListItem<P extends PmRow = Pm> =
  | { kind: "row"; row: PmView<P> }
  /** Two or more of the asset's PMs due the same week (PM rule 6). */
  | { kind: "week"; week_start: string; rows: PmView<P>[] };

export interface PmList<P extends PmRow = Pm> {
  groups: PmListGroup<P>[];
  /** PMs at the site. */
  total: number;
  /** PMs the search and filter keep. */
  shown: number;
}

/** Accents and case read alike, as web's command menu folds them: "cafe" finds "Café". */
const fold = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();

/** Whether any of the fields holds what was typed, accents and case aside. */
export function pmSearchFinds(
  query: string,
  fields: readonly (string | null)[],
): boolean {
  const words = fold(query.trim());
  return (
    !words ||
    fields.some((field) => field != null && fold(field).includes(words))
  );
}

export function pmSortable(
  pm: Pick<PmScheduleRow, "id" | "title" | "next_due_on" | "triggers">,
  live: boolean,
): PmDueSortable {
  const forecast = pm.triggers?.meter?.forecast;
  return {
    id: pm.id,
    title: pm.title,
    due_on: live ? pm.next_due_on : null,
    forecast_on: live && forecast?.kind === "date" ? forecast.on : null,
  };
}

const viewSortable = <P extends PmScheduleRow>(view: PmView<P>) =>
  pmSortable(
    view.pm,
    view.next.kind !== "ended" && view.next.kind !== "switched_off",
  );

/** Dated PMs first by due point, undated ones after them. */
export const pmByDue = <P extends PmScheduleRow>(a: PmView<P>, b: PmView<P>) =>
  pmDueOrder(viewSortable(a), viewSortable(b));

/**
 * The register: grouped by asset name and code, dated PMs first by due
 * point, undated ones after them with their asset. Search matches the PM's
 * title or number and the asset's name or code.
 */
export function pmList<P extends PmRow = Pm>(
  views: readonly PmView<P>[],
  assetOf: (pm: P) => PmListAsset,
  filter: { query: string; state: PmStateFilter; dueFirst?: boolean },
): PmList<P> {
  const byAsset = new Map<string, { asset: PmListAsset; views: PmView<P>[] }>();
  let shown = 0;
  for (const view of views) {
    const asset = assetOf(view.pm);
    if (filter.state !== "all" && view.state !== filter.state) continue;
    const fields = [
      view.pm.title,
      view.pm.code,
      asset.name,
      asset.code,
      view.open?.code ?? null,
    ];
    if (!pmSearchFinds(filter.query, fields)) continue;
    shown += 1;
    const entry = byAsset.get(asset.id) ?? { asset, views: [] };
    entry.views.push(view);
    byAsset.set(asset.id, entry);
  }
  const groups = [...byAsset.values()]
    .map(({ asset, views: rows }) => {
      rows.sort(pmByDue);
      const first = rows[0];
      const day =
        filter.dueFirst && first ? pmSortDay(viewSortable(first)) : null;
      return { asset, rows, day };
    })
    .sort((a, b) => {
      if (a.day !== b.day) {
        if (a.day === null) return 1;
        if (b.day === null) return -1;
        return a.day.localeCompare(b.day);
      }
      return (
        a.asset.name.localeCompare(b.asset.name) ||
        (a.asset.code ?? "").localeCompare(b.asset.code ?? "") ||
        a.asset.id.localeCompare(b.asset.id)
      );
    })
    .map(({ asset, rows }) => ({ asset, items: weekBands(rows) }));
  return { groups, total: views.length, shown };
}

function weekBands<P extends PmRow>(rows: PmView<P>[]): PmListItem<P>[] {
  const counts = new Map<string, number>();
  for (const row of rows)
    if (row.next.kind === "date")
      counts.set(row.next.group_key, (counts.get(row.next.group_key) ?? 0) + 1);
  const items: PmListItem<P>[] = [];
  for (const row of rows) {
    const key = row.next.kind === "date" ? row.next.group_key : null;
    const last = items.at(-1);
    if (key && (counts.get(key) ?? 0) > 1) {
      if (
        last?.kind === "week" &&
        last.rows[0]?.next.kind === "date" &&
        last.rows[0].next.group_key === key
      )
        last.rows.push(row);
      else
        items.push({
          kind: "week",
          week_start: key.slice(key.indexOf(":") + 1),
          rows: [row],
        });
    } else items.push({ kind: "row", row });
  }
  return items;
}

/** A draft whose schedule is checked: an asset PM's, or a route's with no asset. */
export type PmScheduleDraft = Omit<PmDraft, "asset_id"> & {
  asset_id: string | null;
};

/** The setup form as typed. Numbers stay text until checked. */
export interface PmDraft {
  asset_id: string;
  title: string;
  mode: PmMode;
  interval_days: string;
  start_on: string;
  lead_days: string;
  sub_type_id: string;
  estimated_hours: string;
  default_crew_id: string;
  urgency: Urgency;
  /** Admin only: inherit the site's share, or set this PM's own. */
  tolerance: "site" | "pm";
  tolerance_percent: string;
  /** What each work order carries; kept grouped by section (`addPmStep`). */
  checklist: ChecklistStepFields[];
  parts: PmPartDraft[];
  /** #519: the triggers picked; absent reads as time. */
  trigger?: PmTriggerChoice;
  meter_id?: string;
  meter_interval?: string;
  start_reading?: string;
  /** A whole percent, 0 to 99. */
  meter_lead_percent?: string;
}

export type PmTriggerChoice = "time" | "meter" | "both";

export function pmTriggerChoice(pm: PmScheduleRow): PmTriggerChoice {
  if (!pm.meter_id) return "time";
  return pmHasTime(pm) ? "both" : "meter";
}

/** A new PM: Fixed and Normal, starting today (DESIGN.md, PM setup). */
export function newPmDraft(today: string, assetId = ""): PmDraft {
  return {
    asset_id: assetId,
    title: "",
    mode: "fixed",
    interval_days: "",
    start_on: today,
    lead_days: "",
    sub_type_id: "",
    estimated_hours: "",
    default_crew_id: "",
    urgency: "normal",
    tolerance: "site",
    tolerance_percent: "",
    checklist: [],
    parts: [],
    trigger: "time",
    meter_id: "",
    meter_interval: "",
    start_reading: "",
    meter_lead_percent: "10",
  };
}

export function pmDraftOf<P extends PmScheduleRow>(
  pm: P,
): PmScheduleDraft & Pick<P, "asset_id"> {
  const text = (n: number | null | undefined) => (n == null ? "" : String(n));
  return {
    asset_id: pm.asset_id,
    title: pm.title,
    mode: pm.mode,
    interval_days: text(pm.interval_days),
    start_on: pm.start_on ?? "",
    lead_days: text(pm.lead_days),
    sub_type_id: pm.sub_type_id ?? "",
    estimated_hours:
      pm.estimated_hours === null ? "" : String(pm.estimated_hours),
    default_crew_id: pm.default_crew_id ?? "",
    urgency: pm.urgency,
    tolerance: pm.tolerance_share === null ? "site" : "pm",
    tolerance_percent:
      pm.tolerance_share === null ? "" : String(pmPercent(pm.tolerance_share)),
    checklist: pm.checklist ?? [],
    parts: pmPartDraftsOf(pm.parts ?? []),
    trigger: pmTriggerChoice(pm),
    meter_id: pm.meter_id ?? "",
    meter_interval: text(pm.meter_interval),
    start_reading: text(pm.start_reading),
    meter_lead_percent: String(pm.meter_lead_percent ?? 10),
  };
}

export const pmFields = [
  "asset_id",
  "title",
  "interval_days",
  "start_on",
  "lead_days",
  "estimated_hours",
  "tolerance_share",
] as const;
export type PmField = (typeof pmFields)[number];

export const pmFieldProblems = [
  "blank",
  "too_long",
  "not_whole_days",
  "interval_not_positive",
  "lead_not_shorter",
  "too_far",
  "not_a_date",
  "not_hours",
  "share_out_of_range",
] as const;
export type PmFieldProblem = (typeof pmFieldProblems)[number];

export const pmMeterFields = [
  "meter_id",
  "meter_interval",
  "start_reading",
  "meter_lead_percent",
] as const;
export type PmMeterField = (typeof pmMeterFields)[number];

export const pmMeterFieldProblems = [
  "blank",
  "not_a_number",
  "interval_not_positive",
  "reading_negative",
  "not_whole_percent",
  "not_on_asset",
] as const;
export type PmMeterFieldProblem = (typeof pmMeterFieldProblems)[number];

export interface PmDraftCheck {
  problems: Partial<Record<PmField, PmFieldProblem>>;
  meterProblems: Partial<Record<PmMeterField, PmMeterFieldProblem>>;
  /** The longest lead the typed interval allows, once the interval is valid. */
  leadMax: number | null;
  /** The plan the engine checks, once the schedule fields read. */
  plan: PmPlan | null;
  /** The checklist's or parts' first problem, and at which step or part. */
  contents: PmCarriesRefusal | null;
  ok: boolean;
}

const WHOLE = /^\d+$/;
const LAST_DAY = pmDay("9999-12-31");

function wholeOf(typed: string): number | "blank" | "not_whole_days" {
  const trimmed = typed.trim();
  if (trimmed === "") return "blank";
  return WHOLE.test(trimmed) ? Number(trimmed) : "not_whole_days";
}

/** A typed percent as a share, or null: `10` is 0.1, at most two decimals. */
export function pmShareOf(typed: string): number | null {
  const trimmed = typed.trim().replace(",", ".");
  if (!/^\d{1,2}(?:\.\d{1,2})?$/.test(trimmed)) return null;
  return Number(trimmed) / 100;
}

function draftShare(draft: PmScheduleDraft, siteShare: number): number | null {
  return draft.tolerance === "site"
    ? siteShare
    : pmShareOf(draft.tolerance_percent);
}

/**
 * The meter block as typed (#519), checked as the server checks it: an
 * interval above 0 and a start reading of 0 or more, decimals allowed, and
 * a whole lead percent from 0 to 99. `meters` are the asset's meters, when
 * the form has them.
 */
export function checkPmMeter(
  draft: PmScheduleDraft,
  meters?: readonly { id: string; asset_id: string }[],
): {
  problems: Partial<Record<PmMeterField, PmMeterFieldProblem>>;
  meter: {
    meter_id: string;
    interval: number;
    start_reading: number;
    lead_percent: number;
  } | null;
} {
  const problems: Partial<Record<PmMeterField, PmMeterFieldProblem>> = {};
  const meterId = (draft.meter_id ?? "").trim().toLowerCase();
  if (!UUID.test(meterId)) problems.meter_id = "blank";
  else if (
    meters &&
    !meters.some((m) => m.id === meterId && m.asset_id === draft.asset_id)
  )
    problems.meter_id = "not_on_asset";
  const typed = (value: string | undefined) => {
    const trimmed = (value ?? "").trim();
    return trimmed === ""
      ? ("blank" as const)
      : (numberInput(trimmed) ?? ("not_a_number" as const));
  };
  const interval = typed(draft.meter_interval);
  if (typeof interval !== "number") problems.meter_interval = interval;
  else if (interval <= 0) problems.meter_interval = "interval_not_positive";
  const start = typed(draft.start_reading);
  if (typeof start !== "number") problems.start_reading = start;
  else if (start < 0) problems.start_reading = "reading_negative";
  const leadText = (draft.meter_lead_percent ?? "").trim();
  const lead = /^\d{1,2}$/.test(leadText) ? Number(leadText) : null;
  if (leadText === "") problems.meter_lead_percent = "blank";
  else if (lead === null) problems.meter_lead_percent = "not_whole_percent";
  return {
    problems,
    meter:
      Object.keys(problems).length === 0 &&
      typeof interval === "number" &&
      typeof start === "number" &&
      lead !== null
        ? {
            meter_id: meterId,
            interval,
            start_reading: start,
            lead_percent: lead,
          }
        : null,
  };
}

/**
 * Checks the form the way the server will, with the engine's own plan check
 * (`pmPlanError`) for the schedule, so the lead limit shows before saving.
 */
export function checkPmDraft(
  draft: PmScheduleDraft,
  at: {
    today: string;
    siteShare: number;
    meters?: readonly { id: string; asset_id: string }[];
  },
): PmDraftCheck {
  const trigger = draft.trigger ?? "time";
  const problems: Partial<Record<PmField, PmFieldProblem>> = {};
  if (draft.asset_id !== null && !UUID.test(draft.asset_id))
    problems.asset_id = "blank";
  const title = titleProblem(draft.title);
  if (title === "blank" || title === "too_long") problems.title = title;
  const hours = estimateProblem(draft.estimated_hours);
  if (hours) problems.estimated_hours = "not_hours";
  const share = draftShare(draft, at.siteShare);
  if (share === null) problems.tolerance_share = "share_out_of_range";
  const metered = trigger === "time" ? null : checkPmMeter(draft, at.meters);
  const meterProblems = metered?.problems ?? {};
  const meter = metered?.meter
    ? {
        interval: metered.meter.interval,
        lead_share: metered.meter.lead_percent / 100,
        start_reading: metered.meter.start_reading,
        tolerance_share: share ?? PM_DEFAULT_SHARE,
      }
    : null;

  let leadMax: number | null = null;
  let plan: PmPlan | null = null;
  if (trigger === "meter") {
    if (meter)
      plan = {
        kind: "asset",
        mode: draft.mode,
        meter,
        asset_ids: [draft.asset_id || "asset"],
        time: null,
      };
  } else {
    const start = draft.start_on.trim();
    if (!isDay(start) || start < "0100-01-01") problems.start_on = "not_a_date";
    const interval = wholeOf(draft.interval_days);
    const lead = wholeOf(draft.lead_days);
    if (typeof interval !== "number") problems.interval_days = interval;
    if (typeof lead !== "number") problems.lead_days = lead;
    if (typeof interval === "number" && !problems.start_on) {
      const from = Math.max(pmDay(at.today), pmDay(start));
      if (interval > LAST_DAY - from) problems.interval_days = "too_far";
      else {
        plan = {
          kind: "asset",
          mode: draft.mode,
          meter: trigger === "both" ? meter : null,
          asset_ids: [draft.asset_id || "asset"],
          time: {
            start_day: pmDay(start),
            interval_days: interval,
            lead_days: typeof lead === "number" ? lead : 0,
            tolerance_share: share ?? PM_DEFAULT_SHARE,
          },
        };
        const error = pmPlanError(plan);
        if (error === "interval_not_positive")
          problems.interval_days = "interval_not_positive";
        else if (interval > 0) leadMax = interval - 1;
        if (error === "time_lead_not_shorter" && typeof lead === "number")
          problems.lead_days = "lead_not_shorter";
        if (error === "share_out_of_range")
          problems.tolerance_share = "share_out_of_range";
        if (typeof lead !== "number" || share === null || error) plan = null;
      }
    }
  }
  const carried = pmContentsOf(draft);
  const contents = "problem" in carried ? carried : null;
  const scheduled =
    Object.keys(problems).length === 0 &&
    Object.keys(meterProblems).length === 0;
  return {
    problems,
    meterProblems,
    leadMax,
    plan: scheduled ? plan : null,
    contents,
    ok: scheduled && contents === null,
  };
}

/**
 * The body `POST`/`PATCH /pms` takes. Only a person who may edit tolerance
 * ever sends `tolerance_share`; the server refuses it from anyone else. An
 * Admin sends it on a new PM only to override, and on an edit only when it
 * changed.
 */
export function pmSaveBody(
  draft: PmScheduleDraft,
  at: { editTolerance: boolean; current?: PmScheduleRow },
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    ...(at.current && { version: at.current.version }),
    asset_id: draft.asset_id,
    title: draft.title.trim(),
    mode: draft.mode,
    interval_days: Number(draft.interval_days.trim()),
    start_on: draft.start_on.trim(),
    lead_days: Number(draft.lead_days.trim()),
    sub_type_id: draft.sub_type_id || null,
    estimated_hours: estimateValue(draft.estimated_hours),
    default_crew_id: draft.default_crew_id || null,
    urgency: draft.urgency,
  };
  const carried = pmContentsOf(draft);
  if (!("problem" in carried)) {
    body.checklist = carried.checklist;
    body.parts = carried.parts;
  }
  if (at.editTolerance) {
    const share =
      draft.tolerance === "site" ? null : pmShareOf(draft.tolerance_percent);
    const before = at.current ? at.current.tolerance_share : null;
    if (share !== before) body.tolerance_share = share;
  }
  const trigger = draft.trigger ?? "time";
  if (trigger === "meter")
    Object.assign(body, {
      interval_days: null,
      start_on: null,
      lead_days: null,
    });
  if (trigger === "time") {
    if (at.current?.meter_id)
      Object.assign(body, {
        meter_id: null,
        meter_interval: null,
        start_reading: null,
      });
  } else
    Object.assign(body, {
      meter_id: (draft.meter_id ?? "").trim().toLowerCase(),
      meter_interval: numberInput(draft.meter_interval ?? ""),
      start_reading: numberInput(draft.start_reading ?? ""),
      meter_lead_percent: Number((draft.meter_lead_percent ?? "").trim()),
    });
  return body;
}

/** The schedule fields an edit changed, which make the server work it out again. */
export function pmScheduleChanged(
  draft: PmScheduleDraft,
  pm: PmScheduleRow,
): boolean {
  const trigger = draft.trigger ?? "time";
  const meter = trigger !== "time";
  const time = trigger !== "meter";
  const same = (typed: string | undefined, saved: number | null | undefined) =>
    saved == null
      ? (typed ?? "").trim() === ""
      : numberInput(typed ?? "") === saved;
  return (
    draft.mode !== pm.mode ||
    trigger !== pmTriggerChoice(pm) ||
    (time &&
      (draft.interval_days.trim() !== String(pm.interval_days) ||
        draft.lead_days.trim() !== String(pm.lead_days) ||
        draft.start_on.trim() !== pm.start_on)) ||
    (meter &&
      ((draft.meter_id ?? "").trim().toLowerCase() !== pm.meter_id ||
        !same(draft.meter_interval, pm.meter_interval) ||
        !same(draft.start_reading, pm.start_reading) ||
        (draft.meter_lead_percent ?? "").trim() !==
          String(pm.meter_lead_percent ?? 10)))
  );
}

export type PmPreview =
  /** The fields don't make a schedule yet; they are kept. */
  | { kind: "none"; why?: PmPreviewWait }
  | { kind: "failed"; code: PmScheduleErrorCode }
  | {
      kind: "ready";
      /** The first cycle from the start date, as entered. */
      first: {
        due_on: string;
        order_on: string | null;
        on_time_from: string;
        on_time_through: string;
      };
      /** Fixed: the cycle after; floating: after completion. */
      following:
        | { kind: "date"; due_on: string }
        | { kind: "after_completion" };
      /** The engine's current next due, when it differs from the first. */
      current:
        | { kind: "date"; due_on: string }
        | { kind: "after_completion" }
        /** An edit with an open order: the new schedule follows that order. */
        | { kind: "after_open_order"; due_on: string }
        | null;
      /** The due point of the work order saving opens at once. */
      opens_order: PmDuePoint | null;
      tolerance: PmTolerance;
    }
  | PmTriggerPreview;

/**
 * The setup preview, from the engine in the site's calendar. `today` is the
 * site's day (`siteToday`). An edit whose schedule fields are unchanged
 * shows the PM's saved next due as current. A changed schedule follows the
 * server's save: an open order keeps its due point and the new schedule
 * applies after it; otherwise it starts from today or the day after the
 * last recorded due point (`lastDue`), whichever is later.
 */
export function pmPreview(
  draft: PmScheduleDraft,
  at: {
    today: string;
    siteShare: number;
    assetState?: PmAssetState;
    current?: PmScheduleRow;
    open?: PmAnyOpenOrder | null;
    lastDue?: string | null;
    meter?: PmMeterInfo | null;
  },
): PmPreview {
  const check = checkPmDraft(draft, at);
  const plan = check.plan;
  const same_meter =
    at.current?.meter_id != null &&
    (draft.meter_id ?? "").trim().toLowerCase() === at.current.meter_id;
  if ((draft.trigger ?? "time") !== "time") {
    if (!plan) return { kind: "none", why: pmPreviewWait(check) };
    try {
      return pmTriggerPreview(plan, {
        ...at,
        source: draft.tolerance,
        changed: at.current ? pmScheduleChanged(draft, at.current) : true,
        same_meter,
      });
    } catch (err) {
      if (err instanceof PmScheduleError)
        return { kind: "failed", code: err.code };
      throw err;
    }
  }
  if (!plan?.time) return { kind: "none" };
  const time = plan.time;
  const asset = plan.asset_ids[0] as string;
  try {
    const begun = startPm(plan, {
      day: time.start_day,
      assets: { [asset]: "in_service" },
    });
    const due = begun.state.time_due;
    if (due === null) return { kind: "failed", code: "trigger_out_of_range" };
    const reached = stepPm(begun.state, { type: "advance", day: due });
    const made = [...begun.effects, ...reached.effects].find(
      (e) => e.type === "create_work_order",
    );
    const opened = reached.state.open;
    const window = pmOnTimeWindow(pmIsoDay(due), pmTimeWindow(time));
    const following =
      plan.mode === "floating" || !opened || opened.next_grid === null
        ? ({ kind: "after_completion" } as const)
        : ({ kind: "date", due_on: pmIsoDay(opened.next_grid) } as const);
    let current: Extract<PmPreview, { kind: "ready" }>["current"] = null;
    let opens_order: PmDuePoint | null = null;
    const saved = at.current;
    const openDue = at.open?.due_on ?? saved?.open_due_on ?? null;
    if (saved?.switched_off) current = null;
    else if (saved && !pmScheduleChanged(draft, saved)) {
      if (saved.next_due_on && saved.next_due_on !== pmIsoDay(due))
        current = { kind: "date", due_on: saved.next_due_on };
      else if (!saved.next_due_on && saved.mode === "floating" && openDue)
        current = { kind: "after_completion" };
    } else if (saved && openDue)
      current = { kind: "after_open_order", due_on: openDue };
    else {
      const { step } = pmSaveStep(plan, { ...at, same_meter });
      const next = step.state.time_due;
      if (next !== null && next !== due)
        current = { kind: "date", due_on: pmIsoDay(next) };
      opens_order = pmOpenedBy(step);
    }
    return {
      kind: "ready",
      first: {
        due_on: pmIsoDay(due),
        order_on:
          made?.type === "create_work_order"
            ? pmIsoDay(made.work_order.created_day)
            : null,
        on_time_from: window.from,
        on_time_through: window.through,
      },
      following,
      current,
      opens_order,
      tolerance: {
        share: time.tolerance_share,
        source: draft.tolerance,
        days: pmTimeWindow(time),
      },
    };
  } catch (err) {
    if (err instanceof PmScheduleError)
      return { kind: "failed", code: err.code };
    throw err;
  }
}

/** The cycle a skip would end, or null when the PM has none to skip. */
export interface PmSkipTarget {
  cycle_index: number;
  /** The open order's due point, else the next one. */
  due_on: string | null;
  order: PmAnyOpenOrder | null;
  /** The asset is paused: the skip may record `Paused` (PM rule 9). */
  pausedBy: PmPausedBy | null;
}

export function pmSkipTarget(view: PmView<PmScheduleRow>): PmSkipTarget | null {
  if (view.state === "ended" || view.pm.switched_off) return null;
  const due =
    view.open?.due_on ?? (view.next.kind === "date" ? view.next.due_on : null);
  if (!view.open && !due) return null;
  return {
    cycle_index: view.pm.cycle_index,
    due_on: due,
    order: view.open,
    pausedBy: view.pausedBy,
  };
}

/** The body `POST …/skip` and the outbox `pm`/`skip` command take. */
export function pmSkipBody(
  target: Pick<PmSkipTarget, "cycle_index" | "pausedBy">,
  reason: string,
  becausePaused: boolean,
): { cycle_index: number; reason: string; because?: "asset_not_in_service" } {
  return {
    cycle_index: target.cycle_index,
    reason: reason.trim(),
    ...(becausePaused &&
      target.pausedBy && { because: "asset_not_in_service" as const }),
  };
}
