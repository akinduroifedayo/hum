import { withActor } from "@hum/db";
import { addDays, type CrewShift, localClock, shiftOnAt } from "@hum/session";
import type { Pool } from "pg";
import { emitEvent } from "./events.ts";
import { crewsAt } from "./push-rules.ts";

/**
 * "My work is due today, or overdue" (#413, Notifications rule 3): the
 * lead gets it in their inbox, with one push at the start of their shift.
 *
 * A work order's due date is its scheduled day (Compass ruling, no new
 * column): due today is scheduled for the shift's day, overdue is scheduled
 * before it and not done (complete, closed and cancelled never count).
 *
 * Every minute the sweep looks, per site and lead, for the shift stretch
 * the lead is in now: the shifts of their crews at the site, or, for a lead
 * in no crew there, the shifts their due work is scheduled on (each
 * scheduled work order names one, and rule 5 gives a person in no crew no
 * shift-based quiet hours, so the work's own shift is the only start there
 * is). Overlapping or back-to-back shifts are one stretch, so a second crew
 * starting mid-shift doesn't push again. Off shift, nothing happens until
 * the next start.
 *
 * At a stretch's start (within `SHIFT_START_WINDOW_MS` of it, by the
 * site's schedule) it writes one `work_due` event per due work order,
 * dated at the start; the dispatcher makes one inbox row each, and the
 * inbox shows only an order's latest. Only the first, the most overdue,
 * may push and email (`payload.push`, with `payload.more` counting the
 * rest); the others are inbox only, and so is work that falls due later in
 * the stretch or is first found after the window, dated when found (rule 6). The push still
 * follows the lead's choice and quiet hours (rules 4–5) in the dispatcher.
 *
 * Never twice, across restarts and server processes, comes from the event
 * list itself: each event names its stretch (`payload.shift_start`), the
 * sweep skips records already told for it, and one lock per site and lead
 * makes concurrent sweeps take turns. No new table.
 */

export const SYSTEM_DUE_WORK = "system:due-work";

/** A local time at a site: `YYYY-MM-DD HH:MM`, which sorts as time does. */
type LocalStamp = string;

interface DueRow {
  id: string;
  site_id: string;
  time_zone: string;
  lead_id: string;
  day: string;
  shift_id: string | null;
}

/**
 * How long after a stretch's start the sweep still counts as the shift
 * start: the sweep runs every minute, and this covers a short restart.
 */
export const SHIFT_START_WINDOW_MS = 15 * 60 * 1000;
/** How far back overlapping shifts are followed to find a stretch's start. */
const STRETCH_STEPS = 14;
/** The longest a stretch is assumed to have run, for finding its events. */
const STRETCH_LOOKBACK_MS = (STRETCH_STEPS + 1) * 24 * 60 * 60 * 1000;

function minuteBefore(stamp: LocalStamp): { day: string; clock: string } {
  const [day, clock] = stamp.split(" ") as [string, string];
  if (clock === "00:00") return { day: addDays(day, -1), clock: "23:59" };
  const [h, m] = clock.split(":").map(Number) as [number, number];
  const total = h * 60 + m - 1;
  const hh = String(Math.floor(total / 60)).padStart(2, "0");
  const mm = String(total % 60).padStart(2, "0");
  return { day, clock: `${hh}:${mm}` };
}

/** When the run of `shift` that is on at `day` `clock` began; null when it is off. */
function startOfRun(
  shift: CrewShift,
  day: string,
  clock: string,
): LocalStamp | null {
  if (!shiftOnAt(shift, day, clock)) return null;
  const { start_time: start, end_time: end } = shift;
  // Start equal to end is on all day (`shiftOnAt`).
  if (start === end) return `${day} 00:00`;
  if (start < end || clock >= start) return `${day} ${start}`;
  return `${addDays(day, -1)} ${start}`;
}

function earliestStart(
  shifts: readonly CrewShift[],
  day: string,
  clock: string,
): LocalStamp | null {
  let first: LocalStamp | null = null;
  for (const shift of shifts) {
    const start = startOfRun(shift, day, clock);
    if (start && (!first || start < first)) first = start;
  }
  return first;
}

/**
 * The start of the stretch of `shifts` that is on at `now` in `timeZone`:
 * the earliest start of the shifts on now, followed back through any shift
 * that was already on a minute before. Null when none is on.
 */
export function stretchStart(
  shifts: readonly CrewShift[],
  now: Date,
  timeZone: string,
): LocalStamp | null {
  const { day, clock } = localClock(now, timeZone);
  let start = earliestStart(shifts, day, clock);
  for (let step = 0; start && step < STRETCH_STEPS; step++) {
    const before = minuteBefore(start);
    const earlier = earliestStart(shifts, before.day, before.clock);
    if (!earlier || earlier >= start) break;
    start = earlier;
  }
  return start;
}

