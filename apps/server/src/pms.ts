import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  isDay,
  isUrgency,
  moveReasonProblem,
  type PmAssetState,
  type PmCycleOutcome,
  type PmEvent,
  type PmMode,
  type PmPlan,
  type PmState,
  type PmStep,
  pmDay,
  pmGroupKey,
  pmIsoDay,
  siteToday,
  startPm,
  stepPm,
  type Urgency,
  type WorkOrderStatus,
  workOrderFieldsProblem,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { actAs, mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import { asSystem } from "./close-out.ts";
import { emitEvent } from "./events.ts";
import { cancelWorkOrder, insertWorkOrder } from "./work-orders.ts";

const SYSTEM_PM = "system:pm";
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
    | "pm_asset_retired";
  field?: string;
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

interface PmRow extends PmInputs {
  id: string;
  site_id: string;
  version: number;
  field_versions: Record<string, number>;
  switched_off: boolean;
  work_type: "preventive";
  next_due_on: string | null;
  next_check_on: string | null;
  cycle_index: number;
  schedule: PmState | null;
  asset_state: PmAssetState;
  location_id: string;
  time_zone: string;
  pm_tolerance_share: number;
}

interface CurrentOrder {
  id: string;
  status: WorkOrderStatus;
  pm_cycle_index: number;
}

interface Outcome {
  id: string;
  cycle_index: number;
  due_on: string;
  ended_on: string;
  outcome: PmCycleOutcome;
  reason: string | null;
  work_order_id: string | null;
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

const PM_SELECT = `SELECT p.*, p.start_on::text, p.next_due_on::text,
    p.estimated_hours::float8, a.location_id, a.state AS asset_state,
    s.time_zone, s.pm_tolerance_share
  FROM pm p
  JOIN asset a ON a.id=p.asset_id AND a.site_id=p.site_id AND a.deleted_at IS NULL
  JOIN site s ON s.id=p.site_id AND s.deleted_at IS NULL`;

async function readablePmSite(db: Db, person: string, site: string) {
  const visible = await db.query(
    `SELECT 1 FROM site s WHERE s.id=$2 AND ${siteVisibleTo("$1")}`,
    [person, site],
  );
  if (!visible.rowCount) return null;
  const held = await rolesAt(db, person, site);
  return mayDo(held, "readSiteRecords") ? held : null;
}

// i18n-ignore: SQL row locks
async function readPm(db: Db, site: string, id: string, lock = false) {
  const result = await db.query<PmRow>(
    `${PM_SELECT} WHERE p.site_id=$1 AND p.id=$2 AND p.deleted_at IS NULL
      ${lock ? "FOR NO KEY UPDATE OF p FOR SHARE OF a" : ""}`,
    [site, id],
  );
  return result.rows[0] ?? null;
}

function effectiveShare(pm: PmRow) {
  return pm.tolerance_share ?? pm.pm_tolerance_share;
}

function planFor(pm: PmRow, start = pmDay(pm.start_on)): PmPlan {
  return {
    kind: "asset",
    asset_ids: [pm.asset_id],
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

function startSchedule(
  pm: PmRow,
  day: number,
  previous?: PmState,
  start?: number,
): PmStep {
  const step = startPm(planFor(pm, start), {
    day,
    assets: { [pm.asset_id]: pm.asset_state },
  });
  if (previous) {
    step.state.last_completed_day = previous.last_completed_day;
    step.state.cycle = previous.cycle;
    if (step.state.open) step.state.open.cycle = previous.cycle;
    for (const effect of step.effects)
      if (effect.type === "create_work_order")
        effect.work_order.cycle = previous.cycle;
  }
  return step;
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
      records: step.records,
      effects: [
        ...step.effects.filter((effect) => effect.type !== "create_work_order"),
        ...next.effects,
      ],
    };
  }
  return step;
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
    state.assets[state.plan.asset_ids[0] ?? ""] !== "in_service"
    ? due
    : due - (state.plan.time?.lead_days ?? 0);
}

function dateOf(day: number | null) {
  return day === null ? null : pmIsoDay(day);
}

function view(pm: PmRow) {
  const {
    schedule,
    location_id: _,
    time_zone: __,
    next_check_on: ___,
    pm_tolerance_share,
    ...row
  } = pm;
  return {
    ...row,
    effective_tolerance_share: pm.tolerance_share ?? pm_tolerance_share,
    state:
      pm.asset_state === "retired" || schedule?.ended
        ? "ended"
        : pm.asset_state !== "in_service"
          ? "paused"
          : pm.switched_off
            ? "switched_off"
            : "on",
    group_key: row.next_due_on
      ? pmGroupKey(pm.asset_id, row.next_due_on)
      : null,
    open_due_on: schedule?.open ? dateOf(schedule.open.due_day) : null,
  };
}

async function history(db: Db, pmId: string) {
  const result = await db.query<Outcome>(
    `SELECT id, cycle_index, due_on::text, ended_on::text, outcome, reason, work_order_id
      FROM pm_cycle_outcome WHERE pm_id=$1 ORDER BY cycle_index DESC`,
    [pmId],
  );
  return result.rows;
}

async function lockOpenOrder(db: PoolClient, site: string, pmId: string) {
  const result = await db.query<CurrentOrder>(
    `SELECT id, status, pm_cycle_index FROM work_order
      WHERE site_id=$1 AND pm_id=$2 AND ${OPEN_ORDER} FOR NO KEY UPDATE`,
    [site, pmId],
  );
  return result.rows[0] ?? null;
}

async function detail(db: Db, pm: PmRow) {
  const [outcomes, work] = await Promise.all([
    history(db, pm.id),
    db.query<{ id: string; pm_due_on: string }>(
      `SELECT id, pm_due_on::text FROM work_order WHERE pm_id=$1 AND ${OPEN_ORDER}`,
      [pm.id],
    ),
  ]);
  const open = work.rows[0];
  return {
    pm: view(pm),
    outcomes,
    open_work_order: open
      ? { ...open, group_key: pmGroupKey(pm.asset_id, open.pm_due_on) }
      : null,
  };
}

async function persist(
  tx: ActorTx,
  pm: PmRow,
  step: PmStep,
  order: CurrentOrder | null,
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
    await asSystem(
      tx,
      "pm_order",
      [SYSTEM_PM, "", "", "hum"],
      async (system) => {
        const crew = await tx.client.query<{ id: string }>(
          `SELECT id FROM site_crew WHERE id=$1 AND site_id=$2 AND archived_at IS NULL
          AND deleted_at IS NULL FOR SHARE`,
          [pm.default_crew_id, pm.site_id],
        );
        await insertWorkOrder(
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
            pm_version: pm.version,
            pm_tolerance_days: time.tolerance_share * time.interval_days,
            crew_id: crew.rows[0]?.id ?? null,
          },
        );
      },
    );
  }

  return updateRecord<RecordFields>(tx, "pm", pm.id, {
    schedule: JSON.stringify(state),
    next_due_on: dateOf(nextDue(state)),
    next_check_on: dateOf(nextCheck(state)),
    cycle_index: activeCycle(state),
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
  const updated = replan(pm, step, at);
  if (updated.state.day >= today) return updated;
  const caughtUp = stepPm(updated.state, { type: "advance", day: today });
  return {
    state: caughtUp.state,
    records: [...updated.records, ...caughtUp.records],
    effects: [...updated.effects, ...caughtUp.effects],
  };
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
  // A human cancellation still skips its cycle. #520 owns automatic cancellation.
  if (pm.asset_state === "retired" && reason === null) return;
  const today = localDay(now, pm);
  const day = Math.max(
    state.open.created_day,
    Math.min(today, madeAt ? localDay(madeAt, pm) : today),
  );
  const event =
    reason === null
      ? { type: "complete" as const, day }
      : { type: "skip" as const, day, reason };
  const retired = pm.asset_state === "retired";
  const assetState = retired ? "out_of_service" : pm.asset_state;
  const source = { ...state, assets: { [pm.asset_id]: assetState } };
  const step = endCycle(pm, source, event, today);
  if (retired) {
    step.state = stepPm(step.state, {
      type: "asset_state",
      day: step.state.day,
      asset_id: pm.asset_id,
      state: "retired",
    }).state;
  }
  await persist(tx, pm, step, order);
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
  const source = { ...state, assets: { [pm.asset_id]: pm.asset_state } };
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
      JOIN asset a ON a.id=p.asset_id AND a.site_id=p.site_id AND a.deleted_at IS NULL
      WHERE p.deleted_at IS NULL AND a.state <> 'retired'
        AND (p.next_check_on <= ($1::timestamptz AT TIME ZONE s.time_zone)::date
          OR (p.schedule IS NULL AND p.switched_off))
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
      if (!state) {
        const initial = startSchedule(pm, day);
        const off = stepPm(
          { ...initial.state, open: null },
          {
            type: "switch_off",
            day,
            reason: "import",
          },
        );
        await persist(tx, pm, off, null);
      } else {
        const schedule = {
          ...state,
          assets: { [pm.asset_id]: pm.asset_state },
        };
        if (schedule.plan.time && !schedule.open)
          schedule.plan = planFor(pm, schedule.plan.time.start_day);
        await persist(tx, pm, stepPm(schedule, { type: "advance", day }), null);
      }
      return true;
    });
    if (changed) processed += 1;
  }
  return processed;
}

