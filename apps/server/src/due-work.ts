import { withActor } from "@hum/db";
import { addDays, type CrewShift, localClock } from "@hum/session";
import type { Pool } from "pg";
import { emitEvent } from "./events.ts";
import { crewsAt } from "./push-rules.ts";
import { type Stretch, shiftRun } from "./shift-instants.ts";
import { type Restored, restoredFrom } from "./since-restore.ts";

export { wallInstant } from "./shift-instants.ts";

/**
 * "My work is due today, or overdue" (#413, Notifications rule 3): the
 * lead gets it in their inbox, with one push at the start of their shift.
 *
 * A work order's due date is its scheduled day (Compass ruling, no new
 * column): due today is scheduled for the shift's day, overdue is scheduled
 * before it and not done (complete, closed and cancelled never count).
 *
 * The shift model (#748, Ink's round-4 ruling). A shift's run on a working
 * day D covers the site's wall clock from D `start_time` to `end_time` (on
 * D+1 when the end is not after the start; all of D when they are equal).
 * Each wall-clock stamp is the earliest instant the site's clock reads it or
 * later (`wallInstant`): a start in the spring-forward gap is the jump, a
 * start in the fall-back fold is the first of the two. Runs that overlap or
 * touch are one stretch; the lead is on shift while start <= now < end, by
 * those instants. The lead's shifts are their crews' at the site, or, for a
 * lead in no crew there, the shifts their due work is scheduled on.
 *
 * Every minute the sweep, per site and lead:
 * - on shift, writes one `work_due` event per due work order not yet told
 *   for this stretch. The stretch's start batch, the first the sweep writes
 *   when no completed sweep has run since the start, is dated at the start
 *   and its first, most overdue, event carries the stretch's one push and
 *   email (`payload.push`, `payload.more` counting the rest), however late
 *   in the shift Hum gets to it. Anything else is inbox only, dated when
 *   found (rule 6).
 * - off shift, does the same for the stretch that ended last, inbox only.
 * - for work told as due today that is now overdue, writes an event that
 *   the dispatcher adds to the existing row, which then reads Overdue.
 * Each event names its stretch's end (`payload.shift_end`): after it, the
 * dispatcher and the mailer send nothing for it.
 *
 * After a restore, work already due at that moment writes nothing for the
 * stretch that was the lead's then, unless it has since been reopened or given
 * another lead, day or shift (#1487). The next stretch tells it as usual.
 *
 * Never twice, across restarts and server processes, comes from the event
 * list itself: each event names its stretch (`payload.shift_start`), the
 * sweep skips records already told for it, and one lock per site and lead
 * makes concurrent sweeps take turns. Each site's last completed sweep is
 * one `work_due_sweep` row there, already dispatched. No new table.
 */

export const SYSTEM_DUE_WORK = "system:due-work";

interface DueRow {
  id: string;
  site_id: string;
  time_zone: string;
  lead_id: string;
  day: string;
  shift_id: string | null;
}

/** How many days back and ahead overlapping shifts are followed to find a stretch's start and end. */
const STRETCH_DAYS = 15;

function runsOf(
  shifts: readonly CrewShift[],
  today: string,
  timeZone: string,
): Stretch[] {
  const runs: Stretch[] = [];
  // Ahead as far as back: runs on later days can chain onto today's, and
  // then the stretch already ends with the last of them (#769).
  for (let back = STRETCH_DAYS; back >= -STRETCH_DAYS; back--) {
    const day = addDays(today, -back);
    for (const shift of shifts) {
      const run = shiftRun(shift, day, timeZone);
      if (run) runs.push(run);
    }
  }
  return runs;
}

/**
 * The lead's stretch at `now`: the one they are on, else the one that
 * ended last (within `STRETCH_DAYS`), else none.
 */
