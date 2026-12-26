import {
  approvalStopsStart,
  type Completion,
  checkWorkOrderStart,
  completionsOf,
  dayLabel,
  isLocked,
  mayLogTime,
  moveFrom,
  type OnTheSpotWork,
  type ReadinessCheckName,
  type Role,
  type SiteCrew,
  type SiteShift,
  type StartReadiness,
  type StatusEntry,
  type StopReason,
  siteClock,
  siteToday,
  startReadiness,
  type TodaySection,
  type TreeAsset,
  titleProblem,
  todayLists,
  todayShiftWindow,
  type WorkOrderActor,
  type WorkOrderHold,
} from "@hum/session";
import type { DeviceStore, SyncState } from "@hum/sync/device";
import { newDeviceId } from "../auth/device-id.ts";
import {
  crewsOf,
  type KnownApprovals,
  logTime,
  moveWorkOrder,
  shiftsOf,
  timeSheetOf,
  type WorkOrderNode,
  workOrdersOf,
} from "./store.ts";

// The technician's list for today on the phone (#161, stories 10 and 12;
// DESIGN.md #145 Day list A). Everything here reads and writes the device
// store only, so the list, its sync and timer states and Start work all
// work with no signal.

/**
 * Today's summary under the title: the day, shift, crew and the jobs left,
 * as meta items for `metaLine` (#502: stacked at accessibility sizes).
 */
export function todaySummaryParts({
  day,
  shift,
  crew,
  count,
  hours = 0,
}: {
  day: string;
  shift?: string;
  crew?: string;
  count: number;
  hours?: number;
}): string[] {
  const jobs =
    count > 0
      ? `${count} ${count === 1 ? "job" : "jobs"}${hours > 0 ? `, ${Number(hours.toFixed(1))} h` : ""}`
      : null;
  return [dayLabel(day), shift, crew, jobs].filter((p): p is string =>
    Boolean(p),
  );
}

/**
 * The person's own timer on a work order (WO rule 8: each logs their own).
 * A stopped timer says why: they stopped it, they switched to another work
 * order (`Your timer paused`, `145-41`), or Complete stopped it; a hold's
 * stop is `held`.
 */
export type MyTimer =
  | { state: "none" }
  | { state: "running"; since: string; total_ms: number }
  | {
      state: "stopped";
      reason: Exclude<StopReason, "hold">;
      total_ms: number;
    }
  | { state: "held"; at: string; hold_id: string; total_ms: number };

/**
 * What Start offers on a row: `start_work` moves Scheduled work to In
 * progress and starts the person's timer (`145-40`); `start_timer` starts
 * only their timer on work already In progress.
 */
export type StartOffer = "start_work" | "start_timer" | null;

export interface TodayRow {
  order: WorkOrderNode;
  section: TodaySection;
  /** The work order's own state, or its time entries' when further behind. */
  sync: SyncState;
  timer: MyTimer;
  my_time_ms: number;
  completed_at: string | null;
  readiness: StartReadiness;
  start: StartOffer;
  /** When their running timer started, while they may stop it here. */
  stop: string | null;
  /** Unstarted work from a past day, at the top of Up next: its own day. */
  carried_from: string | null;
}

export interface TodayInput {
  siteId: string;
  actor: WorkOrderActor & { id: string };
  /** The person's roles at the site. */
  roles: readonly Role[];
  /** A guest: Today is their assigned work, whatever its day (#176). */
  guest?: boolean;
  /** The site's assets as the phone shows them (`workOrdersOf`). */
  assets: readonly Pick<TreeAsset, "id" | "criticality">[];
  timeZone: string;
  now: Date;
  /** The approvals this phone last read (#1521). */
  approvals?: KnownApprovals;
}

export interface TodayList {
  /** The site's calendar day the list is for. */
  today: string;
  shift: {
    day: string;
    shift: SiteShift;
    crew: SiteCrew;
    active: boolean;
  } | null;
  sections: Record<TodaySection, TodayRow[]>;
}

const MOST_BEHIND_FIRST: readonly SyncState[] = [
  "needs_review",
  "saved_on_device",
  "queued",
  "uploading",
  "synced",
];

function mostBehind(states: readonly SyncState[]): SyncState {
  return MOST_BEHIND_FIRST.find((s) => states.includes(s)) ?? "synced";
}

interface Gathered {
  today: string;
  shifts: ReturnType<typeof shiftsOf>;
  completions: Map<string, Completion>;
  orders: WorkOrderNode[];
  holds: WorkOrderHold[];
  timers: Map<string, MyTimer>;
  myTime: Map<string, number>;
  /** Work orders the person has logged any time on, by hand included. */
  worked: Set<string>;
  timeSync: Map<string, SyncState[]>;
  crews: ReturnType<typeof crewsOf>;
}

