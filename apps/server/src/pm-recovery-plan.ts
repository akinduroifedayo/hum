import { type ActorTx, withActor } from "@hum/db";
import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/server";
import {
  type PlanChanges,
  type PmRecoveryChange,
  type PmRecoveryLoad,
  type PmRecoveryPlace,
  type PmRecoveryPlan,
  type PmRecoveryRefusal,
  type PmRecoveryReview,
  type PmRecoveryReviewRow,
  type PmRecoveryRow,
  type PmRecoverySaved,
  placementProblem,
  planOf,
  planProblem,
  pmPlacementReading,
  pmRecoveryChanged,
  previewPlacement,
  readinessCheckLabels,
  readPmRecoveryConfirm,
  readPmRecoveryReviewRequest,
  type SiteCrew,
  type SiteShift,
  shiftCrewProblem,
  unmetChecks,
  type WorkOrder,
  weekStartOf,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { mayDo } from "./access.ts";
import { pmRecoveryAt } from "./pm-recovery.ts";
import { pmShared } from "./pms.ts";
import { crewsOf, shiftsOf } from "./schedule.ts";
import { leadProblem, REFUSAL_WORDS, workersAmong } from "./week-draft.ts";
import {
  applyWorkOrderCommand,
  applyWorkOrderUpdate,
  refusal,
  workOrdersAt,
} from "./work-orders.ts";

const { readablePmSite } = pmShared;

type Refused = { error: "not_found" | "role_refused" | "bad_request" };
type Refusal = PmRecoveryRefusal & { review: PmRecoveryReview };

const PROBLEM = perLanguage(() => ({
  missing: t("server.week-draft.createWeekDrafts.confirm.rows.reason"),
  notOpen: t("server.pm-recovery-plan.PROBLEM.notOpen"),
  pastApproved: t("server.pm-recovery-plan.PROBLEM.pastApproved"),
  started: t("server.pm-recovery-plan.PROBLEM.started"),
  onHold: t("server.pm-recovery-plan.PROBLEM.onHold"),
}));

interface Facts {
  orders: readonly WorkOrder[];
  open: ReadonlyMap<string, PmRecoveryRow>;
  shifts: readonly SiteShift[];
  crews: readonly SiteCrew[];
  workers: ReadonlySet<string>;
  /** Each locked week's planned work orders, by its Monday. */
  locked: ReadonlyMap<string, ReadonlySet<string>>;
}

async function factsAt(
  db: PoolClient,
  site: string,
  change: PmRecoveryChange,
  now: Date,
): Promise<Facts> {
  const recovery = await pmRecoveryAt(db, site, now);
  const weeks = await db.query<{
    week_start: string;
    entries: { work_order_id: string }[];
  }>(
    `SELECT w.week_start::text AS week_start, b.entries
     FROM planner_week w
     JOIN planner_week_baseline b ON b.id = w.baseline_id AND b.site_id = w.site_id
     WHERE w.site_id = $1 AND w.locked`,
    [site],
  );
  const lead = change.kind === "edit" ? change.lead_id : null;
  return {
    orders: await workOrdersAt(db, site),
    open: new Map(recovery?.rows.map((row) => [row.work_order.id, row])),
    shifts: await shiftsOf(db, site),
    crews: await crewsOf(db, site),
    workers: await workersAmong(db, site, lead ? [lead] : []),
    locked: new Map(
      weeks.rows.map((week) => [
        week.week_start,
        new Set(week.entries.map((entry) => entry.work_order_id)),
      ]),
    ),
  };
}

const placeOf = (change: PmRecoveryChange): PmRecoveryPlace | undefined =>
  change.kind === "edit" ? change.place : undefined;

function fieldsOf(change: PmRecoveryChange): Omit<PlanChanges, "assignee_ids"> {
  if (change.kind === "plan") return {};
  const { lead_id, crew_id, place } = change;
  return {
    ...(lead_id === undefined ? {} : { lead_id }),
    ...(crew_id === undefined ? {} : { crew_id }),
    ...(place && {
      scheduled_day: place.day,
      scheduled_shift_id: place.shift_id,
      scheduled_start_time: place.start_time,
    }),
  };
}

function shownPlan(order: WorkOrder): PmRecoveryPlan {
  const { assignee_ids: _, ...plan } = planOf(order);
  return { status: order.status, ...plan };
}

function planAfter(order: WorkOrder, change: PmRecoveryChange): PmRecoveryPlan {
  const plan = { ...shownPlan(order), ...fieldsOf(change) };
  if (change.kind === "plan") return { ...plan, status: "planned" };
  return change.place && order.status === "planned"
    ? { ...plan, status: "scheduled" }
    : plan;
}

function placeProblem(
  order: WorkOrder,
  crew_id: string | null,
  place: PmRecoveryPlace,
  { shifts, crews, orders }: Facts,
): string | null {
  if (order.status === "in_progress") return PROBLEM.started;
  if (order.status === "on_hold") return PROBLEM.onHold;
  return placementProblem(
    {
      order:
        order.status === "scheduled" ? { ...order, status: "planned" } : order,
      crew_id,
    },
    previewPlacement({
      order,
      day: place.day,
      shiftId: place.shift_id,
      crewId: crew_id,
      shifts,
      crews,
      orders,
    }),
    crews,
  );
}

/** Whether the work still waits for its shift, so its crew must be on it. */
function shiftToCome(order: WorkOrder, shifts: readonly SiteShift[]) {
  return order.status === "planned" || order.status === "scheduled"
    ? (shifts.find((shift) => shift.id === order.scheduled_shift_id) ?? null)
    : null;
}

function problemOf(
  order: WorkOrder,
  change: PmRecoveryChange,
  facts: Facts,
): string | null {
  if (!facts.open.has(order.id)) return PROBLEM.notOpen;
  if (change.kind === "plan")
    return order.status === "approved" ? null : PROBLEM.pastApproved;
  const after = planAfter(order, change);
  const placed = change.place
    ? placeProblem(order, after.crew_id, change.place, facts)
    : after.crew_id === order.crew_id
      ? null
      : shiftCrewProblem(
          after.crew_id,
          shiftToCome(order, facts.shifts),
          facts.crews,
        );
  if (placed) return placed;
  const lead = leadProblem(change.lead_id, order, facts.workers);
  if (lead) return lead;
  const whole = { ...planOf(order), ...fieldsOf(change) };
  return planProblem(whole, order.status) === "needs_schedule"
    ? (REFUSAL_WORDS.work_order_needs_schedule ?? null)
    : null;
}

/** A warning only: late work may be placed, and it still counts as late. */
function pastWindow(
  row: PmRecoveryRow | undefined,
  place: PmRecoveryPlace | undefined,
): boolean {
  if (!row || !place) return false;
  const { window } = row;
  if (window.kind === "meter") return row.status === "late";
  const days = {
    kind: "days" as const,
    from: window.from,
    through: window.through,
    forecast: false,
    opened: false,
  };
  return pmPlacementReading({ window: days }, place.day) === "late";
}

/** The fields `hum_planner_week_change` records when they change in a locked week. */
const WEEK_FIELDS = [
  "scheduled_day",
  "scheduled_shift_id",
  "crew_id",
  "lead_id",
] as const;

function touchesLockedWeek(
  before: PmRecoveryPlan,
  after: PmRecoveryPlan,
  locked: Facts["locked"],
): boolean {
  return (
    WEEK_FIELDS.some((field) => before[field] !== after[field]) &&
    [before.scheduled_day, after.scheduled_day].some(
      (day) => day !== null && locked.has(weekStartOf(day)),
    )
  );
}

function reviewRow(
  id: string,
  change: PmRecoveryChange,
  facts: Facts,
): PmRecoveryReviewRow {
  const order = facts.orders.find((o) => o.id === id);
  const refused = {
    after: null,
    after_window: false,
    outside_baseline: false,
    needs_reason: false,
    unmet: [],
  };
  if (!order)
    return {
      ...refused,
      work_order: { id, number: null, title: null, version: 0 },
      before: null,
      problem: PROBLEM.missing,
    };
  const work_order = {
    id,
    number: order.code,
    title: order.title,
    version: order.version,
  };
  const before = shownPlan(order);
  const problem = problemOf(order, change, facts);
  if (problem) return { ...refused, work_order, before, problem };
  const after = planAfter(order, change);
  const place = placeOf(change);
  const baseline = place && facts.locked.get(weekStartOf(place.day));
  return {
    work_order,
    before,
    after,
    problem: null,
    after_window: pastWindow(facts.open.get(id), place),
    outside_baseline: baseline !== undefined && !baseline.has(id),
    needs_reason: touchesLockedWeek(before, after, facts.locked),
    unmet: place
      ? unmetChecks(order.readiness).map((check) => readinessCheckLabels[check])
      : [],
  };
}

function loadsOf(
  rows: readonly PmRecoveryReviewRow[],
  place: PmRecoveryPlace | undefined,
  { orders, shifts, crews }: Facts,
): PmRecoveryLoad[] {
  if (!place) return [];
  const byCrew = new Map<string | null, WorkOrder[]>();
  for (const { work_order, after } of rows) {
    const order = orders.find((o) => o.id === work_order.id);
    if (!order || !after) continue;
    byCrew.set(after.crew_id, [...(byCrew.get(after.crew_id) ?? []), order]);
  }
  return [...byCrew].flatMap(([crew_id, [first, ...rest]]) => {
    if (!first) return [];
    const preview = previewPlacement({
      order: [first, ...rest],
      day: place.day,
      shiftId: place.shift_id,
      crewId: crew_id,
      shifts,
      crews,
      orders,
    });
    return preview.ok
      ? [
          {
            day: place.day,
            shift_id: place.shift_id,
            crew_id,
            before: preview.beforePlanned,
            after: preview.afterPlanned,
            available: preview.availableHours,
          },
        ]
      : [];
  });
}

async function evaluate(
  db: PoolClient,
  site: string,
  ids: readonly string[],
  change: PmRecoveryChange,
  now: Date,
): Promise<PmRecoveryReview> {
  const facts = await factsAt(db, site, change, now);
  const rows = ids.map((id) => reviewRow(id, change, facts));
  return { rows, loads: loadsOf(rows, placeOf(change), facts) };
}

async function plannerRefusal(
  db: PoolClient,
  person: string,
  site: string,
): Promise<Refused | null> {
  const held = await readablePmSite(db, person, site);
  if (!held) return { error: "not_found" };
  return mayDo(held, "planWorkOrders") ? null : { error: "role_refused" };
}

/** What the change would do to each work order. Nothing is written. */
export async function reviewPmRecovery(
  pool: Pool,
  person: string,
  site: string,
  body: unknown,
  now: Date,
): Promise<PmRecoveryReview | Refused> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const refused = await plannerRefusal(client, person, site);
    if (refused) return refused;
    const request = readPmRecoveryReviewRequest(body);
    if (!request) return { error: "bad_request" };
    return await evaluate(
      client,
      site,
      request.work_order_ids,
      request.change,
      now,
    );
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}

