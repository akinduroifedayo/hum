import { randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { t } from "@hum/i18n/server";
import { englishRecordText } from "@hum/i18n/session";
import {
  type ChecklistStepFields,
  editPmSchedule,
  isDay,
  isLinkedPlannedPart,
  isPmCarriesRefusal,
  isUrgency,
  MAX_TEMPLATE_STEPS,
  moveReasonProblem,
  type PlannedPart,
  type PmAssetState,
  type PmCarriesRefusal,
  type PmCycleOutcome,
  type PmCycleRecord,
  type PmEffect,
  type PmEvent,
  type PmKind,
  type PmMeterHistory,
  type PmMeterInfo,
  type PmMeterNote,
  type PmMeterSide,
  type PmMode,
  type PmPlan,
  PmScheduleError,
  type PmScheduleErrorCode,
  type PmState,
  type PmStep,
  pmAssetsNow,
  pmAssetsState,
  pmDay,
  pmDecidedStops,
  pmDueOrder,
  pmGroupKey,
  pmIsoDay,
  pmMeterChange,
  pmMeterWindow,
  pmNeedsAttention,
  pmNextCheck,
  pmNextDue,
  pmNoForecast,
  pmOpenCycle,
  pmOpensAt,
  pmReadingAt,
  pmShownState,
  pmSortable,
  pmTimeWindow,
  pmTriggers,
  type RouteStop,
  readPlannedPartInputs,
  readPmChecklist,
  samePmTriggers,
  settlePmMeter,
  siteToday,
  startPmSchedule,
  stepPm,
  templateNameProblem,
  type Urgency,
  type WorkOrderStatus,
  workOrderFieldsProblem,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs, mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import { nameTaken, templateRow } from "./checklists.ts";
import { asSystem } from "./close-out.ts";
import { emitEvent } from "./events.ts";
import { type Meter, readMeterHistory } from "./meter-history.ts";
import {
  lockPartReservations,
  reserveNewPmParts,
} from "./part-reservation-store.ts";
import { aiMarksOf, linkedProcedures } from "./pm-ai-marks.ts";
import { INTERVAL_APPROVAL_SQL } from "./pm-interval-proposal.ts";
import {
  checkpointsOf,
  createCheckpoints,
  routeDecisions,
  routeHolds,
  routeView,
  syncCheckpointStates,
} from "./route-checkpoints.ts";
import { restoredFrom } from "./since-restore.ts";
import { openQuietStockAlerts } from "./stock-replenishment.ts";
import { cancelWorkOrder, insertWorkOrder } from "./work-orders.ts";

const SYSTEM_PM = "system:pm";
const ASSET_RETIRED = englishRecordText("session.records.assetRetired");
const ROUTE_PAUSED = englishRecordText("session.records.routePaused");
const PROCEDURE_GONE = englishRecordText("session.records.procedureGone");
const PROCEDURE_REPLACED = englishRecordText(
  "session.records.procedureReplaced",
);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPEN_ORDER = `NOT pm_cycle_ended AND deleted_at IS NULL
  AND status NOT IN ('complete', 'closed', 'cancelled')`;

type Db = Pool | PoolClient;
export type PmError = {
  error:
    | "not_found"
    | "role_refused"
    | "bad_request"
    | "pm_changed"
    | "pm_cycle_changed"
    | "pm_asset_retired"
    | "pm_already_switched_off"
    | "pm_not_switched_off"
    | "pm_work_order_open"
    | "pm_paused"
    | "pm_procedures_unapproved"
    | "pm_procedures_missing"
    | "pm_switched_off"
    | "pm_not_overdue_for_completion"
    | "pm_version_changed"
    | "pm_work_order_changed"
    | "no_open_work_order"
    | "work_order_started"
    | "work_order_locked"
    | "checklist_frozen"
    | "checklist_template_retired"
    | "checklist_template_name_taken"
    | "checklist_empty";
  field?: string;
  problem?: string;
  index?: number;
};

interface PmInputs {
  asset_id: string;
  title: string;
  sub_type_id: string | null;
  mode: PmMode;
  interval_days: number | null;
  start_on: string | null;
  lead_days: number | null;
  meter_id: string | null;
  meter_interval: number | null;
  start_reading: number | null;
  meter_lead_percent: number;
  estimated_hours: number | null;
  default_crew_id: string | null;
  urgency: Urgency;
  tolerance_share: number | null;
}

export interface PmRow extends Omit<PmInputs, "asset_id"> {
  /** Null on a route (#522), which is on `location_id` and walks `checkpoints`. */
  asset_id: string | null;
  kind: PmKind;
  checkpoints: RouteStop[];
  /** A route's assets now, by id. */
  assets: Record<string, PmAssetState> | null;
  id: string;
  code: string;
  checklist: ChecklistStepFields[];
  parts: PlannedPart[];
  site_id: string;
  version: number;
  field_versions: Record<string, number>;
  switched_off: boolean;
  switched_off_reason: string | null;
  switched_off_by: string | null;
  switched_off_by_name: string | null;
  switched_off_at: Date | null;
  switched_off_by_import: boolean;
  not_switched_on_yet: boolean;
  start_on_chosen: boolean;
  work_type: "preventive";
  next_due_on: string | null;
  next_due_reading: number | null;
  next_check_on: string | null;
  /** The meter's rollover adjustment the schedule's points already carry. */
  meter_adjustment: number;
  last_completed_at: Date | null;
  cycle_index: number;
  schedule: PmState | null;
  /** The asset's; null on a route, whose assets' states are in `assets`. */
  asset_state: PmAssetState | null;
  asset_name: string | null;
  asset_code: string | null;
  location_id: string;
  time_zone: string;
  pm_tolerance_share: number;
}

interface CurrentOrder {
  id: string;
  status: WorkOrderStatus;
  pm_cycle_index: number;
}

interface CarriedInstruction {
  document_id: string;
  title: string;
  safety: boolean;
  version_id: string;
  number: number;
}

interface PmSnapshot {
  checklist: ChecklistStepFields[];
  parts: PlannedPart[];
  instructions: CarriedInstruction[];
  /** A route's stops (#522). */
  checkpoints?: RouteStop[];
}

interface PmVersion {
  id: string;
  number: number;
  created_at: Date;
  created_by: string;
  created_by_name: string;
}

interface Outcome {
  id: string;
  cycle_index: number;
  due_on: string | null;
  ended_on: string;
  outcome: PmCycleOutcome;
  reason: string | null;
  switched_off_by: string | null;
  switched_off_by_name: string | null;
  switched_off_at: Date | null;
  work_order_id: string | null;
  work_order_code: string | null;
  /** On the newest outcome in the PM detail only. */
  failed_steps?: number;
}

export interface PmSkip {
  kind: "skip";
  cycle_index: number;
  reason: string;
  because?: "asset_not_in_service";
}

const object = (raw: unknown): raw is Record<string, unknown> =>
  raw !== null && typeof raw === "object" && !Array.isArray(raw);
const uuid = (value: unknown): value is string =>
  typeof value === "string" && UUID.test(value);
const optionalId = (value: unknown): value is string | null =>
  value === null || uuid(value);
const share = (value: unknown): value is number =>
  typeof value === "number" && value >= 0 && value < 1;
const positiveInt = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;
const bad = (field: string): PmError => ({ error: "bad_request", field });

const refused = (refusal: PmCarriesRefusal): PmError => ({
  error: "bad_request",
  ...refusal,
});

/**
 * Resolves planned parts sent to save a PM (#1115):
 * - Unlinked entries (`{ name, quantity }`) are preserved as-is.
 * - Linked entries (`{ part_id, quantity }`) are verified against the site's
 *   visible catalogue (shared organisation parts or local site parts) and
 *   hydrated with the authoritative `{ part_id, part_code, name, stock_unit }`.
 */
async function resolvePlannedParts(
  client: PoolClient,
  site: string,
  rawParts: unknown,
  existing: readonly PlannedPart[],
): Promise<PlannedPart[] | PmCarriesRefusal> {
  const inputs = readPlannedPartInputs(rawParts);
  if (isPmCarriesRefusal(inputs)) return inputs;

  const wantedIds = [
    ...new Set(
      inputs.flatMap((entry) => ("part_id" in entry ? [entry.part_id] : [])),
    ),
  ];
  const byId = new Map<
    string,
    {
      id: string;
      code: string;
      name: string;
      stock_unit: string;
      deleted_at: Date | null;
    }
  >();
  if (wantedIds.length > 0) {
    const rows = await client.query<{
      id: string;
      code: string;
      name: string;
      stock_unit: string;
      deleted_at: Date | null;
    }>(
      `SELECT p.id, p.code, p.name, p.stock_unit, p.deleted_at
       FROM part p
       JOIN site s ON s.id = $1
       WHERE p.id = ANY($2::uuid[])
         AND p.organisation_id = s.organisation_id
         AND (p.site_id IS NULL OR p.site_id = s.id)
       ORDER BY p.id FOR SHARE OF p`,
      [site, wantedIds],
    );
    for (const row of rows.rows) byId.set(row.id.toLowerCase(), row);
  }

  const prevById = new Map(
    existing
      .filter(isLinkedPlannedPart)
      .map((part) => [part.part_id.toLowerCase(), part]),
  );

  const resolved: PlannedPart[] = [];
  for (const [index, entry] of inputs.entries()) {
    if (!("part_id" in entry)) {
      resolved.push({ name: entry.name, quantity: entry.quantity });
      continue;
    }
    const found = byId.get(entry.part_id);
    if (!found) return { field: "parts", problem: "part_not_found", index };
    if (found.deleted_at !== null) {
      const prev = prevById.get(entry.part_id);
      if (!prev) return { field: "parts", problem: "part_not_found", index };
      resolved.push({
        part_id: prev.part_id,
        part_code: prev.part_code,
        name: prev.name,
        stock_unit: prev.stock_unit,
        quantity: entry.quantity,
      });
      continue;
    }
    resolved.push({
      part_id: found.id.toLowerCase(),
      part_code: found.code,
      name: found.name,
      stock_unit: found.stock_unit,
      quantity: entry.quantity,
    });
  }
  return resolved;
}

/** The checklist and parts a save sends, stored as JSON, or why not. */
async function carriedOf(
  client: PoolClient,
  site: string,
  raw: Record<string, unknown>,
  existingParts: readonly PlannedPart[],
): Promise<
  | { fields: Record<string, unknown>; resolvedParts: PlannedPart[] | null }
  | PmCarriesRefusal
> {
  const fields: Record<string, unknown> = {};
  let resolvedParts: PlannedPart[] | null = null;
  if ("checklist" in raw) {
    const steps = readPmChecklist(raw.checklist);
    if (isPmCarriesRefusal(steps)) return steps;
    fields.checklist = JSON.stringify(steps);
  }
  if ("parts" in raw) {
    const parts = await resolvePlannedParts(
      client,
      site,
      raw.parts,
      existingParts,
    );
    if (isPmCarriesRefusal(parts)) return parts;
    resolvedParts = parts;
    fields.parts = JSON.stringify(parts);
  }
  return { fields, resolvedParts };
}

const DEFAULTS = {
  sub_type_id: null,
  mode: "fixed",
  interval_days: null,
  start_on: null,
  lead_days: null,
  meter_id: null,
  meter_interval: null,
  start_reading: null,
  meter_lead_percent: 10,
  estimated_hours: null,
  default_crew_id: null,
  urgency: "normal",
  tolerance_share: null,
} as const;

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const problem = (field: string, why: string): PmError => ({
  error: "bad_request",
  field,
  problem: why,
});

type TimeInputs = Pick<PmInputs, "interval_days" | "start_on" | "lead_days">;
type MeterInputs = Pick<
  PmInputs,
  "meter_id" | "meter_interval" | "start_reading" | "meter_lead_percent"
>;

function readTime(
  raw: Record<string, unknown>,
  today: number,
): TimeInputs | PmError {
  const { interval_days, start_on, lead_days } = raw;
  if (interval_days == null && start_on == null && lead_days == null)
    return { interval_days: null, start_on: null, lead_days: null };
  if (!isDay(start_on) || start_on < "0100-01-01") return bad("start_on");
  if (
    !positiveInt(interval_days) ||
    interval_days > pmDay("9999-12-31") - Math.max(today, pmDay(start_on))
  )
    return bad("interval_days");
  if (
    typeof lead_days !== "number" ||
    !Number.isInteger(lead_days) ||
    lead_days < 0 ||
    lead_days >= interval_days
  )
    return bad("lead_days");
  return { interval_days, start_on, lead_days };
}

function readMeter(raw: Record<string, unknown>): MeterInputs | PmError {
  const { meter_id, meter_interval, start_reading, meter_lead_percent } = raw;
  if (
    typeof meter_lead_percent !== "number" ||
    !Number.isInteger(meter_lead_percent) ||
    meter_lead_percent < 0 ||
    meter_lead_percent > 99
  )
    return problem("meter_lead_percent", "not_whole_percent");
  if (meter_id == null && meter_interval == null && start_reading == null)
    return {
      meter_id: null,
      meter_interval: null,
      start_reading: null,
      meter_lead_percent,
    };
  if (!uuid(meter_id)) return bad("meter_id");
  if (!finite(meter_interval)) return bad("meter_interval");
  if (meter_interval <= 0)
    return problem("meter_interval", "interval_not_positive");
  if (!finite(start_reading)) return bad("start_reading");
  if (start_reading < 0) return problem("start_reading", "reading_negative");
  return {
    meter_id: meter_id.toLowerCase(),
    meter_interval,
    start_reading,
    meter_lead_percent,
  };
}

function readInputs(
  raw: Record<string, unknown>,
  today: number,
): PmInputs | PmError {
  const {
    asset_id,
    title,
    sub_type_id,
    mode,
    estimated_hours,
    default_crew_id,
    urgency,
    tolerance_share,
  } = raw;
  if (!uuid(asset_id)) return bad("asset_id");
  if (typeof title !== "string") return bad("title");
  if (estimated_hours !== null && typeof estimated_hours !== "number")
    return bad("estimated_hours");
  const fields = workOrderFieldsProblem({ title, estimated_hours });
  if (fields) return bad(fields.field);
  if (!optionalId(sub_type_id)) return bad("sub_type_id");
  if (!optionalId(default_crew_id)) return bad("default_crew_id");
  if (mode !== "fixed" && mode !== "floating") return bad("mode");
  const time = readTime(raw, today);
  if ("error" in time) return time;
  const meter = readMeter(raw);
  if ("error" in meter) return meter;
  if (time.interval_days === null && meter.meter_id === null)
    return problem("trigger", "none");
  if (!isUrgency(urgency)) return bad("urgency");
  if (tolerance_share !== null && !share(tolerance_share))
    return bad("tolerance_share");
  return {
    asset_id: asset_id.toLowerCase(),
    title: title.trim(),
    sub_type_id,
    mode,
    ...time,
    ...meter,
    estimated_hours,
    default_crew_id,
    urgency,
    tolerance_share,
  };
}

export function parsePmSkip(raw: unknown): PmSkip | null {
  if (
    !object(raw) ||
    raw.kind !== "skip" ||
    !positiveInt(raw.cycle_index) ||
    typeof raw.reason !== "string" ||
    moveReasonProblem(raw.reason) ||
    (raw.because !== undefined && raw.because !== "asset_not_in_service")
  )
    return null;
  return {
    kind: "skip",
    cycle_index: raw.cycle_index,
    reason: raw.reason.trim(),
    ...(raw.because && { because: raw.because }),
  };
}

const PM_SELECT = `SELECT p.*, p.start_on::text, p.next_due_on::text,
    p.estimated_hours::float8, coalesce(p.location_id, a.location_id) AS location_id,
    a.state AS asset_state, r.assets,
    a.name AS asset_name, a.code AS asset_code, s.time_zone, s.pm_tolerance_share
  FROM pm p
  LEFT JOIN asset a ON a.id=p.asset_id AND a.site_id=p.site_id AND a.deleted_at IS NULL
  LEFT JOIN LATERAL (
    SELECT jsonb_object_agg(x.id, x.state) AS assets
    FROM asset x WHERE p.kind = 'route' AND x.site_id = p.site_id AND x.deleted_at IS NULL
      AND x.id IN (SELECT (c ->> 'asset_id')::uuid FROM jsonb_array_elements(p.checkpoints) c
        UNION SELECT k::uuid FROM jsonb_object_keys(coalesce(p.schedule -> 'assets', '{}')) k)
  ) r ON true
  JOIN site s ON s.id=p.site_id AND s.deleted_at IS NULL
    AND (p.kind = 'route' OR a.id IS NOT NULL)`;

async function readablePmSite(db: Db, person: string, site: string) {
  const visible = await db.query(
    `SELECT 1 FROM site s WHERE s.id=$2 AND ${siteVisibleTo("$1")}`,
    [person, site],
  );
  if (!visible.rowCount) return null;
  const held = await rolesAt(db, person, site);
  return mayDo(held, "readSiteRecords") ? held : null;
}

async function readPm(db: Db, site: string, id: string, lock = false) {
  if (lock) {
    await db.query(
      "SELECT 1 FROM pm WHERE site_id=$1 AND id=$2 FOR NO KEY UPDATE",
      [site, id],
    );
    await db.query(
      `SELECT 1 FROM asset WHERE id IN (
         SELECT p.asset_id FROM pm p WHERE p.id=$1
         UNION SELECT (c ->> 'asset_id')::uuid FROM pm p, jsonb_array_elements(p.checkpoints) c
           WHERE p.id=$1
         UNION SELECT k::uuid FROM pm p,
           jsonb_object_keys(coalesce(p.schedule -> 'assets', '{}')) k WHERE p.id=$1)
       ORDER BY id FOR SHARE`,
      [id],
    );
  }
  const result = await db.query<PmRow>(
    `${PM_SELECT} WHERE p.site_id=$1 AND p.id=$2 AND p.deleted_at IS NULL`,
    [site, id],
  );
  return result.rows[0] ?? null;
}

/** The asset, or the route's assets in walking order. */
function stopIds(pm: PmRow): string[] {
  return pm.kind === "route"
    ? pm.checkpoints.map((stop) => stop.asset_id)
    : [pm.asset_id ?? ""];
}

/** The asset's state, or the engine's one state for a route's assets. */
function assetStateOf(pm: PmRow): PmAssetState {
  return pm.kind === "route"
    ? pmAssetsState(Object.values(pm.assets ?? {}))
    : (pm.asset_state ?? "retired");
}

/** Its asset, or every asset on the route, is Retired: the engine's word once the schedule has started. */
function pmEnded(pm: PmRow): boolean {
  if (pm.schedule && (pm.kind === "route" || pm.schedule.ended))
    return pm.schedule.ended;
  return assetStateOf(pm) === "retired";
}

/** Each asset's state now, as the engine takes it. */
function assetsNow(
  pm: PmRow,
  ids: readonly string[],
  schedule?: PmState | null,
): Record<string, PmAssetState> {
  if (pm.kind === "asset") return { [pm.asset_id ?? ""]: assetStateOf(pm) };
  return pmAssetsNow(ids, pm.assets ?? {}, schedule?.assets);
}

function effectiveShare(pm: PmRow) {
  return pm.tolerance_share ?? pm.pm_tolerance_share;
}

function planFor(
  pm: PmRow,
  start = pm.start_on === null ? null : pmDay(pm.start_on),
  startReading = pm.start_reading,
): PmPlan {
  const share = effectiveShare(pm);
  return {
    kind: pm.kind,
    asset_ids: stopIds(pm),
    mode: pm.mode,
    meter:
      pm.meter_id !== null &&
      pm.meter_interval !== null &&
      startReading !== null
        ? {
            interval: pm.meter_interval,
            lead_share: pm.meter_lead_percent / 100,
            start_reading: startReading,
            tolerance_share: share,
          }
        : null,
    time:
      pm.interval_days !== null && pm.lead_days !== null && start !== null
        ? {
            start_day: start,
            interval_days: pm.interval_days,
            lead_days: pm.lead_days,
            tolerance_share: share,
          }
        : null,
  };
}

function chain(first: PmStep, then: (state: PmState) => PmStep): PmStep {
  const second = then(first.state);
  return {
    state: second.state,
    records: [...first.records, ...second.records],
    effects: [...first.effects, ...second.effects],
  };
}

function followedBy(step: PmStep, event: PmEvent): PmStep {
  return chain(step, (state) => stepPm(state, event));
}

function followedByAll(state: PmState, events: readonly PmEvent[]): PmStep {
  return events.reduce<PmStep>(followedBy, { state, records: [], effects: [] });
}

function startFacts(pm: PmRow, day: number, reading: number | null) {
  return {
    day,
    reading,
    assets: assetsNow(pm, stopIds(pm), pm.schedule),
    switched_off_reason: pm.switched_off_reason,
  };
}

/** A route edited while its work order was open takes its new stops once that order has ended. */
function restopped(pm: PmRow, step: PmStep, day: number): PmStep {
  const ids = stopIds(pm);
  if (
    pm.kind !== "route" ||
    step.state.ended ||
    ids.join() === step.state.plan.asset_ids.join()
  )
    return step;
  return followedBy(step, {
    type: "route_assets",
    day: Math.max(day, step.state.day),
    asset_ids: ids,
    assets: assetsNow(pm, ids, step.state),
  });
}

function activeCycle(state: PmState) {
  return state.open?.cycle ?? state.cycle;
}

function nextDue(state: PmState) {
  return pmNextDue(state).time?.due ?? null;
}

function dateOf(day: number | null) {
  return day === null ? null : pmIsoDay(day);
}

const sorted = (_key: string, value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)),
      )
    : value;