export function stretchAt(
  shifts: readonly CrewShift[],
  now: Date,
  timeZone: string,
): { stretch: Stretch; on: boolean } | null {
  const runs = runsOf(shifts, localClock(now, timeZone).day, timeZone).sort(
    (a, b) =>
      a.from.getTime() - b.from.getTime() || (a.start < b.start ? -1 : 1),
  );
  const stretches: Stretch[] = [];
  for (const run of runs) {
    const last = stretches[stretches.length - 1];
    if (last && run.from <= last.to) {
      if (run.to > last.to) last.to = run.to;
    } else stretches.push({ ...run });
  }
  const t = now.getTime();
  const on = stretches.find((s) => s.from.getTime() <= t && t < s.to.getTime());
  if (on) return { stretch: on, on: true };
  const ended = stretches.filter((s) => s.to.getTime() <= t).pop();
  return ended ? { stretch: ended, on: false } : null;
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

const FINISHED = "('complete', 'closed', 'cancelled')";

/** The work orders whose lead, day, shift or reopening is newer than the restore. */
async function plannedSince(
  pool: Pool,
  { entry }: Restored,
  ids: readonly string[],
): Promise<Set<string>> {
  const plan = (value: string) =>
    ["lead_id", "scheduled_day", "scheduled_shift_id"]
      .map((column) => `${value} -> '${column}'`)
      .join(", ");
  const res = await pool.query<{ id: string }>(
    `SELECT DISTINCT record_id AS id FROM audit_entry
     WHERE table_name = 'work_order' AND record_id = ANY($1::uuid[]) AND id > $2
       AND ((${plan("before_value")}) IS DISTINCT FROM (${plan("after_value")})
         OR (before_value ->> 'status' IN ${FINISHED}
             AND after_value ->> 'status' NOT IN ${FINISHED}))`,
    [ids, entry],
  );
  return new Set(res.rows.map((r) => r.id));
}

/** Leaves out what was already due when the restore ran, in the stretch that was the lead's then. */
async function dueSince(
  pool: Pool,
  restored: Restored | null,
  rows: readonly DueRow[],
  shifts: readonly CrewShift[],
  stretch: Stretch,
): Promise<readonly DueRow[]> {
  if (!restored) return rows;
  const { time_zone } = rows[0] as DueRow;
  const then = stretchAt(shifts, restored.at, time_zone);
  if (then?.stretch.start !== stretch.start) return rows;
  const known = rows.filter(
    (r) => r.day <= localClock(restored.at, time_zone).day,
  );
  if (known.length === 0) return rows;
  const planned = await plannedSince(
    pool,
    restored,
    known.map((r) => r.id),
  );
  return rows.filter((r) => !known.includes(r) || planned.has(r.id));
}

/**
 * Tells one lead at one site of their due work for `stretch`.
 */
async function tellLead(
  pool: Pool,
  rows: readonly DueRow[],
  { stretch, on }: { stretch: Stretch; on: boolean },
  now: Date,
): Promise<number> {
  if (rows.length === 0) return 0;
  const first = rows[0] as DueRow;
  const startDay = stretch.start.slice(0, 10);
  const today = localClock(now, first.time_zone).day;
  // On shift, work due by today counts, so a night shift past midnight
  // picks up the new day's work. Off shift, only the ended stretch's.
  const due = rows.filter((r) => r.day <= (on ? today : startDay));
  if (due.length === 0) return 0;
  return withActor(pool, SYSTEM_DUE_WORK, async (tx) => {
    await tx.client.query("SELECT set_config('hum.source', 'hum', true)");
    // One sweep at a time per site and lead, across server processes.
    await tx.client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('work_due:' || $1 || ':' || $2, 0))",
      [first.site_id, first.lead_id],
    );
    // When the site's last completed sweep ran: one at or after the
    // stretch's start means its start batch has been written (empty or
    // not). Read under the lock, so a sweep another server finished while
    // this one waited counts (#769).
    const seen = await tx.client.query<{ at: Date | null }>(
      `SELECT max(created_at) AS at FROM hum_event
       WHERE kind = 'work_due_sweep' AND record_id = $1`,
      [first.site_id],
    );
    const seenAt = seen.rows[0]?.at ?? null;
    const told = await tx.client.query<{ record_id: string; due: string }>(
      `SELECT record_id, payload->>'due' AS due FROM hum_event
       WHERE kind = 'work_due' AND site_id = $1
         AND payload->>'lead_id' = $2 AND payload->>'shift_start' = $3
         AND created_at >= $4::timestamptz - interval '1 day'`,
      [first.site_id, first.lead_id, stretch.start, stretch.from],
    );
    const labels = new Map<string, Set<string>>();
    for (const r of told.rows)
      labels.set(
        r.record_id,
        (labels.get(r.record_id) ?? new Set()).add(r.due),
      );
    const fresh = due.filter((r) => !labels.has(r.id));
    // Work told as due today that is overdue now: the row's line changes.
    const turned = due.filter((r) => {
      const said = labels.get(r.id);
      return said?.has("today") && !said.has("overdue") && r.day < today;
    });
    // The start batch: on shift, nothing told yet for the stretch, and no
    // completed sweep since its start (else its batch was empty and this
    // work fell due after it). Dated at the start, which is never after now.
    const mayPush =
      on &&
      told.rows.length === 0 &&
      !(seenAt && seenAt.getTime() >= stretch.from.getTime());
    const shift = {
      lead_id: first.lead_id,
      shift_start: stretch.start,
      shift_end: stretch.to.toISOString(),
    };
    // Only work due by the stretch's start day is its start batch; work
    // whose day began mid-shift (past midnight) is inbox only, dated now.
    const batch = mayPush ? fresh.filter((r) => r.day <= startDay) : [];
    for (const row of fresh) {
      const i = batch.indexOf(row);
      const push = i === 0;
      await emitEvent(tx, {
        kind: "work_due",
        siteId: row.site_id,
        recordId: row.id,
        at: i >= 0 ? stretch.from : now,
        payload: {
          ...shift,
          due: row.day < today ? "overdue" : "today",
          push,
          ...(push && batch.length > 1 ? { more: batch.length - 1 } : {}),
        },
      });
    }
    for (const row of turned)
      await emitEvent(tx, {
        kind: "work_due",
        siteId: row.site_id,
        recordId: row.id,
        at: now,
        payload: { ...shift, due: "overdue", push: false },
      });
    return fresh.length + turned.length;
  });
}

