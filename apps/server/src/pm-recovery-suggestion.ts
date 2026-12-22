import { withActor } from "@hum/db";
import { t } from "@hum/i18n/server";
import {
  type CriticalityLevel,
  criticalityLevel,
  criticalityOf,
  isBacklogOrder,
  moveReasonProblem,
  type PmRecoverySuggestion,
  pmRecoveryPlan,
  pmRecoveryRows,
  type RecoveryPlanInput,
  type RecoveryProblem,
  recoveryNeedsReason,
  recoveryPlacementProblems,
  siteClock,
  siteToday,
  weekPmHoldText,
  weekStartOf,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { mayDo } from "./access.ts";
import { openJobs } from "./pm-recovery.ts";
import { pmShared } from "./pms.ts";
import { crewsOf, shiftsOf } from "./schedule.ts";
import {
  type ConfirmPlacement,
  DraftRefused,
  type DraftRowRefusal,
  readDraftConfirm,
  schedulePlacements,
} from "./week-draft.ts";
import { weekPmsAt } from "./week-pms.ts";
import { workOrdersAt } from "./work-orders.ts";

const { readablePmSite } = pmShared;

type Refused = { error: "not_found" } | { error: "role_refused" };

export type RecoveryConfirmation =
  | { scheduled: number; left_in_backlog: number }
  /** `recovery_taken`: work moved or a slot filled since the plan. */
  | { error: "draft_invalid" | "recovery_taken"; rows: DraftRowRefusal[] }
  /** The plan touches a week that is locked now, and no reason came with it. */
  | { error: "reason_required" }
  | Refused;

export interface RecoveryConfirm {
  placements: ConfirmPlacement[];
  reason: string | null;
}

/** The confirm body, with a blank or absent reason read as none. */
export function readRecoveryConfirm(body: unknown): RecoveryConfirm | null {
  const placements = readDraftConfirm(body);
  if (!placements) return null;
  const { reason = null } = body as { reason?: unknown };
  if (reason === null) return { placements, reason };
  if (typeof reason !== "string" || moveReasonProblem(reason) === "too_long")
    return null;
  return { placements, reason: reason.trim() || null };
}

async function lockedWeeksAt(db: PoolClient, site: string): Promise<string[]> {
  const { rows } = await db.query<{ week_start: string }>(
    `SELECT week_start::text AS week_start FROM planner_week
     WHERE site_id = $1 AND locked ORDER BY week_start`,
    [site],
  );
  return rows.map((row) => row.week_start);
}

/**
 * Holds the work orders, then every week they leave or enter in date order,
 * as an ordinary placement does. The plan's own week is held alone, so
 * everything read after this is what is saved.
 */
async function lockRecoveryOrdersThenWeeks(
  db: PoolClient,
  site: string,
  weekStart: string,
  ids: readonly string[],
) {
  const held = await db.query<{ day: string | null }>(
    `SELECT scheduled_day::text AS day FROM work_order
     WHERE site_id = $1 AND id = ANY($2::uuid[])
     ORDER BY id FOR NO KEY UPDATE`,
    [site, ids],
  );
  const left = held.rows.flatMap(({ day }) => (day ? [weekStartOf(day)] : []));
  for (const week of [...new Set([weekStart, ...left])].sort())
    await db.query(
      week === weekStart
        ? "SELECT pg_advisory_xact_lock(hum_planner_week_key($1, $2))"
        : "SELECT pg_advisory_xact_lock_shared(hum_planner_week_key($1, $2))",
      [site, week],
    );
}

async function criticalityAt(
  db: PoolClient,
  site: string,
): Promise<Map<string, CriticalityLevel>> {
  const { rows } = await db.query<{ id: string; criticality: unknown }>(
    `SELECT id, criticality FROM asset
     WHERE site_id = $1 AND deleted_at IS NULL AND criticality IS NOT NULL`,
    [site],
  );
  return new Map(
    rows.flatMap(({ id, criticality }) => {
      const level = criticalityLevel(criticalityOf(criticality));
      return level ? [[id, level] as const] : [];
    }),
  );
}

async function planInputAt(
  db: PoolClient,
  site: string,
  weekStart: string,
  now: Date,
): Promise<RecoveryPlanInput | null> {
  const found = await db.query<{ time_zone: string }>(
    "SELECT time_zone FROM site WHERE id = $1 AND deleted_at IS NULL",
    [site],
  );
  const zone = found.rows[0]?.time_zone;
  if (!zone) return null;
  const today = siteToday(now, zone);
  const orders = await workOrdersAt(db, site);
  return {
    weekStart,
    now: { today, time: siteClock(now, zone) },
    timeZone: zone,
    recovery: pmRecoveryRows(await openJobs(db, site, now), today),
    orders,
    pms: await weekPmsAt(db, site, weekStart, orders, now),
    shifts: await shiftsOf(db, site),
    crews: await crewsOf(db, site),
    criticality: await criticalityAt(db, site),
  };
}

function problemText(problem: RecoveryProblem): string {
  switch (problem.kind) {
    case "held":
      return weekPmHoldText(problem.reason);
    case "taken":
      return t("server.pm-recovery-plan.taken");
    case "not_open":
      return t("server.pm-recovery-plan.notOpen");
  }
}

export async function readPmRecoverySuggestion(
  pool: Pool,
  person: string,
  site: string,
  weekStart: string,
  now: Date,
): Promise<PmRecoverySuggestion | { error: "not_found" }> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const held = await readablePmSite(client, person, site);
    const input = held && (await planInputAt(client, site, weekStart, now));
    if (!held || !input) return { error: "not_found" };
    return {
      week_start: weekStart,
      today: input.now.today,
      can_apply: mayDo(held, "planWorkOrders"),
      locked_weeks: await lockedWeeksAt(client, site),
      jobs: pmRecoveryPlan(input),
    };
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}