const sameSchedule = (a: PmState, b: PmState) =>
  JSON.stringify(a, sorted) === JSON.stringify(b, sorted);

function view(pm: PmRow, today: number, meter: PmMeterInfo | null = null) {
  const {
    schedule,
    time_zone: _,
    next_check_on: __,
    assets: ___,
    meter_adjustment: ____,
    last_completed_at: _____,
    kind,
    checkpoints,
    pm_tolerance_share,
    ...row
  } = pm;
  const asset_state = assetStateOf(pm);
  const shown = pmShownState(pm.switched_off, asset_state, pmEnded(pm));
  return {
    ...row,
    asset_state,
    ...(kind === "route" && { kind, checkpoints }),
    effective_tolerance_share: pm.tolerance_share ?? pm_tolerance_share,
    state: shown,
    group_key: row.next_due_on
      ? pmGroupKey(pm.asset_id ?? pm.location_id, row.next_due_on)
      : null,
    open_due_on: schedule?.open ? dateOf(schedule.open.due_day) : null,
    open_asset_paused: schedule?.open?.asset_paused ?? false,
    last_completed_on: dateOf(schedule?.last_completed_day ?? null),
    needs_attention: schedule ? pmNeedsAttention(schedule, today) : false,
    ...(pm.meter_id !== null && {
      open_due_reading: schedule?.open?.due_reading ?? null,
      meter,
    }),
    triggers: schedule ? pmTriggers(schedule, meter, today) : null,
    opens_at: schedule ? pmOpensAt(schedule, shown) : null,
  };
}

// i18n-ignore: SQL row locks
async function meterRow(db: Db, site: string, id: string, lock = "") {
  const { rows } = await db.query<Meter>(
    `SELECT id,site_id,asset_id,name,unit,kind,flag_multiple,created_at FROM meter
      WHERE site_id=$1 AND id=$2 AND deleted_at IS NULL ${lock && `FOR ${lock}`}`,
    [site, id],
  );
  return rows[0] ?? null;
}

async function meterFacts(db: Db, meter: Meter, at: Date) {
  const h = await readMeterHistory(db, meter, at);
  const last = h.last_confirmed;
  const info: PmMeterInfo = {
    id: meter.id,
    name: meter.name,
    unit: meter.unit,
    kind: meter.kind,
    last_confirmed: last
      ? { value: last.value, at: new Date(last.at).toISOString() }
      : null,
    average_per_day: h.average_per_day,
    no_forecast: pmNoForecast({
      has_readings: h.readings.length > 0,
      last_confirmed: last,
      no_forecast: h.no_forecast,
    }),
    readings_to_check: h.readings.filter((r) => r.status === "flagged").length,
  };
  const history: PmMeterHistory = {
    confirmed: h.confirmed,
    rollover_adjustment: h.rollover_adjustment,
  };
  return { info, history, last: last?.value ?? null };
}

