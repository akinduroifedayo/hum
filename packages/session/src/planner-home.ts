import type { HomeAccess } from "./home-shortcuts.ts";
import {
  createMonitorSlot,
  MONITOR_REFRESH_MS,
  type MonitorFailure,
  type MonitorLoss,
  type MonitorRead,
} from "./monitor-controller.ts";
import {
  buildPlannerWeek,
  byStartTime,
  cellWorkload,
  type WeekCell,
  type WeekRow,
} from "./planner-week.ts";
import { currentSite, mayHere } from "./sample-session.ts";
import { hasDayAndShift, siteToday } from "./schedule.ts";
import { notStartedStatuses } from "./work-order-lifecycle.ts";
import {
  type ReadinessCheckName,
  unmetChecks,
} from "./work-order-readiness.ts";
import type { WorkOrder, WorkOrdersView } from "./work-orders.ts";

export type PlannerWork = Pick<
  WorkOrdersView,
  "work_orders" | "shifts" | "crews"
>;

export type PlannerCapacityCell = {
  day: string;
  booked: number;
  unestimated: number;
} & (
  | {
      kind: "working";
      available: number;
      free: number | null;
      over: number;
    }
  | { kind: "off_shift" }
  | { kind: "unknown"; missing: "shift" | "crew" }
);

export interface PlannerCapacityRow {
  id: string;
  name: string;
  shift: string | null;
  /** A crew on a shift, so its hours are in the day's totals. */
  counted: boolean;
  cells: PlannerCapacityCell[];
}

/** One day over the crews that have a shift. */
export interface PlannerDayHours {
  planned: number;
  available: number;
  /** Null while one of those crews has work without an estimate, unless the day is already over. */
  left: number | null;
  over: number;
  /** Work orders without an estimate, so in none of these hours. */
  unestimated: number;
}

export interface PlannerJob {
  order: WorkOrder;
  unmet: ReadinessCheckName[];
  late: boolean;
}

export interface PlannerCapacityDay {
  day: string;
  label: string;
  jobs: PlannerJob[];
  unready: number;
  unplaced: number;
  hours: PlannerDayHours;
}

export interface PlannerCapacity {
  week_start: string;
  label: string;
  rows: PlannerCapacityRow[];
  days: PlannerCapacityDay[];
  attention: PlannerJob[];
}

function cellOf({ shift, crew }: WeekRow, cell: WeekCell): PlannerCapacityCell {
  const { day, plannedHours: booked, availableHours: available } = cell;
  const { unestimated } = cellWorkload(cell);
  const load = { day, booked, unestimated };
  if (!shift || shift.archived_at !== null)
    return { ...load, kind: "unknown", missing: "shift" };
  if (!cell.working) return { ...load, kind: "off_shift" };
  if (!crew) return { ...load, kind: "unknown", missing: "crew" };
  const left = Math.max(0, available - booked);
  return {
    ...load,
    kind: "working",
    available,
    free: unestimated > 0 && left > 0 ? null : left,
    over: cell.excessHours,
  };
}

const hundredths = (hours: number) => Math.round(hours * 100) / 100;

function dayHours(
  rows: readonly PlannerCapacityRow[],
  day: string,
): PlannerDayHours {
  let planned = 0;
  let available = 0;
  let unestimated = 0;
  for (const { counted, cells } of rows) {
    const cell = counted ? cells.find((each) => each.day === day) : undefined;
    if (!cell) continue;
    planned += cell.booked;
    unestimated += cell.unestimated;
    if (cell.kind === "working") available += cell.available;
  }
  const left = hundredths(available - planned);
  return {
    planned: hundredths(planned),
    available: hundredths(available),
    left: left >= 0 && unestimated > 0 ? null : Math.max(0, left),
    over: Math.max(0, -left),
    unestimated,
  };
}

export function plannerCapacity(
  { work_orders, shifts, crews }: PlannerWork,
  today: string,
): PlannerCapacity {
  const week = buildPlannerWeek({
    weekStart: today,
    orders: work_orders,
    shifts,
    crews,
  });
  const placed = new Set(
    week.rows.flatMap(({ cells }) =>
      cells.flatMap(({ orders }) => orders.map(({ id }) => id)),
    ),
  );
  const jobs = work_orders
    .filter((order) => order.status !== "cancelled" && hasDayAndShift(order))
    .sort(byStartTime)
    .map((order): PlannerJob => {
      const waiting = notStartedStatuses.has(order.status);
      return {
        order,
        unmet: waiting ? unmetChecks(order.readiness) : [],
        late: waiting && (order.scheduled_day ?? today) < today,
      };
    });
  const unready = ({ unmet }: PlannerJob) => unmet.length > 0;
  const dayOf = ({ order }: PlannerJob) => order.scheduled_day ?? "";
  const inWeek = (job: PlannerJob) =>
    dayOf(job) >= week.weekStart && dayOf(job) <= week.weekEnd;
  const rows = week.rows.map(
    (row): PlannerCapacityRow => ({
      id: row.id,
      name: row.name,
      shift: row.shift?.name ?? null,
      counted: row.crew !== null && row.shift?.archived_at === null,
      cells: row.cells.map((cell) => cellOf(row, cell)),
    }),
  );
  return {
    week_start: week.weekStart,
    label: week.rangeLabel,
    rows,
    days: week.days.map(({ day, label }) => {
      const on = jobs.filter((job) => dayOf(job) === day);
      const waiting = on.filter(unready);
      return {
        day,
        label,
        jobs: [...waiting, ...on.filter((job) => !unready(job))],
        unready: waiting.length,
        unplaced: on.filter(({ order }) => !placed.has(order.id)).length,
        hours: dayHours(rows, day),
      };
    }),
    attention: jobs
      .filter((job) => job.late || (unready(job) && inWeek(job)))
      .sort((a, b) => dayOf(a).localeCompare(dayOf(b))),
  };
}