function gather(store: DeviceStore, input: TodayInput): Gathered {
  const { orders, holds, pending } = workOrdersOf(
    store,
    input.siteId,
    input.actor,
    input.assets,
    input.approvals,
  );
  const timeSync = new Map<string, SyncState[]>();
  const worked = new Set<string>();
  for (const { record, sync } of store.recordsWithSync("work_order_time")) {
    if (record.site_id !== input.siteId) continue;
    const id = String(record.data.work_order_id);
    timeSync.set(id, [...(timeSync.get(id) ?? []), sync]);
    if (record.data.person_id === input.actor.id) worked.add(id);
  }
  for (const order of orders)
    if (order.unplanned && order.lead_id === input.actor.id)
      worked.add(order.id);
  const now = input.now.toISOString();
  const timers = new Map<string, MyTimer>();
  const myTime = new Map<string, number>();
  for (const id of worked) {
    const mine = timeSheetOf(store, id, holds, now).people.find(
      (p) => p.person_id === input.actor.id,
    );
    const reason = mine?.intervals.filter((i) => !i.manual).at(-1)?.stop_reason;
    if (!mine) continue;
    myTime.set(id, mine.total_ms);
    if (reason === undefined) continue;
    timers.set(
      id,
      mine.running
        ? { state: "running", since: mine.running, total_ms: mine.total_ms }
        : mine.stopped
          ? {
              state: "held",
              at: mine.stopped.at,
              hold_id: mine.stopped.hold_id,
              total_ms: mine.total_ms,
            }
          : {
              state: "stopped",
              reason:
                reason === null || reason === "hold" ? "stopped_by_me" : reason,
              total_ms: mine.total_ms,
            },
    );
  }
  // Status history as Hum sent it, then this phone's queued moves (made by
  // the person signed in here).
  const history: StatusEntry[] = store
    .records("work_order_event")
    .flatMap((r) =>
      r.site_id === input.siteId &&
      typeof r.data.work_order_id === "string" &&
      typeof r.data.created_by === "string" &&
      typeof r.data.created_at === "string"
        ? [
            {
              work_order_id: r.data.work_order_id,
              to_status:
                typeof r.data.to_status === "string" ? r.data.to_status : null,
              created_by: r.data.created_by,
              made_at:
                typeof r.data.made_at === "string" ? r.data.made_at : null,
              created_at: r.data.created_at,
            },
          ]
        : [],
    );
  return {
    today: siteToday(input.now, input.timeZone),
    shifts: shiftsOf(store, input.siteId),
    completions: completionsOf(
      history,
      pending.map((e) => ({ ...e, created_by: input.actor.id })),
    ),
    orders,
    holds,
    timers,
    myTime,
    worked,
    timeSync,
    crews: crewsOf(store, input.siteId),
  };
}

function rowsOf(g: Gathered, input: TodayInput): TodayList {
  const context = {
    personId: input.actor.id,
    crews: g.crews,
    shifts: g.shifts,
    now: input.now,
    timeZone: input.timeZone,
    worked: g.worked,
    completions: g.completions,
    guest: input.guest,
  };
  const lists = todayLists(g.orders, context);
  const window = todayShiftWindow(context);
  const shift = g.shifts.find((s) => s.id === window.shiftId);
  const crew = g.crews.find(
    (c) =>
      c.archived_at === null &&
      c.shift_id === window.shiftId &&
      c.member_ids.includes(input.actor.id),
  );
  const row =
    (section: TodaySection) =>
    (order: WorkOrderNode): TodayRow => {
      const timer = g.timers.get(order.id) ?? { state: "none" };
      const works = mayLogTime(
        order,
        input.actor.id,
        g.crews,
        input.roles,
        input.guest,
      );
      return {
        order,
        section,
        sync: mostBehind([order.sync, ...(g.timeSync.get(order.id) ?? [])]),
        timer,
        my_time_ms: g.myTime.get(order.id) ?? 0,
        completed_at:
          section === "done" ? (g.completions.get(order.id)?.at ?? null) : null,
        readiness: startReadiness(order.readiness),
        start: !works
          ? null
          : order.status === "scheduled"
            ? "start_work"
            : order.status === "in_progress" && timer.state !== "running"
              ? "start_timer"
              : null,
        stop:
          works && !isLocked(order.status) && timer.state === "running"
            ? timer.since
            : null,
        carried_from: lists.carried_from.get(order.id) ?? null,
      };
    };
  return {
    today: g.today,
    shift:
      shift && crew
        ? {
            day: window.start.slice(0, 10),
            shift,
            crew,
            active:
              `${g.today} ${siteClock(input.now, input.timeZone)}` < window.end,
          }
        : null,
    sections: {
      active: lists.active.map(row("active")),
      up_next: lists.up_next.map(row("up_next")),
      carried_over: lists.carried_over.map(row("carried_over")),
      done: lists.done.map(row("done")),
    },
  };
}