// A cycle's readings keep the unit of the meter its PM version used, also after
// the PM moves to another meter.
const OUTCOME_SELECT = `SELECT o.id, o.cycle_index, o.due_on::text, o.ended_on::text,
    o.outcome, o.reason, o.switched_off_by, o.switched_off_by_name,
    o.switched_off_at, o.work_order_id, w.code AS work_order_code,
    o.due_reading, o.ended_reading, o.governing, o.time_share, o.meter_share,
    o.time_interval_days, o.meter_interval,
    (SELECT m.unit FROM meter m WHERE m.id=(
      SELECT (v.snapshot->>'meter_id')::uuid FROM pm_version v
        WHERE v.pm_id=o.pm_id AND (v.id=w.pm_version_id
          OR (w.id IS NULL AND v.created_at<=o.created_at))
        ORDER BY v.number DESC LIMIT 1)) AS meter_unit
  FROM pm_cycle_outcome o LEFT JOIN work_order w ON w.id=o.work_order_id`;

const OUTCOME_METER = [
  "due_reading",
  "ended_reading",
  "governing",
  "time_share",
  "meter_share",
  "time_interval_days",
  "meter_interval",
  "meter_unit",
] as const;

function outcomeOf(row: Outcome & Record<string, unknown>): Outcome {
  if (row.governing !== null) return row;
  const plain: Record<string, unknown> = { ...row };
  for (const key of OUTCOME_METER) delete plain[key];
  return plain as unknown as Outcome;
}

async function history(db: Db, pmId: string) {
  const result = await db.query<Outcome & Record<string, unknown>>(
    `${OUTCOME_SELECT} WHERE o.pm_id=$1 ORDER BY o.cycle_index DESC`,
    [pmId],
  );
  const outcomes = result.rows.map(outcomeOf);
  const newest = outcomes[0];
  if (newest?.work_order_id)
    newest.failed_steps = await failedSteps(db, newest.work_order_id);
  return outcomes;
}

/** Steps whose counted result, the first to reach Hum, is a Fail. */
async function failedSteps(db: Db, workOrder: string) {
  const { rows } = await db.query<{ failed: number }>(
    `SELECT count(*)::int AS failed FROM checklist_step s
      WHERE s.work_order_id=$1 AND s.deleted_at IS NULL AND s.kind='pass_fail'
        AND (SELECT r.outcome FROM checklist_result r
          WHERE r.step_id=s.id ORDER BY r.sync_seq LIMIT 1)='fail'`,
    [workOrder],
  );
  return rows[0]?.failed ?? 0;
}

async function lockOpenOrder(db: PoolClient, site: string, pmId: string) {
  const result = await db.query<CurrentOrder & { pm_version: number }>(
    `SELECT id, status, pm_cycle_index, pm_version FROM work_order
      WHERE site_id=$1 AND pm_id=$2 AND ${OPEN_ORDER} FOR NO KEY UPDATE`,
    [site, pmId],
  );
  return result.rows[0] ?? null;
}

async function latestVersion(db: Db, pmId: string) {
  const result = await db.query<PmVersion & { snapshot: PmSnapshot }>(
    `SELECT id, number, created_at, created_by, created_by_name, snapshot
      FROM pm_version WHERE pm_id=$1 ORDER BY number DESC LIMIT 1`,
    [pmId],
  );
  const latest = result.rows[0];
  if (!latest) throw new Error("pm_version_missing");
  return latest;
}

type OnMeter = Pick<PmRow, "site_id" | "meter_id">;

async function meterFactsOf(db: Db, pm: OnMeter, now: Date) {
  if (pm.meter_id === null) return null;
  const meter = await meterRow(db, pm.site_id, pm.meter_id);
  return meter ? meterFacts(db, meter, now) : null;
}

export async function meterInfoOf(db: Db, pm: OnMeter, now: Date) {
  return (await meterFactsOf(db, pm, now))?.info ?? null;
}

type AuditedPm = PmMeterSide & {
  next_due_reading: number | null;
  sync_txid: string;
  sync_seq: number;
};

/**
 * The note for the latest meter change of the PM, read back from its audit
 * entry and the meter decision or late reading in the same transaction.
 * Null when a cycle opened or ended since, or the change was a void.
 */
// i18n-ignore: SQL
async function meterNote(db: Db, pm: PmRow): Promise<PmMeterNote | null> {
  if (pm.meter_id === null) return null;
  const entry = await db.query<{
    before_value: AuditedPm;
    after_value: AuditedPm;
    created_at: Date;
  }>(
    `SELECT before_value, after_value, created_at FROM audit_entry
      WHERE table_name='pm' AND record_id=$1 AND action='update'
        AND (before_value -> 'meter_adjustment' IS DISTINCT FROM after_value -> 'meter_adjustment'
          OR before_value #> '{schedule,open}' IS DISTINCT FROM after_value #> '{schedule,open}'
          OR before_value #> '{schedule,last_completed_reading}'
             IS DISTINCT FROM after_value #> '{schedule,last_completed_reading}')
      ORDER BY id DESC LIMIT 1`,
    [pm.id],
  );
  const found = entry.rows[0];
  if (!found) return null;
  const after = found.after_value;
  const change = pmMeterChange(found.before_value, after);
  if (!change) return null;
  const decided = await db.query<{
    kind: string;
    effective_at: Date;
    new_start: number | null;
    created_at: Date;
  }>(
    `SELECT kind, effective_at, new_start, created_at FROM meter_decision
      WHERE site_id=$1 AND meter_id=$2 AND sync_txid=$3::xid8
        AND hum_sync_era(sync_seq)=hum_sync_era($4)
      ORDER BY kind IN ('rollover','replacement') DESC, sync_seq DESC LIMIT 1`,
    [pm.site_id, pm.meter_id, after.sync_txid, after.sync_seq],
  );
  const decision = decided.rows[0];
  if (change.kind === "meter_reset") {
    const reset = decision?.kind;
    const due = after.schedule?.open?.due_reading ?? after.next_due_reading;
    if (
      (reset !== "rollover" && reset !== "replacement") ||
      due === null ||
      decision?.new_start == null
    )
      return null;
    return {
      kind: "meter_reset",
      reset,
      on: decision.effective_at.toISOString(),
      due_reading: due,
      use_left: due - decision.new_start,
    };
  }
  if (decision?.kind === "void") return null;
  let confirmed = decision?.created_at;
  if (!confirmed) {
    const late = await db.query<{ created_at: Date }>(
      `SELECT created_at FROM meter_reading
        WHERE site_id=$1 AND meter_id=$2 AND sync_txid=$3::xid8
          AND hum_sync_era(sync_seq)=hum_sync_era($4)
        ORDER BY sync_seq DESC LIMIT 1`,
      [pm.site_id, pm.meter_id, after.sync_txid, after.sync_seq],
    );
    confirmed = late.rows[0]?.created_at ?? found.created_at;
  }
  if (change.kind === "due_point_updated") {
    const order = await db.query<{ id: string; code: string }>(
      `SELECT id, code FROM work_order
        WHERE pm_id=$1 AND pm_cycle_index=$2 AND deleted_at IS NULL`,
      [pm.id, change.cycle],
    );
    const work = order.rows[0];
    return work
      ? {
          kind: "due_point_updated",
          work_order: work,
          from: change.from,
          to: change.to,
          confirmed_at: confirmed.toISOString(),
        }
      : null;
  }
  const done = await db.query<{ id: string; code: string; outcome: string }>(
    `SELECT w.id, w.code, o.outcome FROM pm_cycle_outcome o
      JOIN work_order w ON w.id=o.work_order_id
      WHERE o.pm_id=$1 AND ($2::int IS NULL OR o.cycle_index=$2)
        AND o.outcome IN ('early','on_time','late')
      ORDER BY o.cycle_index DESC LIMIT 1`,
    [pm.id, after.schedule?.completed?.cycle ?? null],
  );
  return {
    kind: "start_corrected",
    work_order: done.rows[0] ?? null,
    reading: change.reading,
    confirmed_at: confirmed.toISOString(),
    next_due_reading: after.next_due_reading,
  };
}

interface OpenOrderRow {
  id: string;
  pm_id: string;
  code: string;
  status: WorkOrderStatus;
  pm_cycle_index: number;
  pm_due_on: string | null;
  pm_due_reading: number | null;
}

async function openOrdersOf(db: Db, site: string, pms: string[]) {
  const { rows } = await db.query<OpenOrderRow>(
    `SELECT id, pm_id, code, status, pm_cycle_index, pm_due_on::text, pm_due_reading
      FROM work_order WHERE site_id=$1 AND pm_id = ANY($2::uuid[]) AND ${OPEN_ORDER}`,
    [site, pms],
  );
  return new Map(rows.map(({ pm_id, ...order }) => [pm_id, order]));
}

async function detail(db: Db, pm: PmRow, now: Date) {
  const [outcomes, work, latest, aiDrafted, linked, facts, note] =
    await Promise.all([
      history(db, pm.id),
      db.query<{
        id: string;
        code: string;
        status: WorkOrderStatus;
        pm_cycle_index: number;
        pm_due_on: string | null;
        pm_due_reading: number | null;
        pm_version: number;
        pm_tolerance_days: number | null;
        pm_tolerance_reading: number | null;
        started: boolean;
      }>(
        `SELECT id, code, status, pm_cycle_index, pm_due_on::text, pm_due_reading,
        pm_version, pm_tolerance_days, pm_tolerance_reading,
        hum_work_order_started(id) AS started
        FROM work_order WHERE pm_id=$1 AND ${OPEN_ORDER}`,
        [pm.id],
      ),
      latestVersion(db, pm.id),
      aiMarksOf(db, pm),
      linkedProcedures(db, pm.id),
      meterFactsOf(db, pm, now),
      meterNote(db, pm),
    ]);
  const found = work.rows[0];
  const { snapshot, ...version } = latest;
  const today = localDay(now, pm);
  const route =
    pm.kind === "route" ? await routeView(db, pm, found?.id ?? null) : null;
  let open: Record<string, unknown> | null = null;
  if (found) {
    const { pm_due_reading, pm_tolerance_reading, ...dated } = found;
    // Settled first, as Complete does: a PM moved to another meter counts
    // that meter's reading, on the plan the order was raised under.
    const settled =
      pm.schedule && settleWith(pm, pm.schedule, facts, today).step.state;
    const window_days = found.pm_tolerance_days;
    open = {
      ...dated,
      late:
        settled?.open?.cycle === found.pm_cycle_index &&
        pmOpenCycle(settled, {
          day: today,
          ...(window_days !== null && { window_days }),
        }) !== null,
      group_key: found.pm_due_on
        ? pmGroupKey(pm.asset_id ?? pm.location_id, found.pm_due_on)
        : null,
      ...(pm_due_reading !== null && { pm_due_reading, pm_tolerance_reading }),
    };
  }
  return {
    install_id: (await db.query<{ id: string }>("SELECT id FROM sync_epoch"))
      .rows[0]?.id,
    pm: view(pm, today, facts?.info ?? null),
    version,
    instructions: snapshot.instructions,
    linked_procedures: linked,
    ai_drafted: aiDrafted,
    outcomes: route?.outcomes ?? outcomes,
    open_work_order: open && {
      ...open,
      asset_paused: pm.schedule?.open?.asset_paused ?? false,
      ...route?.open,
    },
    ...(route && { location: route.location, stops: route.stops }),
    ...(pm.meter_id !== null && { meter_note: note }),
  };
}

async function nextStepPosition(tx: ActorTx, orderId: string) {
  const result = await tx.client.query<{ next: number }>(
    "SELECT coalesce(max(position), 0) + 1 AS next FROM checklist_step WHERE work_order_id=$1",
    [orderId],
  );
  return result.rows[0]?.next ?? 1;
}

