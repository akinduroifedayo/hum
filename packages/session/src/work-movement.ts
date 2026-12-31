import { siteDayBoundary } from "./sites.ts";
import type { WorkOrderStatus } from "./work-order-lifecycle.ts";

/**
 * How unfinished work changed over a period:
 * opening + new + returned - finished - cancelled = closing.
 */

export const workMovementKinds = [
  "new",
  "returned",
  "finished",
  "cancelled",
] as const;
export type WorkMovementKind = (typeof workMovementKinds)[number];

/** Work the crew still has to do, on hold included. A request isn't work yet. */
export const unfinishedStatuses: readonly WorkOrderStatus[] = [
  "approved",
  "planned",
  "scheduled",
  "in_progress",
  "on_hold",
];
export const isUnfinished = (status: WorkOrderStatus): boolean =>
  unfinishedStatuses.includes(status);

/** What a move does to unfinished work; null when it neither adds nor takes away. */
export function workMovementKind(
  from: WorkOrderStatus | null,
  to: WorkOrderStatus,
): WorkMovementKind | null {
  const was = from !== null && isUnfinished(from);
  if (was === isUnfinished(to)) return null;
  if (was) return to === "cancelled" ? "cancelled" : "finished";
  return from === null || from === "requested" ? "new" : "returned";
}

export interface WorkJobEvent {
  from_status: WorkOrderStatus | null;
  to_status: WorkOrderStatus;
  /** When it happened, by the device's clock when earlier. Null when nothing says. */
  at: string | null;
  /** When Hum heard of it: the latest it can have happened. */
  recorded_at: string;
}

export interface WorkJob {
  id: string;
  /** Its status now, which its moves have to lead to. */
  status: WorkOrderStatus;
  /** In the order Hum recorded them. */
  events: readonly WorkJobEvent[];
}

/** From `start` up to but not including `end`; a null `end` is now. */
export interface WorkPeriod {
  start: string;
  end: string | null;
}

export interface WorkMove {
  kind: WorkMovementKind;
  /** Null when it was in the period but its day isn't recorded. */
  at: string | null;
}

export interface PlacedWorkJob {
  /** Null when Hum can't tell. */
  unfinished_at_start: boolean | null;
  unfinished_at_end: boolean | null;
  moves: WorkMove[];
  /** Some of its moves can't be put inside or outside the period. */
  unplaced: boolean;
}

interface WorkFigures {
  new: number;
  returned: number;
  finished: number;
  cancelled: number;
  /** Work orders, each once, however often it moved. */
  jobs: { moved: number; finished: number; unplaced: number };
}

export type WorkMovement =
  | ({ state: "known"; opening: number; closing: number } & WorkFigures)
  | ({
      state: "incomplete";
      /** `before_history`: the period starts before Hum's records do. `unknown_dates`: a work order has no date to place it by, or its imported dates contradict each other or come after the import. */
      why: "before_history" | "unknown_dates";
      recorded_from: string | null;
      opening: number | null;
      closing: number | null;
    } & WorkFigures);

interface Crossing extends WorkMove {
  earliest: number;
  latest: number;
}

/** The moves in and out of unfinished work, or null when one is missing. */
function crossingsOf({ status, events }: WorkJob): Crossing[] | null {
  const crossings: Crossing[] = [];
  let unfinished = false;
  let earliest = Number.NEGATIVE_INFINITY;
  for (const { from_status, to_status, at, recorded_at } of events) {
    if ((from_status !== null && isUnfinished(from_status)) !== unfinished)
      return null;
    const kind = workMovementKind(from_status, to_status);
    if (kind === null) continue;
    unfinished = isUnfinished(to_status);
    const recorded = Date.parse(recorded_at);
    if (at === null) {
      crossings.push({ kind, at, earliest, latest: recorded });
      continue;
    }
    // A device clock can't put a move before the one it follows.
    const moment = Math.max(Math.min(Date.parse(at), recorded), earliest);
    for (const undated of crossings)
      undated.latest = Math.min(undated.latest, moment);
    earliest = moment;
    crossings.push({
      kind,
      at: new Date(moment).toISOString(),
      earliest: moment,
      latest: moment,
    });
  }
  return unfinished === isUnfinished(status) ? crossings : null;
}

/** Whether a move came before `moment`; null when it may have or not. */
function isBefore(
  { earliest, latest }: Crossing,
  moment: number,
): boolean | null {
  if (latest < moment) return true;
  return earliest >= moment ? false : null;
}

const instantOf = (end: string | null) =>
  end === null ? Number.POSITIVE_INFINITY : Date.parse(end);