export type PlannerHomeState =
  | { kind: "hidden" }
  | { kind: "lost"; loss: MonitorLoss }
  | { kind: "loading" }
  | { kind: "failed"; failure: MonitorFailure; refreshing: boolean }
  | {
      kind: "expired";
      failure: MonitorFailure | null;
      refreshing: boolean;
    }
  | {
      kind: "ready";
      as_of: string;
      stale: boolean;
      failure: MonitorFailure | null;
      refreshing: boolean;
      capacity: PlannerCapacity;
      selected: string;
    };

const HIDDEN: PlannerHomeState = { kind: "hidden" };

export function createPlannerHome({
  who,
  read,
  again,
  day,
  dataChanged,
}: {
  who: () => Pick<HomeAccess, "person_id" | "session">;
  read: (signal: AbortSignal) => Promise<MonitorRead<PlannerWork>>;
  /** The read no person asked for; `read` without one. */
  again?: (signal: AbortSignal) => Promise<MonitorRead<PlannerWork>>;
  day?: string | undefined;
  dataChanged?: (listener: () => void) => () => void;
}) {
  const { person_id: openedBy, session: initialSession } = who();
  const openedSite = initialSession.currentSiteCode;
  const { time_zone } = currentSite(initialSession);
  let chosen = day;
  let lost: MonitorLoss | null = null;
  let closed = false;
  const listeners = new Set<() => void>();
  const slot = createMonitorSlot<PlannerWork>({
    read,
    again,
    live: () => !closed && lost === null,
    changed,
    lost(loss) {
      lost = loss;
      stop();
    },
  });
  let standing = slot.standing();
  let state = snapshot();

  function permitted(): boolean {
    const { person_id, session } = who();
    return (
      person_id === openedBy &&
      session.currentSiteCode === openedSite &&
      !session.guest &&
      mayHere(session, "readSiteRecords") &&
      mayHere(session, "planWorkOrders")
    );
  }

  function snapshot(): PlannerHomeState {
    if (lost) return { kind: "lost", loss: lost };
    const { value, failure, refreshing, stale, expired } = slot.current();
    if (expired) return { kind: "expired", failure, refreshing };
    if (!value)
      return failure
        ? { kind: "failed", failure, refreshing }
        : { kind: "loading" };
    const today = siteToday(new Date(), time_zone);
    const capacity = plannerCapacity(value.data, today);
    return {
      kind: "ready",
      as_of: value.as_of,
      stale,
      failure,
      refreshing,
      capacity,
      selected: capacity.days.find((d) => d.day === chosen)?.day ?? today,
    };
  }

  function show() {
    standing = slot.standing();
    state = snapshot();
  }

  function changed() {
    if (closed) return;
    if (!permitted()) slot.clear();
    show();
    for (const listener of listeners) listener();
  }

  function current(): PlannerHomeState {
    if (!permitted()) {
      slot.clear();
      show();
      return HIDDEN;
    }
    if (slot.standing() !== standing) show();
    return state;
  }

  async function refresh(automatic = false): Promise<void> {
    if (closed || lost) return;
    if (permitted()) await slot.refresh(automatic);
    else changed();
  }

  const timer = setInterval(() => void refresh(true), MONITOR_REFRESH_MS);
  const unsubscribe = dataChanged?.(() => void refresh(true));

  function stop() {
    clearInterval(timer);
    unsubscribe?.();
    slot.clear();
  }

  void refresh();

  return {
    current,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh: () => refresh(),
    select(next: string): boolean {
      const shown = current();
      if (
        shown.kind !== "ready" ||
        !shown.capacity.days.some((d) => d.day === next)
      )
        return false;
      chosen = next;
      changed();
      return true;
    },
    close() {
      if (closed) return;
      closed = true;
      stop();
      show();
      listeners.clear();
    },
  };
}

export type PlannerHome = ReturnType<typeof createPlannerHome>;