async function copySteps(
  tx: ActorTx,
  site: string,
  orderId: string,
  version: { id: string; snapshot: PmSnapshot },
) {
  let position = await nextStepPosition(tx, orderId);
  for (const step of version.snapshot.checklist)
    await createRecord(tx, "checklist_step", {
      site_id: site,
      work_order_id: orderId,
      position: position++,
      from_pm_version_id: version.id,
      ...step,
    });
}

/** The work order's own copy of a PM instruction's version, issued as it is made. */
async function copyVersion(
  tx: ActorTx,
  scope: { organisation_id: string; site_id: string },
  documentId: string,
  sourceVersionId: string,
) {
  const made = await createRecord(tx, "document_version", {
    id: randomUUID(),
    organisation_id: scope.organisation_id,
    site_id: scope.site_id,
    document_id: documentId,
    copied_from_id: sourceVersionId,
  });
  return made.id;
}

async function copyInstruction(
  tx: ActorTx,
  scope: { organisation_id: string; site_id: string },
  orderId: string,
  instruction: CarriedInstruction,
) {
  const document = await createRecord(tx, "document", {
    id: randomUUID(),
    organisation_id: scope.organisation_id,
    site_id: scope.site_id,
    work_order_id: orderId,
    kind: "instruction",
    safety: instruction.safety,
    title: instruction.title,
  });
  await copyVersion(tx, scope, document.id, instruction.version_id);
}

async function organisationOf(tx: ActorTx, site: string) {
  const result = await tx.client.query<{ organisation_id: string }>(
    "SELECT organisation_id FROM site WHERE id=$1",
    [site],
  );
  const organisation = result.rows[0]?.organisation_id;
  if (!organisation) throw new Error("site_missing");
  return { organisation_id: organisation, site_id: site };
}

/** A new work order takes the PM version's checklist and instructions. */
async function copyCarried(
  tx: ActorTx,
  site: string,
  orderId: string,
  version: { id: string; snapshot: PmSnapshot },
) {
  await copySteps(tx, site, orderId, version);
  const scope = await organisationOf(tx, site);
  for (const instruction of version.snapshot.instructions)
    await copyInstruction(tx, scope, orderId, instruction);
}

/**
 * Moves the open work order's copies of PM instructions to the version's:
 * a changed source gets a new issued copy, a source the PM dropped is
 * archived, a new one is copied. Instructions added on the work order stay.
 */
async function reconcileInstructions(
  tx: ActorTx,
  site: string,
  orderId: string,
  instructions: CarriedInstruction[],
) {
  const scope = await organisationOf(tx, site);
  const copies = await tx.client.query<{
    id: string;
    title: string;
    source_document_id: string;
    source_version_id: string;
  }>(
    `SELECT d.id, d.title, src.document_id AS source_document_id,
        src.id AS source_version_id
      FROM document d
      JOIN document_version issued ON issued.id = d.issued_version_id
      JOIN document_version src ON src.id = issued.copied_from_id
      WHERE d.work_order_id=$1 AND d.kind='instruction'
        AND d.deleted_at IS NULL AND d.archived_at IS NULL
      FOR NO KEY UPDATE OF d`,
    [orderId],
  );
  const bySource = new Map(
    copies.rows.map((copy) => [copy.source_document_id, copy]),
  );
  for (const instruction of instructions) {
    const copy = bySource.get(instruction.document_id);
    bySource.delete(instruction.document_id);
    if (!copy) {
      await copyInstruction(tx, scope, orderId, instruction);
      continue;
    }
    const changes: Record<string, unknown> = {};
    if (copy.source_version_id !== instruction.version_id)
      changes.issued_version_id = await copyVersion(
        tx,
        scope,
        copy.id,
        instruction.version_id,
      );
    if (copy.title !== instruction.title) changes.title = instruction.title;
    if (Object.keys(changes).length > 0)
      await updateRecord(tx, "document", copy.id, changes);
  }
  for (const dropped of bySource.values())
    await updateRecord(tx, "document", dropped.id, {
      archived_at: new Date().toISOString(),
    });
}

const SYSTEM_CONTEXT = [SYSTEM_PM, "", "", "hum"] as const;

function outcomeColumns(record: PmCycleRecord) {
  return {
    due_reading: record.due_reading,
    ended_reading: record.reading,
    governing: record.governing,
    time_share: record.time_share,
    meter_share: record.meter_share,
    time_interval_days: record.time_interval_days,
    meter_interval: record.meter_interval,
  };
}

// i18n-ignore: SQL row locks
async function openOrderOn(tx: ActorTx, pm: PmRow, cycle: number) {
  const result = await tx.client.query<{
    id: string;
    status: WorkOrderStatus;
    pm_due_reading: number | null;
  }>(
    `SELECT id, status, pm_due_reading FROM work_order
      WHERE site_id=$1 AND pm_id=$2 AND pm_cycle_index=$3 AND ${OPEN_ORDER}
      FOR NO KEY UPDATE`,
    [pm.site_id, pm.id, cycle],
  );
  return result.rows[0] ?? null;
}

/**
 * A late confirmation, rollover or replacement moves the open order's due
 * reading; Hum never cancels and recreates it. A cancellation the engine
 * asks for applies only to an order still open.
 */
async function applyOrderEffects(
  tx: ActorTx,
  pm: PmRow,
  effects: readonly PmEffect[],
) {
  const moves = new Map<number, number>();
  for (const effect of effects)
    if (
      effect.type === "update_work_order" &&
      effect.work_order.due_reading !== null
    )
      moves.set(effect.work_order.cycle, effect.work_order.due_reading);
  for (const [cycle, due] of moves) {
    const order = await openOrderOn(tx, pm, cycle);
    if (!order || order.pm_due_reading === null || order.pm_due_reading === due)
      continue;
    await asSystem(tx, "pm_due_move", SYSTEM_CONTEXT, async (system) => {
      await system.client.query(
        "SELECT set_config('hum.pm_due_move', $1, true)",
        [order.id],
      );
      await updateRecord(system, "work_order", order.id, {
        pm_due_reading: due,
      });
      await system.client.query(
        "SELECT set_config('hum.pm_due_move', '', true)",
      );
    });
  }
  for (const effect of effects) {
    if (effect.type !== "cancel_work_order") continue;
    const order = await openOrderOn(tx, pm, effect.cycle);
    if (order)
      await asSystem(tx, "pm_cancel", SYSTEM_CONTEXT, (system) =>
        cancelWorkOrder(
          system,
          pm.site_id,
          order.id,
          order.status,
          effect.reason ?? t("server.pm.paused"),
        ),
      );
  }
}

async function persist(
  tx: ActorTx,
  pm: PmRow,
  step: PmStep,
  order: CurrentOrder | null,
  columns: Record<string, unknown> = {},
) {
  const state = step.state;
  const metered = state.plan.meter !== null || pm.meter_id !== null;
  for (const record of step.records) {
    const row = await createRecord(tx, "pm_cycle_outcome", {
      site_id: pm.site_id,
      pm_id: pm.id,
      cycle_index: record.cycle,
      due_on: dateOf(record.due_day),
      ended_on: dateOf(record.day),
      work_order_id: order?.pm_cycle_index === record.cycle ? order.id : null,
      outcome: record.outcome,
      reason: record.reason,
      checkpoints: JSON.stringify(record.checkpoints),
      ...(metered && outcomeColumns(record)),
    });
    await emitEvent(tx, {
      kind: "pm_cycle_outcome_recorded",
      siteId: pm.site_id,
      recordId: pm.id,
      payload: { outcome: record.outcome, outcome_id: row.id },
      changed: [{ table: "pm_cycle_outcome", id: row.id }],
    });
  }
  for (const effect of step.effects) {
    const open = state.open;
    if (
      effect.type !== "create_work_order" ||
      !open ||
      effect.work_order.cycle !== open.cycle ||
      order?.pm_cycle_index === effect.work_order.cycle
    )
      continue;
    const { time, meter } = state.plan;
    const due = open.due_day;
    const dueReading = meter ? open.due_reading : null;
    if ((due === null || !time) && dueReading === null)
      throw new Error("pm_due_missing");
    if (time) time.tolerance_share = effectiveShare(pm);
    if (meter) meter.tolerance_share = effectiveShare(pm);
    const made = await asSystem(
      tx,
      "pm_order",
      SYSTEM_CONTEXT,
      async (system) => {
        const crew = await tx.client.query<{ id: string }>(
          `SELECT id FROM site_crew WHERE id=$1 AND site_id=$2 AND archived_at IS NULL
          AND deleted_at IS NULL FOR SHARE`,
          [pm.default_crew_id, pm.site_id],
        );
        const version = await latestVersion(tx.client, pm.id);
        const made = await insertWorkOrder(
          system,
          SYSTEM_PM,
          pm.site_id,
          {
            asset_id: pm.asset_id,
            location_id: pm.location_id,
            title: pm.title,
            work_type: "preventive",
            sub_type_id: pm.sub_type_id,
            description: null,
            estimated_hours: pm.estimated_hours,
            urgency: pm.urgency,
          },
          null,
          {
            pm_id: pm.id,
            pm_cycle_index: effect.work_order.cycle,
            pm_due_on: time && due !== null ? pmIsoDay(due) : null,
            pm_version: version.number,
            pm_version_id: version.id,
            pm_tolerance_days: time && due !== null ? pmTimeWindow(time) : null,
            ...(meter &&
              dueReading !== null && {
                pm_due_reading: dueReading,
                pm_tolerance_reading: pmMeterWindow(meter),
              }),
            planned_parts: JSON.stringify(version.snapshot.parts),
            crew_id: crew.rows[0]?.id ?? null,
          },
        );
        await copyCarried(system, pm.site_id, made.id, version);
        await reserveNewPmParts(
          system,
          pm.site_id,
          made.id,
          version.snapshot.parts,
        );
        if (pm.kind === "route")
          await createCheckpoints(system, pm.site_id, made.id, state, version);
        return made;
      },
    );
    // Outside asSystem, so an import raises none (rule 12).
    await emitEvent(tx, {
      kind: "pm_work_order_created",
      siteId: pm.site_id,
      recordId: made.id,
      payload: { pm_id: pm.id },
    });
  }
  if (
    pm.kind === "route" &&
    order &&
    state.open?.cycle === order.pm_cycle_index
  )
    await syncCheckpointStates(tx, order.id, state);
  await applyOrderEffects(tx, pm, step.effects);

  return updateRecord<RecordFields>(tx, "pm", pm.id, {
    schedule: JSON.stringify(state),
    next_due_on: dateOf(nextDue(state)),
    next_due_reading: pmNextDue(state).meter?.due ?? null,
    next_check_on: dateOf(pmNextCheck(state)),
    cycle_index: activeCycle(state),
    switched_off: state.switched_off,
    switched_off_reason: state.switched_off_reason,
    ...columns,
  });
}

/**
 * Why an imported PM may not be on: a safety procedure its import brought in
 * waits for approval, or is lost, archived or damaged, with no approved
 * replacement (Import rule 25). The database refuses the same (0215).
 */
async function procedureRefusal(db: Db, pmId: string): Promise<PmError | null> {
  const { rows } = await db.query<{ state: string }>(
    "SELECT state FROM hum_pm_import_procedures($1) WHERE state <> 'approved'",
    [pmId],
  );
  if (rows.length === 0) return null;
  return {
    error: rows.some(({ state }) => state === "missing")
      ? "pm_procedures_missing"
      : "pm_procedures_unapproved",
  };
}

/**
 * Locks a PM before a step that can make its next work order. One that has
 * lost an imported safety procedure is switched off first, so the step makes
 * none.
 */
async function lockPm(tx: ActorTx, site: string, id: string) {
  const pm = await readPm(tx.client, site, id, true);
  const state = pm?.schedule;
  if (!pm || !state || state.switched_off || state.ended) return pm;
  if (!(await procedureRefusal(tx.client, pm.id))) return pm;
  await switchOffForProcedure(tx, pm, state, PROCEDURE_GONE);
  return readPm(tx.client, site, id);
}

