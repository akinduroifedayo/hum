import { addDays, isOvernight, type SiteShift } from "./schedule.ts";
import { siteInstantFrom } from "./sites.ts";
import type { WorkOrder } from "./work-orders.ts";

/**
 * Competing work in the planner's week (#1704): one person on two jobs at
 * once, and jobs that need the same last spare. This only reports. Placing
 * work and moving a hold stay the planner's own commands.
 */

export type PlannedJob = Pick<
  WorkOrder,
  | "id"
  | "status"
  | "lead_id"
  | "assignee_ids"
  | "scheduled_day"
  | "scheduled_shift_id"
  | "scheduled_start_time"
  | "estimated_hours"
>;

export type TimeConflict =
  /** Both are under way from `from`. `to` is null when an end isn't known. */
  | {
      kind: "overlap";
      person_id: string;
      work_order_ids: [string, string];
      from: string;
      to: string | null;
    }
  /** They may meet, and the plan doesn't say. `unknown` is what each one lacks. */
  | {
      kind: "uncertain";
      person_id: string;
      work_order_ids: string[];
      unknown: { work_order_id: string; start: boolean; estimate: boolean }[];
    };

export interface PartClaim {
  reservation_id: string;
  work_order_id: string;
  part_id: string;
  part_bin_id: string;
  requested: number;
  picked: number;
  reserved: number;
  shortage: number;
}

export interface PartConflict {
  part_id: string;
  /** Units the claims lack together, and units nobody holds at the site. */
  short: number;
  available: number;
  /** Every job short of the part or holding it unpicked, in the order given. */
  claims: PartClaim[];
}

const DONE = new Set<string>(["complete", "closed", "cancelled"]);
const HOUR = 3_600_000;

interface Span {
  job: PlannedJob;
  /** When it is certainly under way. `end` is null with no estimate. */
  certain: { start: number; end: number | null } | null;
  /** The widest time it can take. */
  from: number;
  to: number;
}

function spanOf(
  job: PlannedJob,
  shift: SiteShift,
  timeZone: string,
): Span | null {
  const day = job.scheduled_day;
  if (!day) return null;
  const at = (date: string, time: string) =>
    Date.parse(siteInstantFrom(date, time, timeZone));
  const next = isOvernight(shift) ? addDays(day, 1) : day;
  const shiftEnd = at(next, shift.end_time);
  const time = job.scheduled_start_time;
  if (!time)
    return {
      job,
      certain: null,
      from: at(day, shift.start_time),
      to: shiftEnd,
    };
  // The day is the one the shift begins on, so 02:00 on a night shift is the next.
  const start = at(time < shift.end_time ? next : day, time);
  if (!job.estimated_hours)
    return {
      job,
      certain: { start, end: null },
      from: start,
      to: Math.max(start, shiftEnd),
    };
  const end = start + job.estimated_hours * HOUR;
  // Work left at the end of the shift may wait for the next one.
  const certain = start < shiftEnd ? Math.min(end, shiftEnd) : end;
  return { job, certain: { start, end: certain }, from: start, to: end };
}

/** The widest time planned work can take, or null when it names no day and shift. */
export function plannedSpan(
  job: PlannedJob,
  shifts: readonly SiteShift[],
  timeZone: string,
): { from: number; to: number } | null {
  const shift = shifts.find((s) => s.id === job.scheduled_shift_id);
  return shift ? spanOf(job, shift, timeZone) : null;
}

function certainOverlap(a: Span, b: Span) {
  if (!a.certain || !b.certain) return null;
  const from = Math.max(a.certain.start, b.certain.start);
  const holds = ({ start, end }: { start: number; end: number | null }) =>
    end === null ? start === from : from < end;
  if (!holds(a.certain) || !holds(b.certain)) return null;
  const { end: x } = a.certain;
  const { end: y } = b.certain;
  return { from, to: x === null || y === null ? null : Math.min(x, y) };
}