export function createPmsService(pool: Pool, now = Date.now) {
  return {
    async list(person: string, site: string) {
      if (!(await readablePmSite(pool, person, site)))
        return { error: "not_found" };
      const rows = await pool.query<PmRow>(
        `${PM_SELECT}
        WHERE p.site_id=$1 AND p.deleted_at IS NULL ORDER BY p.title,p.id`,
        [site],
      );
      return {
        pms: await Promise.all(
          rows.rows.map(async (pm) => {
            const last = await pool.query<Outcome>(
              `SELECT id, cycle_index, due_on::text, ended_on::text, outcome, reason, work_order_id
           FROM pm_cycle_outcome WHERE pm_id=$1 ORDER BY cycle_index DESC LIMIT 1`,
              [pm.id],
            );
            return { ...view(pm), last_outcome: last.rows[0] ?? null };
          }),
        ),
      };
    },

    async detail(person: string, site: string, id: string) {
      if (!(await readablePmSite(pool, person, site)))
        return { error: "not_found" };
      const pm = await readPm(pool, site, id);
      return pm ? detail(pool, pm) : { error: "not_found" };
    },

    async save(person: string, site: string, id: string | null, raw: unknown) {
      return withActor(pool, person, async (tx) => {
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
              ].includes(key),
          )
        )
          return bad("pm");
        if (raw.work_type !== undefined && raw.work_type !== "preventive")
          return bad("work_type");
        if ("tolerance_share" in raw && !mayDo(held, "editSites"))
          return { error: "role_refused" };

        const current = id ? await readPm(tx.client, site, id, true) : null;
        if (id && !current) return { error: "not_found" };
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
        const stored = current
          ? await updateRecord(tx, "pm", current.id, { ...input })
          : await createRecord(tx, "pm", { ...input, site_id: site });
        const pm = await readPm(tx.client, site, stored.id);
        if (!pm) throw new Error("pm_missing_after_save");
        const old = pm.schedule;
        if (
          !pm.switched_off &&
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
        return detail(tx.client, (await readPm(tx.client, site, pm.id)) ?? pm);
      });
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
        return detail(tx.client, pm);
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