/**
 * Locks an imported PM before a person approves a replacement of one of its
 * safety texts, and answers how to switch it off with that approval. Take it
 * before the document's own locks: a switch-on, a raise, the sweep, a reading
 * and a sync push all lock stock, open orders, meter, PM, then documents.
 */
export async function lockPmForReplacement(
  tx: ActorTx,
  site: string,
  id: string,
): Promise<() => Promise<void>> {
  await lockOrderAndMeter(tx, site, id);
  const pm = await readPm(tx.client, site, id, true);
  const state = pm?.schedule;
  return async () => {
    if (pm && state && !state.switched_off && !state.ended)
      await switchOffForProcedure(tx, pm, state, PROCEDURE_REPLACED);
  };
}

/**
 * Switches a locked PM off for its safety procedures, on the day and the
 * reading its schedule stands at. Its open order stays as issued, and the due
 * points that reading passed while it was on are overdue, as in any
 * switch-off (PM rule 5).
 */
async function switchOffForProcedure(
  tx: ActorTx,
  pm: PmRow,
  state: PmState,
  reason: string,
) {
  const { day, reading } = state;
  // With no order open there is none to record, and settling could make one.
  const settled =
    state.open && state.plan.meter && reading !== null
      ? stepPm(state, { type: "advance", day, reading })
      : { state, records: [], effects: [] };
  const off = stepPm(settled.state, {
    type: "switch_off",
    day,
    reason,
  });
  const step = {
    ...off,
    records: [...settled.records, ...off.records],
    effects: [...settled.effects, ...off.effects],
  };
  await asSystem(tx, "pm_procedures", SYSTEM_CONTEXT, (system) =>
    persist(system, pm, step, null),
  );
}

function localDay(now: Date, pm: PmRow) {
  return pmDay(siteToday(now, pm.time_zone));
}

/**
 * A sweep can already have recorded later fixed cycles before an offline
 * completion arrives. Preserve those facts and ask the engine to score the
 * original order at the device day. Advance the schedule from the day it
 * has already reached.
 */
function endCycle(
  pm: PmRow,
  state: PmState,
  event: Extract<PmEvent, { type: "complete" | "skip" }>,
  today: number,
  reading: number | null,
): PmStep {
  const at = Math.max(event.day, state.day);
  // The order keeps its due point and window; an edit made meanwhile applies
  // from the cycle's end, a route's new stops right after it (`restopped`).
  const plan = { ...planFor(pm), asset_ids: state.plan.asset_ids };
  const step = stepPm(state, {
    ...event,
    day: at,
    ...(!samePmTriggers(state.plan, plan) && {
      next: { plan, reading },
    }),
  });
  if (event.type === "complete" && event.day < at && state.open) {
    const scored = stepPm({ ...state, day: event.day }, event).records.find(
      (record) => record.cycle === state.open?.cycle,
    );
    if (scored)
      step.records = step.records.map((record) =>
        record.cycle === scored.cycle ? scored : record,
      );
  }
  return advancedTo(restopped(pm, step, at), today);
}

function advancedTo(step: PmStep, today: number): PmStep {
  return step.state.day >= today
    ? step
    : followedBy(step, { type: "advance", day: today });
}

export async function checkPmCompletion(tx: ActorTx, assetId: string) {
  const asset = await tx.client.query<{ state: PmAssetState }>(
    "SELECT state FROM asset WHERE id=$1 FOR SHARE",
    [assetId],
  );
  return asset.rows[0]?.state !== "retired";
}

/**
 * Locks the open PM work orders `where` names, in id order, then takes
 * `lock`, keeping the lock order work order, meter, PM. An order made
 * between the two is locked on a fresh try: the savepoint gives `lock`
 * back first.
 */
async function lockOrdersThen<T>(
  tx: ActorTx,
  site: string,
  where: string,
  values: unknown[],
  lock: () => Promise<T>,
): Promise<T> {
  await lockPartReservations(tx, site);
  const open = `SELECT id FROM work_order WHERE ${where} AND ${OPEN_ORDER}`;
  for (;;) {
    const orders = await tx.client.query<{ id: string }>(
      `${open} ORDER BY id FOR NO KEY UPDATE`,
      values,
    );
    const held = new Set(orders.rows.map((row) => row.id));
    await tx.client.query("SAVEPOINT pm_orders_then");
    const locked = await lock();
    const now = await tx.client.query<{ id: string }>(open, values);
    if (now.rows.every((row) => held.has(row.id))) {
      await tx.client.query("RELEASE SAVEPOINT pm_orders_then");
      return locked;
    }
    await tx.client.query("ROLLBACK TO SAVEPOINT pm_orders_then");
  }
}

const ON_METER =
  "site_id=$1 AND pm_id IN (SELECT id FROM pm WHERE site_id=$1 AND meter_id=$2)";

/**
 * Locks the open PM work orders on a meter. A reading, a meter decision or
 * a late reading's release calls it before it locks the meter.
 */
export async function lockPmOrdersOnMeter(
  tx: ActorTx,
  site: string,
  meterId: string,
) {
  await lockPartReservations(tx, site);
  await tx.client.query(
    `SELECT 1 FROM work_order WHERE ${ON_METER} AND ${OPEN_ORDER}
      ORDER BY id FOR NO KEY UPDATE`,
    [site, meterId],
  );
}

/** Takes the meter lock `lock` after the open PM orders on the meter. */
export function lockMeterForPms<T>(
  tx: ActorTx,
  site: string,
  meterId: string,
  lock: () => Promise<T>,
) {
  return lockOrdersThen(tx, site, ON_METER, [site, meterId], lock);
}

/** Share-locks the PM's meter, before the PM itself. */
async function lockMeterOfPm(tx: ActorTx, site: string, pmId: string) {
  const found = await tx.client.query<{ meter_id: string | null }>(
    "SELECT meter_id FROM pm WHERE site_id=$1 AND id=$2",
    [site, pmId],
  );
  const meterId = found.rows[0]?.meter_id;
  return meterId ? meterRow(tx.client, site, meterId, "SHARE") : null;
}

/** Locks a PM's open order, then share-locks its meter, before the PM. */
async function lockOrderAndMeter(tx: ActorTx, site: string, pmId: string) {
  const meter = await lockOrdersThen(
    tx,
    site,
    "site_id=$1 AND pm_id=$2",
    [site, pmId],
    () => lockMeterOfPm(tx, site, pmId),
  );
  return { order: await lockOpenOrder(tx.client, site, pmId), meter };
}

type MeterFacts = Awaited<ReturnType<typeof meterFacts>>;

async function factsOf(db: Db, pm: PmRow, meter: Meter | null, now: Date) {
  return meter && meter.id === pm.meter_id ? meterFacts(db, meter, now) : null;
}

/**
 * Brings a meter PM up to date with its meter before another step: due
 * points shifted by a rollover or replacement, a corrected completion
 * reading, the last confirmed reading and today (PM rule 10).
 */
function settleWith(
  pm: PmRow,
  state: PmState,
  facts: { history: PmMeterHistory } | null,
  day: number,
) {
  if (!facts || !state.plan.meter)
    return {
      step: { state, records: [], effects: [] } as PmStep,
      adjustment: pm.meter_adjustment,
    };
  const settled = settlePmMeter(state, {
    applied: pm.meter_adjustment,
    completed_at: pm.last_completed_at,
    day,
    history: facts.history,
  });
  return { step: settled as PmStep, adjustment: settled.adjustment };
}

/**
 * Brings a PM up to date with its meter, then takes `then`'s step on it. A
 * PM not started yet starts at the meter's last confirmed reading.
 */
function stepWithMeter(
  pm: PmRow,
  state: PmState | null,
  facts: MeterFacts | null,
  day: number,
  then?: (state: PmState) => PmStep,
) {
  const first = state
    ? settleWith(pm, state, facts, day)
    : {
        step: startPmSchedule(
          planFor(pm),
          startFacts(pm, day, facts?.last ?? null),
        ),
        adjustment: facts?.history.rollover_adjustment ?? pm.meter_adjustment,
      };
  return {
    step: then ? chain(first.step, then) : first.step,
    columns: pm.meter_id === null ? {} : { meter_adjustment: first.adjustment },
  };
}

/**
 * Settles every live PM on a meter after its confirmed history changed: a
 * reading recorded or released, a flagged one confirmed, a void, rollover
 * or replacement. The caller holds the meter lock taken through
 * `lockMeterForPms`. Each PM is locked in id order. Sent twice, the second
 * changes nothing.
 */
export async function settleMeterPms(
  tx: ActorTx,
  site: string,
  meterId: string,
  now: Date,
) {
  const meter = await meterRow(tx.client, site, meterId);
  if (!meter) return;
  const facts = await meterFacts(tx.client, meter, now);
  const pms = await tx.client.query<{ id: string }>(
    "SELECT id FROM pm WHERE site_id=$1 AND meter_id=$2 AND deleted_at IS NULL ORDER BY id",
    [site, meterId],
  );
  for (const { id } of pms.rows) {
    const pm = await lockPm(tx, site, id);
    const state = pm?.schedule;
    if (
      !pm ||
      !state ||
      state.ended ||
      !state.plan.meter ||
      pm.asset_state === "retired"
    )
      continue;
    const { step, adjustment } = settleWith(
      pm,
      state,
      facts,
      localDay(now, pm),
    );
    if (
      step.records.length === 0 &&
      step.effects.length === 0 &&
      adjustment === pm.meter_adjustment &&
      sameSchedule(step.state, state)
    )
      continue;
    const order = state.open
      ? await openOrderOn(tx, pm, state.open.cycle)
      : null;
    await asSystem(tx, "pm_settle", SYSTEM_CONTEXT, (system) =>
      persist(
        system,
        pm,
        step,
        order && {
          id: order.id,
          status: order.status,
          pm_cycle_index: state.open?.cycle ?? 0,
        },
        { meter_adjustment: adjustment },
      ),
    );
  }
}

/**
 * Ends the cycle of a completed or, with a reason, cancelled PM order. A
 * Complete that ends no cycle (a reopened order, or one whose cycle is not
 * the PM's open one) still needs every stop decided (PM rule 1). The
 * work-order authority has already locked and moved the order.
 */
export async function endPmWorkOrder(
  tx: ActorTx,
  site: string,
  pmId: string,
  order: CurrentOrder & {
    pm_tolerance_days: number | null;
    pm_cycle_ended: boolean;
  },
  reason: string | null,
  madeAt: Date | null,
  now: Date,
) {
  const noCycle = async () => {
    if (reason === null)
      pmDecidedStops(
        await checkpointsOf(tx.client, order.id),
        await routeDecisions(tx.client, order.id),
      );
  };
  if (order.pm_cycle_ended) return noCycle();
  const meter = await lockMeterOfPm(tx, site, pmId);
  const pm = await lockPm(tx, site, pmId);
  const state = pm?.schedule;
  if (!pm || !state?.open || state.open.cycle !== order.pm_cycle_index)
    return noCycle();
  const today = localDay(now, pm);
  const day = Math.max(
    state.open.created_day,
    Math.min(today, madeAt ? localDay(madeAt, pm) : today),
  );
  const decisions =
    pm.kind === "route" && reason === null
      ? {
          checkpoints: await routeDecisions(tx.client, order.id, (at) =>
            localDay(at, pm),
          ),
        }
      : {};
  const facts = await factsOf(tx.client, pm, meter, now);
  // A late offline completion counts the reading in force at device time.
  const at = madeAt && +madeAt < +now ? madeAt : now;
  const reading = facts ? pmReadingAt(facts.history, at) : null;
  const event =
    reason === null
      ? {
          type: "complete" as const,
          day,
          ...decisions,
          ...(reading !== null && state.plan.meter && { reading }),
          ...(order.pm_tolerance_days !== null && {
            window_days: order.pm_tolerance_days,
          }),
        }
      : { type: "skip" as const, day, reason };
  const settled = settleWith(pm, state, facts, day);
  const ended = chain(settled.step, (current) =>
    endCycle(pm, current, event, today, reading),
  );
  // A late offline completion ends the cycle at an earlier reading, so a lead
  // point the meter has passed since opens the next order now.
  const step = chain(
    ended,
    (current) =>
      settleWith(
        {
          ...pm,
          meter_adjustment: settled.adjustment,
          ...(reason === null && { last_completed_at: at }),
        },
        current,
        facts,
        today,
      ).step,
  );
  await persist(tx, pm, step, order, {
    ...(pm.meter_id !== null && { meter_adjustment: settled.adjustment }),
    ...(reason === null && { last_completed_at: at.toISOString() }),
  });
}