class RowRefused extends Error {
  readonly id: string;
  readonly code: string;
  constructor(id: string, code: string) {
    super(code);
    this.id = id;
    this.code = code;
  }
}

/** Holds the work orders, then their weeks, so neither changes before the save. */
async function holdStill(
  tx: ActorTx,
  site: string,
  ids: readonly string[],
  place: PmRecoveryPlace | undefined,
) {
  const held = await tx.client.query<{ day: string | null }>(
    `SELECT scheduled_day::text AS day FROM work_order
     WHERE site_id = $1 AND id = ANY($2::uuid[])
     ORDER BY id FOR NO KEY UPDATE`,
    [site, ids],
  );
  const days = [...held.rows.map((row) => row.day), place?.day ?? null];
  const weeks = days.flatMap((day) => (day === null ? [] : [weekStartOf(day)]));
  for (const week of [...new Set(weeks)].sort())
    await tx.client.query(
      "SELECT pg_advisory_xact_lock_shared(hum_planner_week_key($1, $2))",
      [site, week],
    );
}

async function saveRow(
  tx: ActorTx,
  person: string,
  site: string,
  row: PmRecoveryReviewRow,
  change: PmRecoveryChange,
  reason: string | null,
) {
  const { id } = row.work_order;
  const command = (move: "plan" | "schedule") =>
    applyWorkOrderCommand(
      tx,
      person,
      id,
      move === "plan"
        ? { kind: "plan", from: "approved" }
        : { kind: "schedule", from: "planned" },
      site,
    );
  try {
    if (change.kind === "plan") {
      const planned = await command("plan");
      if ("error" in planned) throw new RowRefused(id, planned.error);
      return;
    }
    const saved = await applyWorkOrderUpdate(
      tx,
      person,
      id,
      fieldsOf(change),
      row.needs_reason && reason ? reason : undefined,
    );
    if ("error" in saved) throw new RowRefused(id, saved.error);
    if (row.before?.status === "planned" && change.place) {
      const scheduled = await command("schedule");
      if ("error" in scheduled) throw new RowRefused(id, scheduled.error);
    }
    await tx.client.query("SELECT set_config('hum.reason', '', true)");
  } catch (err) {
    const refused = refusal(err);
    throw refused ? new RowRefused(id, refused.error) : err;
  }
}