/** The person's list for the site's today, from the device store alone. */
export function todayOf(store: DeviceStore, input: TodayInput): TodayList {
  return rowsOf(gather(store, input), input);
}

export type StartResult =
  | {
      ok: true;
      /** Whether the work order moved to In progress. */
      moved: boolean;
      /** Work orders where the person's running timer was stopped. */
      paused: string[];
    }
  | { ok: false; problem: "not_startable" | "approval" }
  | {
      ok: false;
      problem: "readiness";
      readiness: Exclude<StartReadiness, { kind: "ready" }>;
    };

/**
 * Start from today's list, with or without signal. The row is judged again
 * from the device store, so a stale screen can't queue a start it no longer
 * offers. An approval that waits or an unmet permit blocks Start; any other
 * unmet checks must have been acknowledged. Scheduled work moves to In
 * progress through the queued move command; then the person's timer starts. Their timer runs on one work order at a time (`145-41`), so
 * one running elsewhere at the site stops at the same moment, as switched. Each step is
 * its own queued change: should the phone stop between them, the row still
 * offers Start my timer.
 */
export function startFromToday(
  store: DeviceStore,
  input: TodayInput,
  workOrderId: string,
  confirmedChecks: readonly ReadinessCheckName[] = [],
): StartResult {
  const g = gather(store, input);
  const row = Object.values(rowsOf(g, input).sections)
    .flat()
    .find((r) => r.order.id === workOrderId);
  if (!row?.start) return { ok: false, problem: "not_startable" };
  const at = input.now.toISOString();
  if (row.start === "start_work") {
    if (approvalStopsStart(row.order.approval))
      return { ok: false, problem: "approval" };
    const { readiness } = row;
    if (
      readiness.kind === "blocked" ||
      (readiness.kind === "warn" &&
        !readiness.unmet.every((check) => confirmedChecks.includes(check)))
    )
      return { ok: false, problem: "readiness", readiness };
    const moved = moveWorkOrder(
      store,
      workOrderId,
      moveFrom("scheduled", "start"),
      row.order.approval,
    );
    if (!moved.ok) return { ok: false, problem: "not_startable" };
  }
  const paused = [...g.timers]
    .filter(([id, t]) => id !== workOrderId && t.state === "running")
    .map(([id]) => id);
  for (const id of paused)
    logTime(store, { id, site_id: input.siteId }, input.actor.id, {
      kind: "stop",
      at,
      reason: "switched",
    });
  logTime(store, { id: workOrderId, site_id: input.siteId }, input.actor.id, {
    kind: "start",
    at,
  });
  return { ok: true, moved: row.start === "start_work", paused };
}

export interface TimerStop {
  /** The timer the person saw running (`TodayRow.stop`). */
  since: string;
  category: string;
}

export type StopResult = { ok: true } | { ok: false; problem: "not_running" };

/**
 * Stops the person's timer from today's list, with or without signal. As with
 * Start, the row is judged again, so a timer that has since stopped or
 * restarted queues nothing.
 */
export function stopFromToday(
  store: DeviceStore,
  input: TodayInput,
  workOrderId: string,
  { since, category }: TimerStop,
): StopResult {
  const row = Object.values(todayOf(store, input).sections)
    .flat()
    .find((r) => r.order.id === workOrderId);
  if (row?.stop !== since) return { ok: false, problem: "not_running" };
  logTime(store, { id: workOrderId, site_id: input.siteId }, input.actor.id, {
    kind: "stop",
    at: input.now.toISOString(),
    reason: "stopped_by_me",
    category,
  });
  return { ok: true };
}

export function createAndStartFromToday(
  store: DeviceStore,
  input: TodayInput,
  work: OnTheSpotWork,
) {
  if (
    !input.roles.includes("Technician") ||
    titleProblem(work.title) ||
    !input.assets.some((asset) => asset.id === work.asset_id)
  )
    return { ok: false } as const;
  const start = checkWorkOrderStart({
    from: null,
    to: "in_progress",
    hasStarted: false,
    readiness: [],
  });
  if ("error" in start) return { ok: false } as const;
  const { machine_stopped, ...fields } = work;
  const timerSnapshot = [...gather(store, input).timers].flatMap(
    ([id, timer]) =>
      timer.state === "running"
        ? [{ work_order_id: id, since: timer.since, stop_id: newDeviceId() }]
        : [],
  );
  const id = store.createAndStart(
    input.siteId,
    { ...fields, title: work.title.trim() },
    {
      person_id: input.actor.id,
      machine_stopped,
      timer_snapshot: timerSnapshot,
    },
  );
  return { ok: true, id } as const;
}