/**
 * Locks the assets' open PM orders, their PMs' meters, then the PMs: the
 * order every PM step keeps.
 */
// i18n-ignore: SQL row locks
export async function lockPmsBeforeAssets(
  tx: ActorTx,
  site: string,
  assetIds: string[],
) {
  await lockOrdersThen(
    tx,
    site,
    `site_id=$1 AND pm_id IS NOT NULL AND (asset_id = ANY($2::uuid[])
      OR EXISTS (SELECT 1 FROM pm p WHERE p.id = work_order.pm_id AND ${routeHolds("p", "$2")}))`,
    [site, assetIds],
    () =>
      tx.client.query(
        `SELECT 1 FROM meter WHERE site_id=$1 AND deleted_at IS NULL AND id IN (
          SELECT meter_id FROM pm WHERE site_id=$1 AND asset_id = ANY($2::uuid[])
            AND deleted_at IS NULL) ORDER BY id FOR SHARE`,
        [site, assetIds],
      ),
  );
  await tx.client.query(
    `SELECT 1 FROM pm p WHERE site_id=$1 AND deleted_at IS NULL
      AND (asset_id = ANY($2::uuid[]) OR ${routeHolds("p", "$2")})
      ORDER BY id FOR NO KEY UPDATE`,
    [site, assetIds],
  );
}

/** The engine's events for assets that changed state, each once. */
function assetEvents(
  pm: PmRow,
  state: PmState,
  assetIds: readonly string[],
  day: number,
): PmEvent[] {
  if (pm.kind === "asset")
    return [
      {
        type: "asset_state",
        day,
        asset_id: pm.asset_id ?? "",
        state: assetStateOf(pm),
      },
    ];
  const now = assetsNow(pm, Object.keys(state.assets), state);
  const ids = stopIds(pm);
  const waiting = Object.values(assetsNow(pm, ids, state));
  const new_stops_waiting = pmAssetsState(waiting) !== "retired";
  return assetIds.flatMap((id): PmEvent[] => {
    const to = now[id];
    return to
      ? [
          {
            type: "asset_state",
            day,
            asset_id: id,
            state: to,
            new_stops_waiting,
          },
        ]
      : [];
  });
}

type PmCancel = Extract<
  PmStep["effects"][number],
  { type: "cancel_work_order" }
>;

function cancelOf(step: PmStep, order: CurrentOrder | null) {
  return step.effects.find(
    (effect): effect is PmCancel =>
      effect.type === "cancel_work_order" &&
      effect.cycle === order?.pm_cycle_index,
  );
}

/** Stores a step as Hum, which cancels the open order when the engine says so. */
async function persistSystem(
  tx: ActorTx,
  pm: PmRow,
  step: PmStep,
  order: CurrentOrder | null,
  cancel: PmCancel | undefined,
  columns: Record<string, unknown> = {},
) {
  await asSystem(tx, "pm_asset", [SYSTEM_PM, "", "", "hum"], async (system) => {
    const paused = cancel?.cause === "route_paused";
    if (order && cancel) {
      if (paused)
        await tx.client.query(
          "SELECT set_config('hum.pm_cancel', 'route_paused', true)",
        );
      await cancelWorkOrder(
        system,
        pm.site_id,
        order.id,
        order.status,
        paused ? ROUTE_PAUSED : ASSET_RETIRED,
      );
      if (paused)
        await tx.client.query("SELECT set_config('hum.pm_cancel', '', true)");
    }
    await persist(system, pm, step, order, columns);
  });
}

export async function applyAssetStateToPms(
  tx: ActorTx,
  site: string,
  assetIds: string[],
  madeAt: Date | null,
  now: Date,
) {
  const pms = await tx.client.query<{ id: string }>(
    `SELECT id FROM pm p WHERE site_id=$1 AND deleted_at IS NULL
      AND (asset_id = ANY($2::uuid[]) OR ${routeHolds("p", "$2")}) ORDER BY id`,
    [site, assetIds],
  );
  for (const { id } of pms.rows) {
    const { order, meter } = await lockOrderAndMeter(tx, site, id);
    const pm = await lockPm(tx, site, id);
    if (!pm || pm.schedule?.ended) continue;
    const state = pm.schedule;
    if (
      !state &&
      (!pm.switched_off_by_import ||
        !Object.values(assetsNow(pm, stopIds(pm))).includes("retired"))
    )
      continue;
    const today = localDay(now, pm);
    const facts = await factsOf(tx.client, pm, meter, now);
    if (!state) {
      const { step, columns } = stepWithMeter(pm, null, facts, today);
      await persistSystem(tx, pm, step, null, undefined, columns);
      continue;
    }
    const made = madeAt ? Math.min(today, localDay(madeAt, pm)) : today;
    const day = Math.max(state.day, made);
    const { step, columns } = stepWithMeter(
      pm,
      state,
      facts,
      day,
      (current) => {
        const at = Math.max(day, current.day);
        const changed = followedByAll(
          current,
          assetEvents(pm, current, assetIds, at),
        );
        return advancedTo(
          order && !cancelOf(changed, order)
            ? changed
            : restopped(pm, changed, at),
          today,
        );
      },
    );
    await persistSystem(tx, pm, step, order, cancelOf(step, order), columns);
  }
}

export async function applyPmSkip(
  tx: ActorTx,
  person: string,
  pmId: string,
  site: string,
  skip: PmSkip,
  madeAt: Date | null = null,
  now = Date.now,
): Promise<
  { row: Pick<RecordFields, "version" | "field_versions"> } | PmError
> {
  const held = await readablePmSite(tx.client, person, site);
  if (!held) return { error: "not_found" };
  if (!mayDo(held, "skipPmCycle")) return { error: "role_refused" };
  // Take a work-order lock first, in the same order as ordinary completion.
  const { order, meter } = await lockOrderAndMeter(tx, site, pmId);
  const pm = await lockPm(tx, site, pmId);
  if (!pm) return { error: "not_found" };
  if (pmEnded(pm)) return { error: "pm_asset_retired" };
  const state = pm.schedule;
  if (
    !state ||
    pm.switched_off ||
    activeCycle(state) !== skip.cycle_index ||
    (state.open?.cycle ?? null) !== (order?.pm_cycle_index ?? null)
  )
    return { error: "pm_cycle_changed" };

  const clock = new Date(now());
  const today = localDay(clock, pm);
  const facts = await factsOf(tx.client, pm, meter, clock);
  // An explicit skip for a paused asset uses the engine's paused verdict.
  const source = {
    ...state,
    assets: assetsNow(pm, Object.keys(state.assets), state),
  };
  const day = madeAt ? Math.min(today, localDay(madeAt, pm)) : today;
  const settled = settleWith(pm, source, facts, day);
  const current = settled.step.state;
  if (activeCycle(current) !== skip.cycle_index)
    return { error: "pm_cycle_changed" };
  const at = Math.max(current.day, day);
  const ended = chain(settled.step, (settledState) =>
    endCycle(
      pm,
      settledState,
      {
        type: "skip",
        day: at,
        reason: skip.reason,
        ...(skip.because && { because: skip.because }),
      },
      today,
      facts
        ? pmReadingAt(
            facts.history,
            madeAt && +madeAt < +clock ? madeAt : clock,
          )
        : null,
    ),
  );
  const step = chain(
    ended,
    (endedState) =>
      settleWith(
        { ...pm, meter_adjustment: settled.adjustment },
        endedState,
        facts,
        today,
      ).step,
  );
  if (
    !step.records.some(
      (record) =>
        record.cycle === skip.cycle_index &&
        (record.outcome === "skipped" || record.outcome === "paused"),
    )
  )
    return { error: "pm_cycle_changed" };
  await actAs(tx, held, "skipPmCycle", { siteId: site, madeAt });
  if (order)
    await cancelWorkOrder(tx, site, order.id, order.status, skip.reason);
  return {
    row: await persist(tx, pm, step, order, {
      ...(pm.meter_id !== null && { meter_adjustment: settled.adjustment }),
    }),
  };
}

/**
 * Whether the PM was already due on the day of the restore and not worked out
 * since. Its work order is made and tells nobody (#1487), unless the server
 * was off so long that the order belongs to a later day.
 */
function dueAtRestore(day: number, before: PmState, after: PmState): boolean {
  const check = pmNextCheck(before);
  return (
    check !== null &&
    check <= day &&
    before.day < day &&
    !(after.open && after.open.created_day > day)
  );
}

/** A scheduler tick, also run at startup. Each candidate is rechecked under its row lock. */
export async function runPmSweep(pool: Pool, now: Date): Promise<number> {
  const candidates = await pool.query<{
    id: string;
    site_id: string;
    meter_id: string | null;
  }>(
    `SELECT p.id, p.site_id, p.meter_id FROM pm p
      JOIN site s ON s.id=p.site_id AND s.deleted_at IS NULL
      LEFT JOIN asset a ON a.id=p.asset_id AND a.site_id=p.site_id AND a.deleted_at IS NULL
      WHERE p.deleted_at IS NULL AND (p.kind = 'route' OR a.state <> 'retired')
        AND (p.next_check_on <= ($1::timestamptz AT TIME ZONE s.time_zone)::date
          OR (p.schedule IS NULL AND p.switched_off AND NOT p.not_switched_on_yet))
      ORDER BY p.id`,
    [now],
  );
  const restored = await restoredFrom(pool);
  let processed = 0;
  for (const id of candidates.rows) {
    const changed = await withActor(pool, SYSTEM_PM, async (tx) => {
      const { meter } = await lockOrderAndMeter(tx, id.site_id, id.id);
      const pm = await lockPm(tx, id.site_id, id.id);
      if (!pm || pmEnded(pm) || pm.meter_id !== id.meter_id) return false;
      const day = localDay(now, pm);
      const state = pm.schedule;
      const check = state && pmNextCheck(state);
      if (state && (check === null || check > day || day <= state.day))
        return false;
      await tx.client.query("SELECT set_config('hum.source', 'hum', true)");
      const facts = await factsOf(tx.client, pm, meter, now);
      if (!state) {
        if (pm.switched_off_by_import)
          await setAuditContext(tx, { quiet: true });
        const { step, columns } = stepWithMeter(pm, null, facts, day);
        await persist(tx, pm, step, null, columns);
      } else {
        const schedule = { ...state };
        if (!schedule.open && (schedule.plan.time || schedule.plan.meter))
          schedule.plan = {
            ...planFor(
              pm,
              schedule.plan.time?.start_day ?? null,
              schedule.plan.meter?.start_reading ?? null,
            ),
            asset_ids: schedule.plan.asset_ids,
          };
        // New stops wait for an open order to end, so its completion takes them.
        const { step, columns } = stepWithMeter(
          pm,
          schedule,
          facts,
          day,
          (current) =>
            followedByAll(
              current,
              assetEvents(
                pm,
                current,
                Object.keys(current.assets),
                Math.max(day, current.day),
              ),
            ),
        );
        const order = schedule.open
          ? await lockOpenOrder(tx.client, pm.site_id, pm.id)
          : null;
        const cancel = cancelOf(step, order);
        const quiet =
          restored &&
          dueAtRestore(localDay(restored.at, pm), state, step.state);
        if (quiet) await setAuditContext(tx, { quiet: true });
        if (cancel) await persistSystem(tx, pm, step, order, cancel, columns);
        else await persist(tx, pm, step, order, columns);
        if (quiet) await openQuietStockAlerts(tx, pm.site_id, restored);
      }
      return true;
    });
    if (changed) processed += 1;
  }
  return processed;
}

