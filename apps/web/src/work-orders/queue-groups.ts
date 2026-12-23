import {
  addDays,
  isLocked,
  siteClock,
  siteToday,
  type WorkOrder,
  weekStartOf,
} from "@hum/session";

export const queueGroupKeys = [
  "late",
  "today",
  "thisWeek",
  "nextWeek",
  "later",
] as const;
export type QueueGroupKey = (typeof queueGroupKeys)[number];

export interface QueueGroup {
  key: QueueGroupKey;
  rows: WorkOrder[];
}

/** Orders under one heading, whose ID is what folds. */
export interface OrderSet {
  id: string;
  label: string;
  open: boolean;
  orders: WorkOrder[];
}

type Finishing = Pick<WorkOrder, "status" | "finish_by">;

/** Finished work is never late, the rule the due and overdue notices follow. */
export function isLate(order: Finishing, now: Date): boolean {
  return (
    order.status !== "complete" &&
    !isLocked(order.status) &&
    Date.parse(order.finish_by) < now.getTime()
  );
}

function groupOf(order: Finishing, now: Date, timeZone: string): QueueGroupKey {
  if (isLate(order, now)) return "late";
  const day = siteToday(new Date(order.finish_by), timeZone);
  const today = siteToday(now, timeZone);
  const nextMonday = addDays(weekStartOf(today), 7);
  if (day <= today) return "today";
  if (day < nextMonday) return "thisWeek";
  return day < addDays(nextMonday, 7) ? "nextWeek" : "later";
}

/** Each order once, by finish time at the site. Rows keep the order they came in. */
export function queueGroups(
  rows: readonly WorkOrder[],
  now: Date,
  timeZone: string,
): QueueGroup[] {
  const groups = new Map<QueueGroupKey, WorkOrder[]>();
  for (const row of rows) {
    const key = groupOf(row, now, timeZone);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return queueGroupKeys.flatMap((key) => {
    const found = groups.get(key);
    return found ? [{ key, rows: found }] : [];
  });
}

/** Soonest finish first, which is also longest late first. Ties keep their order. */
function byFinishTime(rows: readonly WorkOrder[]): WorkOrder[] {
  return [...rows].sort(
    (a, b) => Date.parse(a.finish_by) - Date.parse(b.finish_by),
  );
}

/** What someone chose for the queue, by which of its controls. */
export interface QueueChoices {
  view: "open" | "closed";
  sorted: boolean;
  narrowed: boolean;
  searching: boolean;
  grouped: boolean;
}

/** A chosen sort, filter, search or group wins, and closed work has no finish to wait for. */
export function groupsByFinish(chosen: QueueChoices): boolean {
  return (
    chosen.view === "open" &&
    !chosen.sorted &&
    !chosen.narrowed &&
    !chosen.searching &&
    !chosen.grouped
  );
}

/** Each order once, soonest finish first. A search or filter drops the groups but not their order. */
export function queueList(
  rows: WorkOrder[],
  chosen: QueueChoices,
  now: Date,
  timeZone: string,
): { groups: QueueGroup[] | null; orders: WorkOrder[] } {
  const ordered = chosen.view === "closed" || chosen.sorted || chosen.grouped;
  const orders = ordered ? rows : byFinishTime(rows);
  if (!groupsByFinish(chosen)) return { groups: null, orders };
  const groups = queueGroups(orders, now, timeZone);
  return { groups, orders: groups.flatMap((group) => group.rows) };
}

const HOUR = 3_600_000;

/** A row's finish time: hours late, the clock today, or the day. */
export type FinishMark =
  | { kind: "late"; hours: number }
  | { kind: "clock"; clock: string }
  | { kind: "day"; day: string; late: boolean; far: boolean };

/** `far` is a day more than a week away, which needs its month to be read. */
export function finishMark(
  order: Finishing,
  now: Date,
  timeZone: string,
): FinishMark {
  const late = isLate(order, now);
  const finish = new Date(order.finish_by);
  const hours = Math.floor((now.getTime() - finish.getTime()) / HOUR);
  if (late && hours < 24) return { kind: "late", hours };
  const day = siteToday(finish, timeZone);
  const today = siteToday(now, timeZone);
  if (day === today)
    return { kind: "clock", clock: siteClock(finish, timeZone) };
  return {
    kind: "day",
    day,
    late,
    far: day < addDays(today, -6) || day > addDays(today, 13),
  };
}