/**
 * Schedules a reviewed recovery plan, or none of it. Unlike Draft week, each
 * placement must still finish on time and fit with the rest of the batch, and
 * one that changes a locked week's plan needs the Planner's reason.
 */
export async function confirmPmRecoverySuggestion(
  pool: Pool,
  person: string,
  site: string,
  weekStart: string,
  { placements, reason }: RecoveryConfirm,
  now: () => number,
): Promise<RecoveryConfirmation> {
  try {
    return await withActor(pool, person, async (tx) => {
      const db = tx.client;
      const refused = async (): Promise<Refused | null> => {
        const held = await readablePmSite(db, person, site);
        if (!held) return { error: "not_found" };
        return mayDo(held, "planWorkOrders") ? null : { error: "role_refused" };
      };
      const before = await refused();
      if (before) return before;
      await lockRecoveryOrdersThenWeeks(
        db,
        site,
        weekStart,
        placements.map((p) => p.work_order_id),
      );
      const since = await refused();
      if (since) return since;
      const input = await planInputAt(db, site, weekStart, new Date(now()));
      if (!input) return { error: "not_found" };

      const problems = recoveryPlacementProblems(input, placements);
      if (problems.length > 0)
        return {
          error: problems.some(({ problem }) => problem.kind !== "held")
            ? "recovery_taken"
            : "draft_invalid",
          rows: problems.map(({ work_order_id, problem }) => ({
            work_order_id,
            reason: problemText(problem),
          })),
        };
      const orderOf = new Map(input.orders.map((o) => [o.id, o]));
      const changed = placements.filter(
        (p) => orderOf.get(p.work_order_id)?.version !== p.version,
      );
      if (changed.length > 0)
        return {
          error: "draft_invalid",
          rows: changed.map(({ work_order_id }) => ({
            work_order_id,
            reason: t("server.pm-recovery-plan.changed"),
          })),
        };

      const locked = await lockedWeeksAt(db, site);
      const reasons = new Map<string, string>();
      for (const p of placements) {
        const order = orderOf.get(p.work_order_id);
        if (!order || !recoveryNeedsReason(locked, order, p)) continue;
        if (!reason) return { error: "reason_required" };
        reasons.set(p.work_order_id, reason);
      }

      await schedulePlacements(tx, person, site, placements, reasons);
      return {
        scheduled: placements.length,
        left_in_backlog: (await workOrdersAt(db, site)).filter(isBacklogOrder)
          .length,
      };
    });
  } catch (err) {
    if (err instanceof DraftRefused)
      return { error: "draft_invalid", rows: [err.row] };
    throw err;
  }
}