/** Applying a route's version moves its open order onto the new stops. */
async function restopOpenOrder(
  tx: ActorTx,
  pm: PmRow,
  open: CurrentOrder,
  version: { id: string; snapshot: PmSnapshot },
) {
  const state = pm.schedule;
  if (!state) throw new Error("pm_schedule_missing");
  const ids = stopIds(pm);
  const step = followedBy(
    { state, records: [], effects: [] },
    {
      type: "route_assets",
      day: state.day,
      asset_ids: ids,
      assets: assetsNow(pm, ids, state),
    },
  );
  const cancel = cancelOf(step, open);
  if (cancel) return persistSystem(tx, pm, step, open, cancel);
  const old = await tx.client.query<{ id: string }>(
    `SELECT id FROM work_order_checkpoint WHERE work_order_id=$1
      AND deleted_at IS NULL ORDER BY position FOR NO KEY UPDATE`,
    [open.id],
  );
  for (const checkpoint of old.rows)
    await removeRecord(tx, "work_order_checkpoint", checkpoint.id);
  await createCheckpoints(tx, pm.site_id, open.id, step.state, version);
  await persist(tx, pm, step, open);
}

const SCHEDULE_REFUSALS: Partial<
  Record<PmScheduleErrorCode, PmError["error"]>
> = {
  pm_ended: "pm_asset_retired",
  already_switched_off: "pm_already_switched_off",
  not_switched_off: "pm_not_switched_off",
  work_order_open: "pm_work_order_open",
  pm_paused: "pm_paused",
  pm_switched_off: "pm_switched_off",
  not_overdue_for_completion: "pm_not_overdue_for_completion",
};

function scheduleRefusal(err: unknown): PmError {
  const error =
    err instanceof PmScheduleError ? SCHEDULE_REFUSALS[err.code] : undefined;
  if (!error) throw err;
  return { error };
}

export function createPmsService(pool: Pool, now = Date.now) {
  const today = (pm: PmRow) => localDay(new Date(now()), pm);
  const show = (db: Db, pm: PmRow) => detail(db, pm, new Date(now()));

  async function change(
    person: string,
    site: string,
    id: string,
    action: "buildPms" | "planWorkOrders",
    eventOn: (day: number) => PmEvent,
  ) {
    return withActor(pool, person, async (tx): Promise<object> => {
      const held = await readablePmSite(tx.client, person, site);
      if (!held) return { error: "not_found" };
      if (!mayDo(held, action)) return { error: "role_refused" };
      const { order, meter } = await lockOrderAndMeter(tx, site, id);
      const pm = await lockPm(tx, site, id);
      if (!pm) return { error: "not_found" };
      if (pmEnded(pm)) return { error: "pm_asset_retired" };
      const clock = new Date(now());
      const day = Math.max(localDay(clock, pm), pm.schedule?.day ?? 0);
      if (pm.switched_off && eventOn(day).type === "switch_on") {
        const refusal = await procedureRefusal(tx.client, pm.id);
        if (refusal) return refusal;
      }
      const first = pm.not_switched_on_yet && eventOn(day).type === "switch_on";
      const start = pm.start_on_chosen ? pm.start_on : pmIsoDay(day);
      const facts = await factsOf(tx.client, pm, meter, clock);
      let moved: ReturnType<typeof stepWithMeter>;
      try {
        moved = first
          ? stepWithMeter(
              { ...pm, start_on: start, switched_off_reason: null },
              null,
              facts,
              day,
            )
          : stepWithMeter(pm, pm.schedule, facts, day, (current) => {
              const event = eventOn(Math.max(day, current.day));
              const opened =
                event.type === "raise_now" && current.open !== null;
              return opened && !pm.schedule?.open
                ? { state: current, records: [], effects: [] }
                : stepPm(current, event);
            });
      } catch (err) {
        return scheduleRefusal(err);
      }
      await actAs(tx, held, action);
      await persist(tx, pm, moved.step, order, {
        ...moved.columns,
        ...(first && { start_on: start, start_on_chosen: true }),
      });
      return show(tx.client, (await readPm(tx.client, site, id)) ?? pm);
    });
  }

  return {
    async list(person: string, site: string) {
      if (!(await readablePmSite(pool, person, site)))
        return { error: "not_found" };
      const clock = new Date(now());
      const rows = await pool.query<PmRow>(
        `${PM_SELECT}
        WHERE p.site_id=$1 AND p.deleted_at IS NULL AND p.kind = 'asset'
        ORDER BY p.title,p.id`,
        [site],
      );
      const meters = new Map<string, PmMeterInfo | null>();
      for (const pm of rows.rows)
        if (pm.meter_id !== null && !meters.has(pm.meter_id))
          meters.set(pm.meter_id, await meterInfoOf(pool, pm, clock));
      const orders = await openOrdersOf(
        pool,
        site,
        rows.rows.map((pm) => pm.id),
      );
      const pms = await Promise.all(
        rows.rows.map(async (pm) => {
          const last = await pool.query<Outcome & Record<string, unknown>>(
            `${OUTCOME_SELECT} WHERE o.pm_id=$1 ORDER BY o.cycle_index DESC LIMIT 1`,
            [pm.id],
          );
          const meter =
            pm.meter_id === null ? null : (meters.get(pm.meter_id) ?? null);
          const row = last.rows[0];
          return {
            ...view(pm, today(pm), meter),
            open_work_order: orders.get(pm.id) ?? null,
            last_outcome: row ? outcomeOf(row) : null,
          };
        }),
      );
      const live = (pm: (typeof pms)[number]) =>
        pm.state !== "ended" && pm.state !== "switched_off";
      pms.sort((a, b) =>
        pmDueOrder(pmSortable(a, live(a)), pmSortable(b, live(b))),
      );
      return { pms };
    },

    async detail(person: string, site: string, id: string) {
      if (!(await readablePmSite(pool, person, site)))
        return { error: "not_found" };
      const pm = await readPm(pool, site, id);
      return pm ? show(pool, pm) : { error: "not_found" };
    },

    /** `within` makes a new PM inside the caller's transaction, under its id. */
    async save(
      person: string,
      site: string,
      id: string | null,
      raw: unknown,
      within?: { tx: ActorTx; id: string },
    ) {
      const work = async (tx: ActorTx) => {
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return { error: "not_found" };
        if (!mayDo(held, "buildPms")) return { error: "role_refused" };
        if (!object(raw)) return bad("pm");
        if (
          Object.keys(raw).some(
            (key) =>
              ![
                "version",
                "asset_id",
                "title",
                "work_type",
                "sub_type_id",
                "mode",
                "interval_days",
                "start_on",
                "lead_days",
                "meter_id",
                "meter_interval",
                "start_reading",
                "meter_lead_percent",
                "estimated_hours",
                "default_crew_id",
                "urgency",
                "tolerance_share",
                "checklist",
                "parts",
                "start_on_chosen",
              ].includes(key),
          )
        )
          return bad("pm");
        if (raw.work_type !== undefined && raw.work_type !== "preventive")
          return bad("work_type");
        if (raw.start_on_chosen !== undefined && raw.start_on_chosen !== true)
          return bad("start_on_chosen");
        if ("tolerance_share" in raw && !mayDo(held, "editSites"))
          return { error: "role_refused" };

        await lockPartReservations(tx, site);
        // Meters before the PM, in id order, as a reading locks them.
        const saved = id
          ? await tx.client.query<{ meter_id: string | null }>(
              "SELECT meter_id FROM pm WHERE site_id=$1 AND id=$2 AND deleted_at IS NULL",
              [site, id],
            )
          : null;
        const meterIds = [
          ...new Set(
            [raw.meter_id, saved?.rows[0]?.meter_id]
              .filter(uuid)
              .map((meterId) => meterId.toLowerCase()),
          ),
        ].sort();
        const meters = new Map<string, Meter>();
        for (const meterId of meterIds) {
          const meter = await meterRow(tx.client, site, meterId, "SHARE");
          if (meter) meters.set(meterId, meter);
        }
        const current = id ? await lockPm(tx, site, id) : null;
        if (id && !current) return { error: "not_found" };
        if (current?.kind === "route") return bad("kind");
        if (
          current &&
          (raw.version !== current.version ||
            (current.meter_id !== null && !meterIds.includes(current.meter_id)))
        )
          return { error: "pm_changed" };
        const assetId = "asset_id" in raw ? raw.asset_id : current?.asset_id;
        if (
          !uuid(assetId) ||
          (current && assetId.toLowerCase() !== current.asset_id)
        )
          return bad("asset_id");
        const found = await tx.client.query<
          Pick<
            PmRow,
            "asset_state" | "location_id" | "time_zone" | "pm_tolerance_share"
          >
        >(
          `SELECT a.state AS asset_state, a.location_id, s.time_zone, s.pm_tolerance_share
            FROM asset a JOIN site s ON s.id=a.site_id AND s.deleted_at IS NULL
            WHERE a.id=$1 AND a.site_id=$2 AND a.deleted_at IS NULL AND a.undone_at IS NULL FOR SHARE OF a`,
          [assetId, site],
        );
        const asset = found.rows[0];
        if (!asset) return { error: "not_found" };
        if (asset.asset_state === "retired" || current?.schedule?.ended)
          return { error: "pm_asset_retired" };
        const clock = new Date(now());
        const day = pmDay(siteToday(clock, asset.time_zone));
        const input = readInputs(
          { ...DEFAULTS, ...current, ...raw, asset_id: assetId },
          day,
        );
        if ("error" in input) return input;
        const meter =
          input.meter_id === null ? null : meters.get(input.meter_id);
        if (meter === undefined) return bad("meter_id");
        if (meter && meter.asset_id !== input.asset_id)
          return problem("meter_id", "not_on_asset");
        // An open order keeps its meter's due point; another meter has no frame for it.
        if (
          current?.schedule?.open &&
          current.meter_id !== null &&
          input.meter_id !== null &&
          current.meter_id !== input.meter_id
        )
          return problem("meter_id", "order_open");
        const carried = await carriedOf(
          tx.client,
          site,
          raw,
          current?.parts ?? [],
        );
        if (isPmCarriesRefusal(carried)) return refused(carried);
        const refs = await tx.client.query<{ subtype: boolean; crew: boolean }>(
          `SELECT ($2::uuid IS NULL OR EXISTS (
              SELECT 1 FROM work_sub_type t JOIN site s ON s.organisation_id=t.organisation_id
                WHERE s.id=$1 AND t.id=$2 AND t.work_type='preventive' AND t.deleted_at IS NULL
            )) AS subtype, ($3::uuid IS NULL OR EXISTS (
              SELECT 1 FROM site_crew WHERE site_id=$1 AND id=$3
                AND deleted_at IS NULL AND archived_at IS NULL
            )) AS crew`,
          [site, input.sub_type_id, input.default_crew_id],
        );
        if (
          !refs.rows[0]?.subtype &&
          input.sub_type_id !== current?.sub_type_id
        )
          return bad("sub_type_id");
        if (
          !refs.rows[0]?.crew &&
          input.default_crew_id !== current?.default_crew_id
        )
          return bad("default_crew_id");
        await actAs(
          tx,
          held,
          "tolerance_share" in raw ? "editSites" : "buildPms",
        );
        const chosen =
          current &&
          !current.start_on_chosen &&
          (raw.start_on_chosen || input.start_on !== current.start_on)
            ? { start_on_chosen: true }
            : {};
        const stored = current
          ? await updateRecord(tx, "pm", current.id, {
              ...input,
              ...carried.fields,
              ...chosen,
            })
          : await createRecord(tx, "pm", {
              ...input,
              ...carried.fields,
              site_id: site,
              ...(within && { id: within.id }),
            });
        if (carried.resolvedParts !== null) {
          const prevLinked = new Set(
            (current?.parts ?? [])
              .filter(isLinkedPlannedPart)
              .map((part) => part.part_id.toLowerCase()),
          );
          const newlyLinked = [
            ...new Set(
              carried.resolvedParts
                .filter(isLinkedPlannedPart)
                .map((part) => part.part_id.toLowerCase())
                .filter((partId) => !prevLinked.has(partId)),
            ),
          ];
          if (newlyLinked.length > 0) {
            await emitEvent(tx, {
              kind: "pm_part_linked",
              siteId: site,
              recordId: stored.id,
              payload: { part_ids: newlyLinked },
            });
          }
        }
        const pm = await readPm(tx.client, site, stored.id);
        if (!pm) throw new Error("pm_missing_after_save");
        await scheduleAfterSave(
          tx,
          pm,
          current?.meter_id,
          day,
          meter ? await meterFacts(tx.client, meter, clock) : null,
        );
        return show(tx.client, (await readPm(tx.client, site, pm.id)) ?? pm);
      };
      return within ? work(within.tx) : withActor(pool, person, work);
    },

    async skip(person: string, site: string, id: string, raw: unknown) {
      const command = object(raw)
        ? parsePmSkip({ ...raw, kind: "skip" })
        : null;
      if (!command) return bad("skip");
      return withActor(pool, person, async (tx) => {
        const applied = await applyPmSkip(
          tx,
          person,
          id,
          site,
          command,
          null,
          now,
        );
        if ("error" in applied) return applied;
        const pm = await readPm(tx.client, site, id);
        if (!pm) throw new Error("pm_missing_after_skip");
        return show(tx.client, pm);
      });
    },

    async switchOff(person: string, site: string, id: string, raw: unknown) {
      if (!object(raw) || typeof raw.reason !== "string") return bad("reason");
      const reason = raw.reason.trim();
      const problem = moveReasonProblem(reason);
      if (problem) return { ...bad("reason"), problem };
      return change(person, site, id, "buildPms", (day) => ({
        type: "switch_off",
        day,
        reason,
      }));
    },

    async switchOn(person: string, site: string, id: string) {
      return change(person, site, id, "buildPms", (day) => ({
        type: "switch_on",
        day,
      }));
    },

    async raise(person: string, site: string, id: string) {
      return change(person, site, id, "planWorkOrders", (day) => ({
        type: "raise_now",
        day,
      }));
    },

    async versions(person: string, site: string, id: string) {
      if (!(await readablePmSite(pool, person, site)))
        return { error: "not_found" };
      const pm = await readPm(pool, site, id);
      if (!pm) return { error: "not_found" };
      const result = await pool.query<
        PmVersion & { interval_proposal: object | null }
      >(
        `SELECT v.id, v.number, v.created_at, v.created_by, v.created_by_name,
            ${INTERVAL_APPROVAL_SQL} AS interval_proposal
          FROM pm_version v WHERE v.pm_id=$1 ORDER BY v.number DESC`,
        [pm.id],
      );
      return {
        versions: result.rows.map(({ interval_proposal, ...row }) =>
          interval_proposal ? { ...row, interval_proposal } : row,
        ),
      };
    },

    async version(person: string, site: string, id: string, number: string) {
      if (!(await readablePmSite(pool, person, site)))
        return { error: "not_found" };
      if (!/^[1-9][0-9]{0,8}$/.test(number)) return bad("number");
      const pm = await readPm(pool, site, id);
      if (!pm) return { error: "not_found" };
      const result = await pool.query<PmVersion & { snapshot: PmSnapshot }>(
        `SELECT id, number, created_at, created_by, created_by_name, snapshot
          FROM pm_version WHERE pm_id=$1 AND number=$2`,
        [pm.id, Number(number)],
      );
      return result.rows[0] ?? { error: "not_found" };
    },

    /**
     * Puts the latest PM version on its one open work order, while that
     * order has never started and has no checklist results.
     */
    async apply(person: string, site: string, id: string, raw: unknown) {
      if (
        !object(raw) ||
        !positiveInt(raw.pm_version) ||
        !uuid(raw.work_order_id)
      )
        return bad("apply");
      const target = { version: raw.pm_version, order: raw.work_order_id };
      return withActor(pool, person, async (tx): Promise<object> => {
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return { error: "not_found" };
        if (!mayDo(held, "planWorkOrders")) return { error: "role_refused" };
        const open = await lockOpenOrder(tx.client, site, id);
        const pm = await lockPm(tx, site, id);
        if (!pm) return { error: "not_found" };
        if (!open) return { error: "no_open_work_order" };
        if (open.id !== target.order.toLowerCase())
          return { error: "pm_work_order_changed" };
        const latest = await latestVersion(tx.client, pm.id);
        if (latest.number !== target.version)
          return { error: "pm_version_changed" };
        if (open.pm_version === latest.number) return show(tx.client, pm);
        const refusal = await procedureRefusal(tx.client, pm.id);
        if (refusal) return refusal;
        const state = await tx.client.query<{
          started: boolean;
          results: boolean;
        }>(
          `SELECT hum_work_order_started($1) AS started,
            EXISTS (SELECT 1 FROM checklist_result WHERE work_order_id=$1)
              OR EXISTS (SELECT 1 FROM checklist_signoff WHERE work_order_id=$1)
              OR EXISTS (SELECT 1 FROM checkpoint_result WHERE work_order_id=$1)
              AS results`,
          [open.id],
        );
        if (state.rows[0]?.started) return { error: "work_order_started" };
        if (state.rows[0]?.results) return { error: "checklist_frozen" };
        await actAs(tx, held, "planWorkOrders");
        await tx.client.query("SELECT set_config('hum.pm_apply', $1, true)", [
          open.id,
        ]);
        await updateRecord(tx, "work_order", open.id, {
          pm_version: latest.number,
          pm_version_id: latest.id,
          planned_parts: JSON.stringify(latest.snapshot.parts),
        });
        await tx.client.query("SELECT set_config('hum.pm_apply', '', true)");
        const steps = await tx.client.query<{ id: string }>(
          `SELECT id FROM checklist_step WHERE work_order_id=$1
            AND from_pm_version_id IS NOT NULL AND deleted_at IS NULL`,
          [open.id],
        );
        for (const step of steps.rows)
          await removeRecord(tx, "checklist_step", step.id);
        await copySteps(tx, site, open.id, latest);
        if (pm.kind === "route") await restopOpenOrder(tx, pm, open, latest);
        await reconcileInstructions(
          tx,
          site,
          open.id,
          latest.snapshot.instructions,
        );
        return show(tx.client, pm);
      });
    },

    /** Adds a site template's steps to the end of the PM's checklist. */
    async applyChecklistTemplate(
      person: string,
      site: string,
      id: string,
      raw: unknown,
    ) {
      if (!object(raw) || !positiveInt(raw.version) || !uuid(raw.template_id))
        return bad("template");
      const { version, template_id } = raw;
      return withActor(pool, person, async (tx): Promise<object> => {
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return { error: "not_found" };
        if (!mayDo(held, "buildPms")) return { error: "role_refused" };
        const pm = await readPm(tx.client, site, id, true);
        if (!pm) return { error: "not_found" };
        if (pm.kind === "route") return bad("kind");
        if (pm.version !== version) return { error: "pm_changed" };
        if (pm.schedule?.ended) return { error: "pm_asset_retired" };
        const template = await templateRow(tx.client, template_id);
        if (!template || template.site_id !== site)
          return { error: "not_found" };
        if (template.retired_at !== null)
          return { error: "checklist_template_retired" };
        const steps = [...pm.checklist, ...template.steps];
        if (steps.length > MAX_TEMPLATE_STEPS)
          return refused({ field: "checklist", problem: "too_many_steps" });
        await actAs(tx, held, "buildPms");
        await updateRecord(tx, "pm", pm.id, {
          checklist: JSON.stringify(steps),
        });
        const saved = await readPm(tx.client, site, pm.id);
        if (!saved) throw new Error("pm_missing_after_save");
        return show(tx.client, saved);
      });
    },

    /** Saves the PM's checklist as a site template (the Planner's row). */
    async saveChecklistTemplate(
      person: string,
      site: string,
      id: string,
      raw: unknown,
    ) {
      if (!object(raw) || typeof raw.name !== "string") return bad("name");
      const given = raw.name;
      return withActor(pool, person, async (tx): Promise<object> => {
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return { error: "not_found" };
        if (!mayDo(held, "buildChecklists")) return { error: "role_refused" };
        const problem = templateNameProblem(given);
        if (problem) return { error: "bad_request", field: "name", problem };
        const pm = await readPm(tx.client, site, id);
        if (!pm) return { error: "not_found" };
        if (pm.checklist.length === 0) return { error: "checklist_empty" };
        const name = given.trim();
        if (await nameTaken(tx, site, name, null))
          return { error: "checklist_template_name_taken" };
        await actAs(tx, held, "buildChecklists");
        const made = await createRecord(tx, "checklist_template", {
          site_id: site,
          name,
          steps: JSON.stringify(pm.checklist),
          source_work_order_id: null,
        });
        return { template: await templateRow(tx.client, made.id) };
      });
    },

    async tolerance(person: string, site: string) {
      if (!(await readablePmSite(pool, person, site)))
        return { error: "not_found" };
      const result = await pool.query<{ pm_tolerance_share: number }>(
        "SELECT pm_tolerance_share FROM site WHERE id=$1 AND deleted_at IS NULL",
        [site],
      );
      return result.rows[0] ?? { error: "not_found" };
    },

    async saveTolerance(person: string, site: string, raw: unknown) {
      return withActor(pool, person, async (tx) => {
        const held = await readablePmSite(tx.client, person, site);
        if (!held) return { error: "not_found" };
        if (!mayDo(held, "editSites")) return { error: "role_refused" };
        if (!object(raw) || !share(raw.pm_tolerance_share))
          return bad("pm_tolerance_share");
        await actAs(tx, held, "editSites");
        const result = await tx.client.query<{ id: string }>(
          "SELECT id FROM site WHERE id=$1 AND deleted_at IS NULL FOR NO KEY UPDATE",
          [site],
        );
        if (!result.rows[0]) return { error: "not_found" };
        await updateRecord(tx, "site", site, {
          pm_tolerance_share: raw.pm_tolerance_share,
        });
        return { pm_tolerance_share: raw.pm_tolerance_share };
      });
    },
  };
}