/**
 * Marks each live site's sweep done at `now`, never moving it back: one
 * `work_due_sweep` row per site, born dispatched so the dispatcher never
 * claims it, and never pruned (migration 0072).
 */
async function markSwept(pool: Pool, now: Date): Promise<void> {
  await withActor(pool, SYSTEM_DUE_WORK, async (tx) => {
    await tx.client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('work_due_sweep', 0))",
    );
    await tx.client.query(
      `UPDATE hum_event SET created_at = greatest(created_at, $1::timestamptz)
       WHERE kind = 'work_due_sweep'`,
      [now],
    );
    await tx.client.query(
      `INSERT INTO hum_event (organisation_id, site_id, kind, record_table, record_id,
                              actor, source, created_at, dispatch_after, dispatched_at)
       SELECT s.organisation_id, s.id, 'work_due_sweep', 'site', s.id, $2, 'hum', $1, $1, $1
       FROM site s
       WHERE s.deleted_at IS NULL AND NOT EXISTS (
         SELECT 1 FROM hum_event e WHERE e.kind = 'work_due_sweep' AND e.record_id = s.id)`,
      [now, SYSTEM_DUE_WORK],
    );
  });
}

/**
 * Writes the `work_due` events for every lead with work due or overdue in
 * their current or last shift stretch. Returns how many it wrote.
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
       AND w.status NOT IN ${FINISHED}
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
  const restored = await restoredFrom(pool);
  let written = 0;
  for (const rows of groups.values()) {
    const first = rows[0] as DueRow;
    const shifts = await leadShifts(pool, first.site_id, first.lead_id, rows);
    const at = stretchAt(shifts, now, first.time_zone);
    if (!at) continue;
    const due = await dueSince(pool, restored, rows, shifts, at.stretch);
    written += await tellLead(pool, due, at, now);
  }
  await markSwept(pool, now);
  return written;
}