/**
 * Saves the reviewed change to every work order, or to none: the same checks
 * run again on the work orders held still, and each must be the version the
 * Planner saw.
 */
export async function confirmPmRecovery(
  pool: Pool,
  person: string,
  site: string,
  body: unknown,
  now: Date,
): Promise<PmRecoverySaved | Refusal | Refused> {
  const request = readPmRecoveryConfirm(body);
  const ids = request?.orders.map((order) => order.work_order_id) ?? [];
  try {
    return await withActor(pool, person, async (tx) => {
      const refused = await plannerRefusal(tx.client, person, site);
      if (refused) return refused;
      if (!request) return { error: "bad_request" as const };
      const { change, reason } = request;
      await holdStill(tx, site, ids, placeOf(change));
      const since = await plannerRefusal(tx.client, person, site);
      if (since) return since;
      const review = await evaluate(tx.client, site, ids, change, now);
      const stale = request.orders
        .filter(({ work_order_id, version }) =>
          review.rows.some(
            ({ work_order }) =>
              work_order.id === work_order_id && work_order.version !== version,
          ),
        )
        .map((order) => order.work_order_id);
      if (review.rows.some((row) => row.problem !== null))
        return { error: "recovery_invalid", stale, review };
      if (stale.length > 0) return { error: "recovery_changed", stale, review };
      if (!reason && review.rows.some((row) => row.needs_reason))
        return { error: "reason_required", stale, review };
      const changed = review.rows.filter(pmRecoveryChanged);
      for (const row of changed)
        await saveRow(tx, person, site, row, change, reason);
      return { saved: changed.length };
    });
  } catch (err) {
    if (!(err instanceof RowRefused) || !request) throw err;
    if (err.code === "role_refused") return { error: "role_refused" };
    const review = await reviewPmRecovery(
      pool,
      person,
      site,
      { work_order_ids: ids, change: request.change },
      now,
    );
    if ("error" in review) return review;
    const problem =
      REFUSAL_WORDS[err.code] ??
      t("server.week-draft.createWeekDrafts.confirm.refuse.reason");
    return {
      error: "recovery_invalid",
      stale: [],
      review: {
        ...review,
        rows: review.rows.map((row) =>
          row.work_order.id === err.id ? { ...row, after: null, problem } : row,
        ),
      },
    };
  }
}
