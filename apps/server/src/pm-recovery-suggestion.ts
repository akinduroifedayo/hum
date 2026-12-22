import { withActor } from "@hum/db";
import { t } from "@hum/i18n/server";
import {
  type CriticalityLevel,
  criticalityLevel,
  criticalityOf,
  isBacklogOrder,
  type PmRecoverySuggestion,
  pmRecoveryPlan,
  pmRecoveryRows,
  type RecoveryPlanInput,
  type RecoveryProblem,
  recoveryPlacementProblems,
  siteClock,
  siteToday,
  weekPmHoldText,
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
  | Refused;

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
      jobs: pmRecoveryPlan(input),
    };
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}

/**
 * Schedules a reviewed recovery plan, or none of it. Unlike Draft week, each
 * placement must still be on time and fit with the rest of the batch.
 */
export async function confirmPmRecoverySuggestion(
  pool: Pool,
  person: string,
  site: string,
  weekStart: string,
  placements: readonly ConfirmPlacement[],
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
      // The order an ordinary placement takes them: its row, then the week
      // shared. Alone on the week, everything read below is what is saved.
      await db.query(
        `SELECT 1 FROM work_order WHERE site_id = $1 AND id = ANY($2::uuid[])
         ORDER BY id FOR NO KEY UPDATE`,
        [site, placements.map((p) => p.work_order_id)],
      );
      await db.query(
        "SELECT pg_advisory_xact_lock(hum_planner_week_key($1, $2))",
        [site, weekStart],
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
      const versions = new Map(input.orders.map((o) => [o.id, o.version]));
      const changed = placements.filter(
        (p) => versions.get(p.work_order_id) !== p.version,
      );
      if (changed.length > 0)
        return {
          error: "draft_invalid",
          rows: changed.map(({ work_order_id }) => ({
            work_order_id,
            reason: t("server.pm-recovery-plan.changed"),
          })),
        };

      await schedulePlacements(tx, person, site, placements);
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