/** What routes (#522, `pm-routes.ts`) share with asset PMs. */
export const pmShared = {
  PM_SELECT,
  OUTCOME_SELECT,
  DEFAULTS,
  bad,
  refused,
  readInputs,
  readablePmSite,
  readPm,
  planFor,
  startFacts,
  restopped,
  persist,
  detail,
  view,
  localDay,
};

async function scheduleAfterSave(
  tx: ActorTx,
  pm: PmRow,
  previousMeter: string | null | undefined,
  day: number,
  facts: MeterFacts | null,
) {
  const old = pm.schedule;
  const sameMeter = old !== null && previousMeter === pm.meter_id;
  const rollover = facts?.history.rollover_adjustment ?? 0;
  const plan = planFor(pm);
  if (
    (old || !pm.switched_off) &&
    !old?.open &&
    (!old || !sameMeter || !samePmTriggers(old.plan, plan))
  ) {
    const start = startFacts(pm, day, facts?.last ?? null);
    const last = await tx.client.query<{ due: string | null }>(
      "SELECT max(due_on)::text AS due FROM pm_cycle_outcome WHERE pm_id=$1",
      [pm.id],
    );
    const due = last.rows[0]?.due;
    const step = old
      ? editPmSchedule(old, plan, {
          ...start,
          last_due_day: due ? pmDay(due) : null,
          same_meter: sameMeter,
          meter_shift: rollover - pm.meter_adjustment,
        })
      : startPmSchedule(plan, start);
    await persist(tx, pm, step, null, {
      ...(facts && { meter_adjustment: rollover }),
    });
  } else if (facts && previousMeter !== pm.meter_id) {
    await updateRecord(tx, "pm", pm.id, { meter_adjustment: rollover });
  }
}

/** Import and Undo use the normal edit calculation if a sweep already
 * started this switched-off PM. An unstarted schedule stays unstarted. */
export async function refreshImportedPm(
  tx: ActorTx,
  site: string,
  id: string,
  changes: Record<string, unknown>,
  now: Date,
) {
  await updateRecord(tx, "pm", id, changes);
  const pm = await readPm(tx.client, site, id);
  if (!pm?.switched_off_by_import || !pm.switched_off || pm.schedule?.open)
    throw new Error("pm_import_state_changed");
  if (pm.schedule)
    await scheduleAfterSave(
      tx,
      pm,
      pm.meter_id,
      Math.max(pm.schedule.day, localDay(now, pm)),
      await meterFactsOf(tx.client, pm, now),
    );
}