const isKnown = (span: Span) =>
  span.certain !== null && span.certain.end === span.to;

/**
 * Work that one named person can't, or may not, do as planned. Work given only
 * to a crew names nobody, so it is never one person's conflict.
 */
export function timeConflicts(
  jobs: readonly PlannedJob[],
  shifts: readonly SiteShift[],
  timeZone: string,
): TimeConflict[] {
  const shiftOf = new Map(shifts.map((shift) => [shift.id, shift]));
  const spans = new Map<string, Span[]>();
  for (const job of jobs) {
    const shift = shiftOf.get(job.scheduled_shift_id ?? "");
    if (!shift || DONE.has(job.status)) continue;
    const span = spanOf(job, shift, timeZone);
    if (!span) continue;
    for (const person of new Set([job.lead_id, ...job.assignee_ids])) {
      if (!person) continue;
      const own = spans.get(person);
      if (own) own.push(span);
      else spans.set(person, [span]);
    }
  }
  const conflicts: TimeConflict[] = [];
  for (const [person_id, own] of spans) {
    own.sort((a, b) => a.from - b.from || (a.job.id < b.job.id ? -1 : 1));
    // One entry for each run of work that may meet, not one for each pair.
    let groups: Set<Span>[] = [];
    for (const [i, a] of own.entries())
      for (const b of own.slice(i + 1)) {
        if (b.from > a.to) break;
        const shared = certainOverlap(a, b);
        if (shared) {
          conflicts.push({
            kind: "overlap",
            person_id,
            work_order_ids: [a.job.id, b.job.id],
            from: new Date(shared.from).toISOString(),
            to: shared.to === null ? null : new Date(shared.to).toISOString(),
          });
          continue;
        }
        if (b.from === a.to || (isKnown(a) && isKnown(b))) continue;
        const joined = groups.filter((g) => g.has(a) || g.has(b));
        groups = [
          ...groups.filter((g) => !joined.includes(g)),
          new Set([...joined.flatMap((g) => [...g]), a, b]),
        ];
      }
    for (const group of groups) {
      const members = own.filter((span) => group.has(span));
      conflicts.push({
        kind: "uncertain",
        person_id,
        work_order_ids: members.map(({ job }) => job.id),
        unknown: members.flatMap(({ job }) => {
          const start = !job.scheduled_start_time;
          const estimate = !job.estimated_hours;
          return start || estimate
            ? [{ work_order_id: job.id, start, estimate }]
            : [];
        }),
      });
    }
  }
  return conflicts;
}

const millis = (units: number) => Math.round(units * 1000);

/**
 * Parts that more than one job wants when nobody's free stock covers what they
 * lack. `free` is each bin's free units. A picked unit belongs to its kit, so
 * it is never offered as one to compete for.
 */
export function partConflicts(
  claims: readonly PartClaim[],
  free: readonly { part_id: string; available: number }[],
): PartConflict[] {
  const available = new Map<string, number>();
  for (const bin of free)
    available.set(
      bin.part_id,
      (available.get(bin.part_id) ?? 0) + Math.max(0, millis(bin.available)),
    );
  const byPart = new Map<string, PartClaim[]>();
  for (const claim of claims) {
    if (claim.shortage <= 0 && claim.reserved <= 0) continue;
    const own = byPart.get(claim.part_id);
    if (own) own.push(claim);
    else byPart.set(claim.part_id, [claim]);
  }
  return [...byPart].flatMap(([part_id, own]) => {
    const short = own.reduce((sum, c) => sum + millis(c.shortage), 0);
    const held = own.reduce((sum, c) => sum + millis(c.reserved), 0);
    const spare = available.get(part_id) ?? 0;
    const jobs = new Set(own.map((c) => c.work_order_id));
    return short > spare && held + spare > 0 && jobs.size > 1
      ? [{ part_id, short: short / 1000, available: spare / 1000, claims: own }]
      : [];
  });
}
