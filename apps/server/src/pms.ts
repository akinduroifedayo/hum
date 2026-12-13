import { randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import { englishRecordText } from "@hum/i18n/session";
import {
  type ChecklistStepFields,
  isDay,
  isPmCarriesRefusal,
  isUrgency,
  MAX_TEMPLATE_STEPS,
  moveReasonProblem,
  type PartUsed,
  type PmAssetState,
  type PmCarriesRefusal,
  type PmCycleOutcome,
  type PmEvent,
  type PmKind,
  type PmMode,
  type PmPlan,
  PmScheduleError,
  type PmScheduleErrorCode,
  type PmState,
  type PmStep,
  pmDay,
  pmGroupKey,
  pmIsoDay,
  pmNeedsAttention,
  pmShownState,
  type RouteStop,
  readPlannedParts,
  readPmChecklist,
  siteToday,
  startPm,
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
import { aiMarksOf, linkedProcedures } from "./pm-ai-marks.ts";
import {
  createCheckpoints,
  routeDecisions,
  routeHolds,
  routeView,
  syncCheckpointStates,
} from "./route-checkpoints.ts";
import { cancelWorkOrder, insertWorkOrder } from "./work-orders.ts";

const SYSTEM_PM = "system:pm";
const ASSET_RETIRED = englishRecordText("session.records.assetRetired");
const ROUTE_PAUSED = englishRecordText("session.records.routePaused");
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
  interval_days: number;
  start_on: string;
  lead_days: number;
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
  parts: PartUsed[];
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
  next_check_on: string | null;
  cycle_index: number;
  schedule: PmState | null;
  asset_state: PmAssetState;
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
  parts: PartUsed[];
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
  due_on: string;
  ended_on: string;
  outcome: PmCycleOutcome;
  reason: string | null;
  switched_off_by: string | null;
  switched_off_by_name: string | null;
  switched_off_at: Date | null;
  work_order_id: string | null;
  work_order_code: string | null;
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

/** The checklist and parts a save sends, stored as JSON, or why not. */
function carriedOf(raw: Record<string, unknown>) {
  const carried: Record<string, unknown> = {};
  if ("checklist" in raw) {
    const steps = readPmChecklist(raw.checklist);
    if (isPmCarriesRefusal(steps)) return steps;
    carried.checklist = JSON.stringify(steps);
  }
  if ("parts" in raw) {
    const parts = readPlannedParts(raw.parts);
    if (isPmCarriesRefusal(parts)) return parts;
    carried.parts = JSON.stringify(parts);
  }
  return carried;
}

const DEFAULTS = {
  sub_type_id: null,
  mode: "fixed",
  estimated_hours: null,
  default_crew_id: null,
  urgency: "normal",
  tolerance_share: null,
} as const;

function readInputs(
  raw: Record<string, unknown>,
  today: number,
): PmInputs | PmError {
  const {
    asset_id,
    title,
    sub_type_id,
    mode,
    interval_days,
    start_on,
    lead_days,
    estimated_hours,
    default_crew_id,
    urgency,
    tolerance_share,
  } = raw;
  if (!uuid(asset_id)) return bad("asset_id");
  if (typeof title !== "string") return bad("title");
  if (estimated_hours !== null && typeof estimated_hours !== "number")
    return bad("estimated_hours");
  const problem = workOrderFieldsProblem({ title, estimated_hours });
  if (problem) return bad(problem.field);
  if (!optionalId(sub_type_id)) return bad("sub_type_id");
  if (!optionalId(default_crew_id)) return bad("default_crew_id");
  if (mode !== "fixed" && mode !== "floating") return bad("mode");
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
  if (!isUrgency(urgency)) return bad("urgency");
  if (tolerance_share !== null && !share(tolerance_share))
    return bad("tolerance_share");
  return {
    asset_id: asset_id.toLowerCase(),
    title: title.trim(),
    sub_type_id,
    mode,
    interval_days,
    start_on,
    lead_days,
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

// A route's state is its assets': in service while any is, Retired once all are.
const PM_SELECT = `SELECT p.*, p.start_on::text, p.next_due_on::text,
    p.estimated_hours::float8, coalesce(p.location_id, a.location_id) AS location_id,
    coalesce(a.state, r.state, 'retired') AS asset_state, r.assets,
    a.name AS asset_name, a.code AS asset_code, s.time_zone, s.pm_tolerance_share
  FROM pm p
  LEFT JOIN asset a ON a.id=p.asset_id AND a.site_id=p.site_id AND a.deleted_at IS NULL
  LEFT JOIN LATERAL (
    SELECT jsonb_object_agg(x.id, x.state) AS assets,
      CASE WHEN bool_and(x.state = 'retired') THEN 'retired'
        WHEN bool_or(x.state = 'in_service') THEN 'in_service'
        ELSE min(x.state) FILTER (WHERE x.state <> 'retired') END AS state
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

/** Each asset's state now; one the schedule holds Retired stays Retired. */
function assetsNow(
  pm: PmRow,
  ids: readonly string[],
  schedule?: PmState | null,
): Record<string, PmAssetState> {
  if (pm.kind === "asset") return { [pm.asset_id ?? ""]: pm.asset_state };
  return Object.fromEntries(
    ids.map((id) => [
      id,
      schedule?.assets[id] === "retired"
        ? "retired"
        : (pm.assets?.[id] ?? "retired"),
    ]),
  );
}

function effectiveShare(pm: PmRow) {
  return pm.tolerance_share ?? pm.pm_tolerance_share;
}

function planFor(pm: PmRow, start = pmDay(pm.start_on)): PmPlan {
  return {
    kind: pm.kind,
    asset_ids: stopIds(pm),
    mode: pm.mode,
    meter: null,
    time: {
      start_day: start,
      interval_days: pm.interval_days,
      lead_days: pm.lead_days,
      tolerance_share: effectiveShare(pm),
    },
  };
}

function followedBy(step: PmStep, event: PmEvent): PmStep {
  const next = stepPm(step.state, event);
  return {
    state: next.state,
    records: [...step.records, ...next.records],
    effects: [...step.effects, ...next.effects],
  };
}

function startSchedule(
  pm: PmRow,
  day: number,
  previous?: PmState,
  start?: number,
): PmStep {
  const step = startPm(planFor(pm, start), {
    day,
    assets: assetsNow(pm, stopIds(pm), previous),
  });
  if (previous) {
    step.state.last_completed_day = previous.last_completed_day;
    const ended = previous.cycle - 1;
    step.state.cycle += ended;
    if (step.state.open) step.state.open.cycle += ended;
    for (const record of step.records) record.cycle += ended;
    for (const effect of step.effects)
      if (effect.type === "create_work_order") effect.work_order.cycle += ended;
  }
  if (pm.switched_off_reason === null) return step;
  return followedBy(
    { ...step, state: { ...step.state, open: null }, effects: [] },
    { type: "switch_off", day, reason: pm.switched_off_reason },
  );
}

/** The order's window stays with it. An updated plan applies to the next order. */
function replan(pm: PmRow, step: PmStep, day: number): PmStep {
  const state = step.state;
  const time = state.plan.time;
  if (
    time &&
    (state.plan.mode !== pm.mode ||
      time.interval_days !== pm.interval_days ||
      time.lead_days !== pm.lead_days ||
      time.start_day !== pmDay(pm.start_on))
  ) {
    const lastDue = step.records.reduce(
      (latest, record) => Math.max(latest, record.due_day ?? latest),
      day - 1,
    );
    const next = startSchedule(
      pm,
      Math.max(day, lastDue + 1),
      state,
      time.start_day !== pmDay(pm.start_on)
        ? undefined
        : (state.time_start ?? undefined),
    );
    if (next.state.plan.time)
      next.state.plan.time.start_day = pmDay(pm.start_on);
    return {
      state: next.state,
      records: [...step.records, ...next.records],
      effects: [
        ...step.effects.filter((effect) => effect.type !== "create_work_order"),
        ...next.effects,
      ],
    };
  }
  return step;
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
  return state.open ? state.open.next_grid : state.time_due;
}

function nextCheck(state: PmState) {
  if (state.ended) return null;
  const due = nextDue(state);
  if (due === null) return null;
  return state.open ||
    state.switched_off ||
    !state.plan.asset_ids.some((id) => state.assets[id] === "in_service")
    ? due
    : due - (state.plan.time?.lead_days ?? 0);
}

function dateOf(day: number | null) {
  return day === null ? null : pmIsoDay(day);
}

function view(pm: PmRow, today: number) {
  const {
    schedule,
    time_zone: _,
    next_check_on: __,
    assets: ___,
    kind,
    checkpoints,
    pm_tolerance_share,
    ...row
  } = pm;
  return {
    ...row,
    ...(kind === "route" && { kind, checkpoints }),
    effective_tolerance_share: pm.tolerance_share ?? pm_tolerance_share,
    state: pmShownState(pm.switched_off, pm.asset_state, schedule?.ended),
    group_key: row.next_due_on
      ? pmGroupKey(pm.asset_id ?? pm.location_id, row.next_due_on)
      : null,
    open_due_on: schedule?.open ? dateOf(schedule.open.due_day) : null,
    open_asset_paused: schedule?.open?.asset_paused ?? false,
    last_completed_on: dateOf(schedule?.last_completed_day ?? null),
    needs_attention: schedule ? pmNeedsAttention(schedule, today) : false,
  };
}

const OUTCOME_SELECT = `SELECT o.id, o.cycle_index, o.due_on::text, o.ended_on::text,
    o.outcome, o.reason, o.switched_off_by, o.switched_off_by_name,
    o.switched_off_at, o.work_order_id, w.code AS work_order_code
  FROM pm_cycle_outcome o LEFT JOIN work_order w ON w.id=o.work_order_id`;

async function history(db: Db, pmId: string) {
  const result = await db.query<Outcome>(
    `${OUTCOME_SELECT} WHERE o.pm_id=$1 ORDER BY o.cycle_index DESC`,
    [pmId],
  );
  return result.rows;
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

async function detail(db: Db, pm: PmRow, today: number) {
  const [outcomes, work, latest, aiDrafted, linked] = await Promise.all([
    history(db, pm.id),
    db.query<{
      id: string;
      code: string;
      status: WorkOrderStatus;
      pm_cycle_index: number;
      pm_due_on: string;
      pm_version: number;
      pm_tolerance_days: number;
    }>(
      `SELECT id, code, status, pm_cycle_index, pm_due_on::text, pm_version,
        pm_tolerance_days FROM work_order WHERE pm_id=$1 AND ${OPEN_ORDER}`,
      [pm.id],
    ),
    latestVersion(db, pm.id),
    aiMarksOf(db, pm),
    linkedProcedures(db, pm.id),
  ]);
  const open = work.rows[0];
  const { snapshot, ...version } = latest;
  const route =
    pm.kind === "route" ? await routeView(db, pm, open?.id ?? null) : null;
  return {
    pm: view(pm, today),
    version,
    instructions: snapshot.instructions,
    linked_procedures: linked,
    ai_drafted: aiDrafted,
    outcomes: route?.outcomes ?? outcomes,
    open_work_order: open
      ? {
          ...open,
          group_key: pmGroupKey(pm.asset_id ?? pm.location_id, open.pm_due_on),
          asset_paused: pm.schedule?.open?.asset_paused ?? false,
          ...route?.open,
        }
      : null,
    ...(route && { location: route.location, stops: route.stops }),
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

async function persist(
  tx: ActorTx,
  pm: PmRow,
  step: PmStep,
  order: CurrentOrder | null,
  extra: Record<string, unknown> = {},
) {
  const state = step.state;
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
    });
    await emitEvent(tx, {
      kind: "pm_cycle_outcome_recorded",
      siteId: pm.site_id,
      recordId: pm.id,
      payload: { outcome: record.outcome, outcome_id: row.id },
    });
  }
  for (const effect of step.effects) {
    if (
      effect.type !== "create_work_order" ||
      effect.work_order.cycle !== state.open?.cycle ||
      order?.pm_cycle_index === effect.work_order.cycle
    )
      continue;
    const time = state.plan.time;
    const due = effect.work_order.due_day;
    if (!time || due === null) throw new Error("pm_time_due_missing");
    time.tolerance_share = effectiveShare(pm);
    const made = await asSystem(
      tx,
      "pm_order",
      [SYSTEM_PM, "", "", "hum"],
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
            pm_due_on: pmIsoDay(due),
            pm_version: version.number,
            pm_version_id: version.id,
            pm_tolerance_days: time.tolerance_share * time.interval_days,
            planned_parts: JSON.stringify(version.snapshot.parts),
            crew_id: crew.rows[0]?.id ?? null,
          },
        );
        await copyCarried(system, pm.site_id, made.id, version);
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

  return updateRecord<RecordFields>(tx, "pm", pm.id, {
    schedule: JSON.stringify(state),
    next_due_on: dateOf(nextDue(state)),
    next_check_on: dateOf(nextCheck(state)),
    cycle_index: activeCycle(state),
    switched_off: state.switched_off,
    switched_off_reason: state.switched_off_reason,
    ...extra,
  });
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
): PmStep {
  const at = Math.max(event.day, state.day);
  const step = stepPm(state, { ...event, day: at });
  if (event.type === "complete" && event.day < at && state.open) {
    const scored = stepPm({ ...state, day: event.day }, event).records.find(
      (record) => record.cycle === state.open?.cycle,
    );
    if (scored)
      step.records = step.records.map((record) =>
        record.cycle === scored.cycle ? scored : record,
      );
  }
  return advancedTo(restopped(pm, replan(pm, step, at), at), today);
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

/** The work-order authority has already locked and moved the order. */
export async function endPmWorkOrder(
  tx: ActorTx,
  site: string,
  pmId: string,
  order: CurrentOrder,
  reason: string | null,
  madeAt: Date | null,
  now: Date,
) {
  const pm = await readPm(tx.client, site, pmId, true);
  const state = pm?.schedule;
  if (!pm || !state?.open || state.open.cycle !== order.pm_cycle_index) return;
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
  const event =
    reason === null
      ? { type: "complete" as const, day, ...decisions }
      : { type: "skip" as const, day, reason };
  await persist(tx, pm, endCycle(pm, state, event, today), order);
}

export async function lockPmsBeforeAssets(
  tx: ActorTx,
  site: string,
  assetIds: string[],
) {
  await tx.client.query(
    `SELECT 1 FROM work_order w WHERE site_id=$1 AND pm_id IS NOT NULL AND ${OPEN_ORDER}
      AND (asset_id = ANY($2::uuid[]) OR EXISTS (SELECT 1 FROM pm p
        WHERE p.id = w.pm_id AND ${routeHolds("p", "$2")}))
      ORDER BY id FOR NO KEY UPDATE`,
    [site, assetIds],
  );
  await tx.client.query(
    `SELECT 1 FROM pm p WHERE site_id=$1 AND deleted_at IS NULL
      AND (asset_id = ANY($2::uuid[]) OR ${routeHolds("p", "$2")})
      ORDER BY id FOR NO KEY UPDATE`,
    [site, assetIds],
  );
}

/** The engine's events for assets that changed state, each once; Retired never changes back. */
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
        state: pm.asset_state,
      },
    ];
  const now = assetsNow(pm, Object.keys(state.assets), state);
  return assetIds.flatMap((id): PmEvent[] => {
    const to = now[id];
    return to && state.assets[id] !== "retired"
      ? [{ type: "asset_state", day, asset_id: id, state: to }]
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
    await persist(system, pm, step, order);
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
    const order = await lockOpenOrder(tx.client, site, id);
    const pm = await readPm(tx.client, site, id, true);
    const state = pm?.schedule;
    if (!pm || !state || state.ended) continue;
    const today = localDay(now, pm);
    const made = madeAt ? Math.min(today, localDay(madeAt, pm)) : today;
    const day = Math.max(state.day, made);
    const changed = assetEvents(pm, state, assetIds, day).reduce(followedBy, {
      state,
      records: [],
      effects: [],
    } as PmStep);
    const cancel = cancelOf(changed, order);
    const step = advancedTo(
      order && !cancel ? changed : restopped(pm, changed, day),
      today,
    );
    await persistSystem(tx, pm, step, order, cancel);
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
  const order = await lockOpenOrder(tx.client, site, pmId);
  const pm = await readPm(tx.client, site, pmId, true);
  if (!pm) return { error: "not_found" };
  if (pm.asset_state === "retired" || pm.schedule?.ended)
    return { error: "pm_asset_retired" };
  const state = pm.schedule;
  if (
    !state ||
    pm.switched_off ||
    activeCycle(state) !== skip.cycle_index ||
    (state.open?.cycle ?? null) !== (order?.pm_cycle_index ?? null)
  )
    return { error: "pm_cycle_changed" };

  const today = localDay(new Date(now()), pm);
  const day = madeAt ? Math.min(today, localDay(madeAt, pm)) : today;
  const at = Math.max(state.day, day);
  // An explicit skip for a paused asset uses the engine's paused verdict.
  const source = {
    ...state,
    assets: assetsNow(pm, Object.keys(state.assets), state),
  };
  const step = endCycle(
    pm,
    source,
    {
      type: "skip",
      day: at,
      reason: skip.reason,
      ...(skip.because && { because: skip.because }),
    },
    today,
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
  return { row: await persist(tx, pm, step, order) };
}

/** A scheduler tick, also run at startup. Each candidate is rechecked under its row lock. */
export async function runPmSweep(pool: Pool, now: Date): Promise<number> {
  const candidates = await pool.query<{ id: string; site_id: string }>(
    `SELECT p.id, p.site_id FROM pm p
      JOIN site s ON s.id=p.site_id AND s.deleted_at IS NULL
      LEFT JOIN asset a ON a.id=p.asset_id AND a.site_id=p.site_id AND a.deleted_at IS NULL
      WHERE p.deleted_at IS NULL AND (p.kind = 'route' OR a.state <> 'retired')
        AND (p.next_check_on <= ($1::timestamptz AT TIME ZONE s.time_zone)::date
          OR (p.schedule IS NULL AND p.switched_off AND NOT p.not_switched_on_yet))
      ORDER BY p.id`,
    [now],
  );
  let processed = 0;
  for (const id of candidates.rows) {
    const changed = await withActor(pool, SYSTEM_PM, async (tx) => {
      const pm = await readPm(tx.client, id.site_id, id.id, true);
      if (!pm || pm.asset_state === "retired") return false;
      const day = localDay(now, pm);
      const state = pm.schedule;
      const check = state && nextCheck(state);
      if (state && (check === null || check > day || day <= state.day))
        return false;
      await tx.client.query("SELECT set_config('hum.source', 'hum', true)");
      if (!state) await persist(tx, pm, startSchedule(pm, day), null);
      else {
        const schedule = { ...state };
        if (schedule.plan.time && !schedule.open && pm.kind === "asset")
          schedule.plan = planFor(pm, schedule.plan.time.start_day);
        // New stops wait for an open order to end, so its completion takes them.
        const caughtUpWithAsset = assetEvents(
          pm,
          schedule,
          Object.keys(schedule.assets),
          day,
        ).reduce(followedBy, {
          state: schedule,
          records: [],
          effects: [],
        } as PmStep);
        await persist(tx, pm, caughtUpWithAsset, null);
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
  const show = (db: Db, pm: PmRow) => detail(db, pm, today(pm));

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
      const order = await lockOpenOrder(tx.client, site, id);
      const pm = await readPm(tx.client, site, id, true);
      if (!pm) return { error: "not_found" };
      if (pm.asset_state === "retired") return { error: "pm_asset_retired" };
      const day = Math.max(today(pm), pm.schedule?.day ?? 0);
      const event = eventOn(day);
      const first = pm.not_switched_on_yet && event.type === "switch_on";
      const start = pm.start_on_chosen ? pm.start_on : pmIsoDay(day);
      let step: PmStep;
      try {
        step = first
          ? startSchedule(
              { ...pm, start_on: start, switched_off_reason: null },
              day,
            )
          : followedBy(
              pm.schedule
                ? { state: pm.schedule, records: [], effects: [] }
                : startSchedule(pm, day),
              event,
            );
      } catch (err) {
        return scheduleRefusal(err);
      }
      await actAs(tx, held, action);
      await persist(
        tx,
        pm,
        step,
        order,
        first ? { start_on: start, start_on_chosen: true } : {},
      );
      return show(tx.client, (await readPm(tx.client, site, id)) ?? pm);
    });
  }

  return {
    async list(person: string, site: string) {
      if (!(await readablePmSite(pool, person, site)))
        return { error: "not_found" };
      const rows = await pool.query<PmRow>(
        `${PM_SELECT}
        WHERE p.site_id=$1 AND p.deleted_at IS NULL AND p.kind = 'asset'
        ORDER BY p.title,p.id`,
        [site],
      );
      return {
        pms: await Promise.all(
          rows.rows.map(async (pm) => {
            const last = await pool.query<Outcome>(
              `${OUTCOME_SELECT} WHERE o.pm_id=$1 ORDER BY o.cycle_index DESC LIMIT 1`,
              [pm.id],
            );
            return {
              ...view(pm, today(pm)),
              last_outcome: last.rows[0] ?? null,
            };
          }),
        ),
      };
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

        const current = id ? await readPm(tx.client, site, id, true) : null;
        if (id && !current) return { error: "not_found" };
        if (current?.kind === "route") return bad("kind");
        if (current && raw.version !== current.version)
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
            WHERE a.id=$1 AND a.site_id=$2 AND a.deleted_at IS NULL FOR SHARE OF a`,
          [assetId, site],
        );
        const asset = found.rows[0];
        if (!asset) return { error: "not_found" };
        if (asset.asset_state === "retired" || current?.schedule?.ended)
          return { error: "pm_asset_retired" };
        const day = pmDay(siteToday(new Date(now()), asset.time_zone));
        const input = readInputs(
          { ...DEFAULTS, ...current, ...raw, asset_id: assetId },
          day,
        );
        if ("error" in input) return input;
        const carried = carriedOf(raw);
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
              ...carried,
              ...chosen,
            })
          : await createRecord(tx, "pm", {
              ...input,
              ...carried,
              site_id: site,
              ...(within && { id: within.id }),
            });
        const pm = await readPm(tx.client, site, stored.id);
        if (!pm) throw new Error("pm_missing_after_save");
        const old = pm.schedule;
        if (
          (old || !pm.switched_off) &&
          !old?.open &&
          (!old ||
            !current ||
            current.interval_days !== pm.interval_days ||
            current.lead_days !== pm.lead_days ||
            current.start_on !== pm.start_on ||
            current.mode !== pm.mode)
        ) {
          const last = await tx.client.query<{ due: string | null }>(
            "SELECT max(due_on)::text AS due FROM pm_cycle_outcome WHERE pm_id=$1",
            [pm.id],
          );
          const priorDue = last.rows[0]?.due;
          const step = startSchedule(
            pm,
            Math.max(day, priorDue ? pmDay(priorDue) + 1 : day),
            old ?? undefined,
          );
          await persist(tx, pm, step, null);
        }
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
      const result = await pool.query<PmVersion>(
        `SELECT id, number, created_at, created_by, created_by_name
          FROM pm_version WHERE pm_id=$1 ORDER BY number DESC`,
        [pm.id],
      );
      return { versions: result.rows };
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
        const pm = await readPm(tx.client, site, id, true);
        if (!pm) return { error: "not_found" };
        if (!open) return { error: "no_open_work_order" };
        if (open.id !== target.order.toLowerCase())
          return { error: "pm_work_order_changed" };
        const latest = await latestVersion(tx.client, pm.id);
        if (latest.number !== target.version)
          return { error: "pm_version_changed" };
        if (open.pm_version === latest.number) return show(tx.client, pm);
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
  startSchedule,
  restopped,
  persist,
  detail,
  view,
  localDay,
};
