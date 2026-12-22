import {
  timeSheet,
  type WorkOrderHold,
  type WorkOrderTime,
} from "./work-order-time.ts";

export interface RunningTimer {
  order_id: string;
  since: string;
}

export interface CrewTimers {
  /** Who has a timer running on open work, by person. */
  working: ReadonlyMap<string, RunningTimer>;
  /** Whose only running timer is on finished work: neither working nor Free. */
  left_on: ReadonlySet<string>;
  /** Everyone with a timer running, by work order. */
  on_order: ReadonlyMap<string, readonly string[]>;
}

/** Statuses whose work is over: a timer left on one is not current work. */
const FINISHED: ReadonlySet<string> = new Set([
  "complete",
  "closed",
  "cancelled",
]);

function byOrder<T extends { work_order_id: string }>(
  rows: readonly T[],
): Map<string, T[]> {
  const found = new Map<string, T[]>();
  for (const row of rows) {
    const same = found.get(row.work_order_id);
    if (same) same.push(row);
    else found.set(row.work_order_id, [row]);
  }
  return found;
}

/**
 * Who is working, from records Hum has confirmed (#861). Hum keeps a timer
 * running when work moves back (to Scheduled, Planned or Approved) or is
 * cancelled, so the timer says who is working, on any open order.
 */
export function crewTimersOf(
  orders: readonly { id: string; status: string }[],
  times: readonly WorkOrderTime[],
  holds: readonly WorkOrderHold[],
  now: string,
): CrewTimers {
  const timesOn = byOrder(times);
  const holdsOn = byOrder(holds);
  const working = new Map<string, RunningTimer>();
  const left_on = new Set<string>();
  const on_order = new Map<string, string[]>();
  for (const { id, status } of orders) {
    const sheet = timeSheet(timesOn.get(id) ?? [], holdsOn.get(id) ?? [], now);
    for (const { person_id, running } of sheet.people) {
      if (running === null) continue;
      on_order.set(id, [...(on_order.get(id) ?? []), person_id]);
      if (FINISHED.has(status)) left_on.add(person_id);
      else if (!working.has(person_id))
        working.set(person_id, { order_id: id, since: running });
    }
  }
  for (const person of working.keys()) left_on.delete(person);
  return { working, left_on, on_order };
}