async function scheduledShifts(
  pool: Pool,
  siteId: string,
  ids: readonly string[],
): Promise<CrewShift[]> {
  if (ids.length === 0) return [];
  const res = await pool.query<CrewShift>(
    `SELECT start_time, end_time, rotation_kind, days_of_week, cycle_pattern,
            effective_on::text AS effective_on
     FROM site_shift WHERE site_id = $1 AND id = ANY($2::uuid[]) AND deleted_at IS NULL`,
    [siteId, ids],
  );
  return res.rows;
}

/** The shifts that start a lead's day at a site: their crews', else their due work's. */
async function leadShifts(
  pool: Pool,
  siteId: string,
  leadId: string,
  rows: readonly DueRow[],
): Promise<CrewShift[]> {
  const crews = await crewsAt(pool, siteId, [leadId]);
  const own = (crews.byPerson.get(leadId) ?? []).flatMap((c) =>
    c.shift ? [c.shift] : [],
  );
  if (own.length > 0) return own;
  const ids = [
    ...new Set(rows.flatMap((r) => (r.shift_id ? [r.shift_id] : []))),
  ];
  return scheduledShifts(pool, siteId, ids);
}

/** Tells one lead at one site of their due work for the stretch starting `start`. */
async function tellLead(
  pool: Pool,
  rows: readonly DueRow[],
  start: LocalStamp,
  now: Date,
): Promise<number> {
  const first = rows[0] as DueRow;
  const startDay = start.slice(0, 10);
  const due = rows.filter((r) => r.day <= startDay);
  if (due.length === 0) return 0;
  return withActor(pool, SYSTEM_DUE_WORK, async (tx) => {
    await tx.client.query("SELECT set_config('hum.source', 'hum', true)");
    // One sweep at a time per site and lead, across server processes.
    await tx.client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('work_due:' || $1 || ':' || $2, 0))",
      [first.site_id, first.lead_id],
    );
    const told = await tx.client.query<{ record_id: string }>(
      `SELECT record_id FROM hum_event
       WHERE kind = 'work_due' AND site_id = $1
         AND payload->>'lead_id' = $2 AND payload->>'shift_start' = $3
         AND created_at >= $4::timestamptz - ($5 * interval '1 millisecond')`,
      [first.site_id, first.lead_id, start, now, STRETCH_LOOKBACK_MS],
    );
    const done = new Set(told.rows.map((r) => r.record_id));
    const fresh = due.filter((r) => !done.has(r.id));
    // The shift start's batch, written in the first minutes after the
    // start by the site's schedule, carries the stretch's one push and email
    // and is dated at the start (`Hum · 06:00`). Anything later, including a
    // first order due only after an empty start, is inbox only and dated
    // when the sweep finds it.
    const startAt =
      (
        await tx.client.query<{ at: Date }>(
          "SELECT ($1::timestamp AT TIME ZONE $2) AS at",
          [start, first.time_zone],
        )
      ).rows[0]?.at ?? now;
    const mayPush =
      told.rows.length === 0 &&
      now.getTime() - startAt.getTime() < SHIFT_START_WINDOW_MS;
    const at = mayPush ? startAt : now;
    for (const [i, row] of fresh.entries()) {
      const push = mayPush && i === 0;
      await emitEvent(tx, {
        kind: "work_due",
        siteId: row.site_id,
        recordId: row.id,
        at,
        payload: {
          lead_id: row.lead_id,
          shift_start: start,
          due: row.day < startDay ? "overdue" : "today",
          push,
          ...(push && fresh.length > 1 ? { more: fresh.length - 1 } : {}),
        },
      });
    }
    return fresh.length;
  });
}

/**
 * Writes the `work_due` events for every lead whose shift stretch has
 * started with work due or overdue. Returns how many it wrote.
 */
export async function sweepDueWork(pool: Pool, now: Date): Promise<number> {
  // Most overdue first, then priority: the pushed row is the most pressing.
  const res = await pool.query<DueRow>(
    `SELECT w.id, w.site_id, s.time_zone, w.lead_id::text AS lead_id,
            w.scheduled_day::text AS day, w.scheduled_shift_id AS shift_id
     FROM work_order w
     JOIN site s ON s.id = w.site_id AND s.deleted_at IS NULL
     JOIN person p ON p.id = w.lead_id AND p.deleted_at IS NULL AND p.access_ended_at IS NULL
     WHERE w.deleted_at IS NULL AND w.lead_id IS NOT NULL
       AND w.status NOT IN ('complete', 'closed', 'cancelled')
       AND w.scheduled_day IS NOT NULL
       AND w.scheduled_day <= ($1::timestamptz AT TIME ZONE s.time_zone)::date
     ORDER BY w.site_id, w.lead_id, w.scheduled_day, w.priority, w.code, w.id`,
    [now],
  );
  const groups = new Map<string, DueRow[]>();
  for (const row of res.rows) {
    const key = `${row.site_id}:${row.lead_id}`;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  let written = 0;
  for (const rows of groups.values()) {
    const first = rows[0] as DueRow;
    const shifts = await leadShifts(pool, first.site_id, first.lead_id, rows);
    const start = stretchStart(shifts, now, first.time_zone);
    if (!start) continue;
    written += await tellLead(pool, rows, start, now);
  }
  return written;
}
