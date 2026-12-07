import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import {
  type NumberedBaseline,
  type PlannerWeekLock,
  plannerWeekLockOf,
  siteWeekBounds,
  type WeekBaseline,
  type WeekLockEvent,
  type WeekReport,
  type WeekReportInput,
  type WeekScheduleChange,
  weekBaselineOf,
  weekHistory,
  weekLockEventOf,
  weekScheduleChangeOf,
  workOrderEventOf,
  workOrderHoldOf,
  workOrderTimeOf,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  mayDo,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";

/**
 * Locked weeks (#175; WO rules 17 and 18). Everyone who reads the site's
 * records reads a week; only the Planner locks and unlocks it, online only.
 * Locking keeps a new baseline; plan changes stay allowed and the database
 * records each one that touches a locked week.
 */
export interface WeekView {
  week: PlannerWeekLock | null;
  /** The latest baseline, the first of `baselines`. */
  baseline: WeekBaseline | null;
  /** Newest first. */
  changes: WeekScheduleChange[];
  /** The latest baseline's report. */
  report: WeekReport | null;
  /** Every baseline, numbered in lock order, newest first, each with its report. */
  baselines: NumberedBaseline[];
  /** Every lock and unlock, newest first. */
  events: WeekLockEvent[];
}

export type WeekLockError = {
  error: "not_found" | "role_refused" | "bad_request" | "reason_required";
};

export interface WeekLockService {
  week(
    personId: string,
    siteId: string,
    weekStart: string,
  ): Promise<WeekView | WeekLockError>;
  lockWeek(
    personId: string,
    siteId: string,
    weekStart: string,
  ): Promise<WeekView | WeekLockError>;
  unlockWeek(
    personId: string,
    siteId: string,
    weekStart: string,
    reason: string,
  ): Promise<WeekView | WeekLockError>;
}

type Db = Pool | PoolClient;

async function siteRoles(
  db: Db,
  personId: string,
  siteId: string,
): Promise<HeldRoles | null> {
  const res = await db.query(
    `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  if (res.rowCount === 0) return null;
  const held = await rolesAt(db, personId, siteId);
  return mayDo(held, "readSiteRecords") ? held : null;
}

const WEEK_COLUMNS = "w.*, w.week_start::text AS week_start";

/**
 * The week, its baselines, its changes and lock events, and a report
 * against each baseline. The reports read every work order that could
 * count: any baseline's, those scheduled in the week, and those moved into
 * a status or started near it.
 */
async function readWeek(
  db: Db,
  siteId: string,
  weekStart: string,
): Promise<WeekView> {
  const week = plannerWeekLockOf(
    (
      await db.query(
        `SELECT ${WEEK_COLUMNS} FROM planner_week w
         WHERE w.site_id = $1 AND w.week_start = $2`,
        [siteId, weekStart],
      )
    ).rows[0],
  );
  const baselines = (
    await db.query(
      `SELECT b.*, b.week_start::text AS week_start
       FROM planner_week_baseline b WHERE b.site_id = $1 AND b.week_start = $2`,
      [siteId, weekStart],
    )
  ).rows
    .map(weekBaselineOf)
    .filter((b): b is WeekBaseline => b !== null);
  const changes = (
    await db.query(
      `SELECT c.*, c.week_start::text AS week_start, c.from_day::text AS from_day,
              c.to_day::text AS to_day
       FROM planner_week_change c WHERE c.site_id = $1 AND c.week_start = $2
       ORDER BY c.created_at DESC, c.sync_seq DESC`,
      [siteId, weekStart],
    )
  ).rows
    .map(weekScheduleChangeOf)
    .filter((c): c is WeekScheduleChange => c !== null);
  const lockEvents = (
    await db.query(
      `SELECT e.*, e.week_start::text AS week_start
       FROM planner_week_event e WHERE e.site_id = $1 AND e.week_start = $2
       ORDER BY e.created_at DESC, e.sync_seq DESC`,
      [siteId, weekStart],
    )
  ).rows
    .map(weekLockEventOf)
    .filter((e): e is WeekLockEvent => e !== null);
  if (baselines.length === 0)
    return {
      week,
      baseline: null,
      changes,
      report: null,
      baselines: [],
      events: lockEvents,
    };

  // Two days either side of the week cover every time zone; weekReport
  // keeps only the site's own seven days.
  const planned = [
    ...new Set(baselines.flatMap((b) => b.entries.map((e) => e.work_order_id))),
  ];
  const events = await db.query(
    `SELECT e.* FROM work_order_event e
     WHERE e.site_id = $1
       AND ((e.work_order_id = ANY ($3::uuid[]) AND e.to_status IN ('complete', 'closed'))
         OR (e.to_status = 'in_progress'
             AND least(coalesce(e.made_at, e.created_at), e.created_at)
                 BETWEEN $2::date - 2 AND $2::date + 9))`,
    [siteId, weekStart, planned],
  );
  const site = await db.query<{ time_zone: string }>(
    "SELECT time_zone FROM site WHERE id = $1",
    [siteId],
  );
  const timeZone = site.rows[0]?.time_zone ?? "UTC";
  const { start, end } = siteWeekBounds(weekStart, timeZone);
  // Read manual overlaps and the timer history only for a person/order pair
  // with a start in the week or a stop that can close a crossing interval.
  const times = (
    await db.query(
      `WITH timer_candidates AS (
         SELECT DISTINCT t.work_order_id, t.person_id
         FROM work_order_time t
         WHERE t.site_id = $1
           AND (
             (t.kind = 'start'
               AND least(t.started_at, t.created_at) >= $2
               AND least(t.started_at, t.created_at) < $3)
             OR (t.kind = 'stop' AND t.ended_at > $2 AND EXISTS (
               SELECT 1 FROM work_order_time started
               WHERE started.work_order_id = t.work_order_id
                 AND started.person_id = t.person_id
                 AND started.kind = 'start'
                 AND started.started_at < $3
             ))
           )
       )
       SELECT t.* FROM timer_candidates c
       JOIN work_order_time t USING (work_order_id, person_id)
       WHERE t.kind IN ('start', 'stop')
       UNION ALL
       SELECT t.* FROM work_order_time t
       WHERE t.site_id = $1 AND t.kind = 'manual'
         AND t.ended_at > $2 AND t.started_at < $3
       ORDER BY created_at, id`,
      [siteId, start, end],
    )
  ).rows
    .map(workOrderTimeOf)
    .filter((entry) => entry !== null);
  const timed = [...new Set(times.map((entry) => entry.work_order_id))];
  const holds = timed.length
    ? (
        await db.query(
          "SELECT * FROM work_order_hold WHERE work_order_id = ANY ($1::uuid[])",
          [timed],
        )
      ).rows
        .map(workOrderHoldOf)
        .filter((hold) => hold !== null)
    : [];
  const moved = events.rows.map((e) => e.work_order_id as string);
  const orders = await db.query<{
    id: string;
    status: string;
    scheduled_day: string | null;
  }>(
    `SELECT w.id, w.status, w.scheduled_day::text AS scheduled_day
     FROM work_order w
     WHERE w.site_id = $1
       AND (w.scheduled_day BETWEEN $2::date AND $2::date + 6 OR w.id = ANY ($3::uuid[]))`,
    [siteId, weekStart, [...new Set([...planned, ...moved, ...timed])]],
  );
  const history = weekHistory({
    baselines,
    events: lockEvents,
    changes,
    report: {
      weekStart,
      timeZone,
      orders: orders.rows as WeekReportInput["orders"],
      events: events.rows.map(workOrderEventOf).filter((e) => e !== null),
      times,
      holds,
    },
  });
  const latest = history.baselines[0];
  return {
    week,
    baseline: latest?.baseline ?? null,
    changes,
    report: latest?.report ?? null,
    baselines: history.baselines,
    events: lockEvents,
  };
}

export function createWeekLockService({
  pool,
}: {
  pool: Pool;
}): WeekLockService {
  /**
   * A lock or unlock: the Planner's alone, under the week's lock, which
   * every plan change in the week also takes (shared). `fn` reads the week
   * row locked and writes only what changes.
   */
  async function write(
    personId: string,
    siteId: string,
    weekStart: string,
    fn: (tx: ActorTx, week: PlannerWeekLock | null) => Promise<void>,
  ): Promise<WeekView | WeekLockError> {
    const held = await siteRoles(pool, personId, siteId);
    if (!held) return { error: "not_found" };
    if (!mayDo(held, "lockWeek")) return { error: "role_refused" };
    return withActor(pool, personId, async (tx) => {
      await actAs(tx, held, "lockWeek");
      await tx.client.query(
        "SELECT pg_advisory_xact_lock(hum_planner_week_key($1, $2))",
        [siteId, weekStart],
      );
      const found = await tx.client.query(
        `SELECT ${WEEK_COLUMNS} FROM planner_week w
         WHERE w.site_id = $1 AND w.week_start = $2 FOR UPDATE`,
        [siteId, weekStart],
      );
      await fn(tx, plannerWeekLockOf(found.rows[0]));
      return readWeek(tx.client, siteId, weekStart);
    });
  }

  return {
    async week(personId, siteId, weekStart) {
      if (!(await siteRoles(pool, personId, siteId)))
        return { error: "not_found" };
      return readWeek(pool, siteId, weekStart);
    },

    lockWeek(personId, siteId, weekStart) {
      return write(personId, siteId, weekStart, async (tx, week) => {
        if (week?.locked) return;
        const baseline = await tx.client.query<{ id: string }>(
          `INSERT INTO planner_week_baseline (site_id, week_start)
           VALUES ($1, $2) RETURNING id`,
          [siteId, weekStart],
        );
        const baselineId = baseline.rows[0]?.id;
        if (week)
          await updateRecord(tx, "planner_week", week.id, {
            locked: true,
            baseline_id: baselineId,
          });
        else
          await createRecord(tx, "planner_week", {
            site_id: siteId,
            week_start: weekStart,
            locked: true,
            baseline_id: baselineId,
          });
      });
    },

    unlockWeek(personId, siteId, weekStart, reason) {
      return write(personId, siteId, weekStart, async (tx, week) => {
        if (!week?.locked) return;
        await updateRecord(tx, "planner_week", week.id, {
          locked: false,
          unlock_reason: reason,
        });
      });
    },
  };
}