/** One work order's part in the period. */
export function placeWorkJob(
  job: WorkJob,
  { start, end }: WorkPeriod,
): PlacedWorkJob {
  // Done before the period and untouched since: its own past changes nothing here.
  if (
    !isUnfinished(job.status) &&
    job.events.every(
      ({ recorded_at }) => Date.parse(recorded_at) < Date.parse(start),
    )
  )
    return {
      unfinished_at_start: false,
      unfinished_at_end: false,
      moves: [],
      unplaced: false,
    };
  const crossings = crossingsOf(job);
  if (!crossings)
    return {
      unfinished_at_start: null,
      unfinished_at_end: end === null ? isUnfinished(job.status) : null,
      moves: [],
      unplaced: true,
    };
  const from = Date.parse(start);
  const until = instantOf(end);
  const unfinishedAt = (moment: number): boolean | null => {
    const before = crossings.map((crossing) => isBefore(crossing, moment));
    // Each crossing turns it round, starting from not there at all.
    return before.includes(null)
      ? null
      : before.filter(Boolean).length % 2 === 1;
  };
  const unfinished_at_start = unfinishedAt(from);
  const unfinished_at_end = unfinishedAt(until);
  return {
    unfinished_at_start,
    unfinished_at_end,
    moves: crossings
      .filter(
        (crossing) =>
          isBefore(crossing, from) === false &&
          isBefore(crossing, until) === true,
      )
      .map(({ kind, at }) => ({ kind, at })),
    unplaced: unfinished_at_start === null || unfinished_at_end === null,
  };
}

/** A period's figures, with no opening or closing Hum's records can't show. */
export function workMovement(
  jobs: readonly WorkJob[],
  period: WorkPeriod,
  recordedFrom: string | null,
): WorkMovement {
  const recorded =
    recordedFrom === null ? Number.POSITIVE_INFINITY : Date.parse(recordedFrom);
  const figures: WorkFigures = {
    new: 0,
    returned: 0,
    finished: 0,
    cancelled: 0,
    jobs: { moved: 0, finished: 0, unplaced: 0 },
  };
  let opening: number | null = recorded < Date.parse(period.start) ? 0 : null;
  let closing: number | null =
    period.end === null || recorded < instantOf(period.end) ? 0 : null;
  const beforeHistory = opening === null;
  const add = (count: number | null, unfinished: boolean | null) =>
    count === null || unfinished === null ? null : count + Number(unfinished);
  for (const job of jobs) {
    const placed = placeWorkJob(job, period);
    opening = add(opening, placed.unfinished_at_start);
    closing = add(closing, placed.unfinished_at_end);
    for (const { kind } of placed.moves) figures[kind] += 1;
    figures.jobs.moved += Number(placed.moves.length > 0);
    figures.jobs.finished += Number(
      placed.moves.some(({ kind }) => kind === "finished"),
    );
    figures.jobs.unplaced += Number(placed.unplaced);
  }
  return opening !== null && closing !== null
    ? { state: "known", opening, closing, ...figures }
    : {
        state: "incomplete",
        why: beforeHistory ? "before_history" : "unknown_dates",
        recorded_from: recordedFrom,
        opening,
        closing,
        ...figures,
      };
}

/**
 * The moves an imported work order stands for: its own days in the old system,
 * never the day it was uploaded. A day the file lacks stays unknown, and so
 * does one that can't be true beside its others: nothing says which is wrong.
 */
export function importedWorkEvents(
  {
    status,
    created_on,
    completed_on,
    closed_on,
    imported_at,
  }: {
    status: WorkOrderStatus;
    created_on: string | null;
    completed_on: string | null;
    closed_on: string | null;
    imported_at: string;
  },
  timeZone: string,
): WorkJobEvent[] {
  const on = (day: string | null) =>
    day === null ? null : siteDayBoundary(day, timeZone);
  /** Days are `YYYY-MM-DD`, so they compare as text. */
  const isAfter = (day: string | null, other: string | null) =>
    day !== null && other !== null && day > other;
  const isAfterImport = (day: string | null) =>
    day !== null &&
    Date.parse(siteDayBoundary(day, timeZone)) > Date.parse(imported_at);
  const endsFirst =
    isAfter(created_on, completed_on) || isAfter(created_on, closed_on);
  const finished_on = completed_on ?? closed_on;
  const created = endsFirst || isAfterImport(created_on) ? null : created_on;
  const finished =
    endsFirst || isAfter(completed_on, closed_on) || isAfterImport(finished_on)
      ? null
      : finished_on;
  const arrived: WorkOrderStatus = isUnfinished(status) ? status : "approved";
  const arrival: WorkJobEvent = {
    from_status: null,
    to_status: arrived,
    at: on(created),
    recorded_at: imported_at,
  };
  return isUnfinished(status)
    ? [arrival]
    : [
        arrival,
        {
          from_status: arrived,
          to_status: status,
          at: on(finished),
          recorded_at: imported_at,
        },
      ];
}
