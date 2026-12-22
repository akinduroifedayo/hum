import type { PmOrderSource } from "./pm-meter-cycle.ts";
import {
  type PmState,
  type PmTrigger,
  pmDay,
  pmGoverning,
  pmMeterWindow,
  pmTimeWindow,
} from "./pm-schedule.ts";
import type { PmRowOpenOrder } from "./pms.ts";
import { pmOnTimeWindow } from "./work-orders.ts";

export type PmRecoveryStatus = "late" | "at_risk" | "upcoming";

/** One open PM work order its reader may see. */
export interface PmRecoveryJob {
  source: PmOrderSource;
  state: PmState;
  /** The last confirmed reading of the order's meter; `state.reading` can be a start reading. */
  reading: number | null;
}

export type PmRecoveryWindow =
  | { kind: "time"; due_on: string; from: string; through: string }
  | {
      kind: "meter";
      due: number;
      from: number;
      through: number;
      reading: number | null;
      unit: string | null;
    };

export interface PmRecoveryRow {
  pm: { id: string; number: string | null; name: string | null };
  work_order: { id: string; number: string | null };
  /** The governing trigger's due point and on-time window. */
  window: PmRecoveryWindow;
  /** Null when only a missing reading could tell. */
  status: PmRecoveryStatus | null;
  missing_reading: boolean;
}

/** `GET /pm-compliance/recovery`: what is open now, apart from any period. */
export interface PmRecoveryAnswer {
  today: string;
  rows: PmRecoveryRow[];
}

const ENDED: readonly (string | null)[] = ["complete", "closed", "cancelled"];

function timeWindow(
  order: PmRowOpenOrder,
  state: PmState,
): PmRecoveryWindow | null {
  if (order.due_on === null) return null;
  const { time } = state.plan;
  const planned = pmOnTimeWindow(order.due_on, time ? pmTimeWindow(time) : 0);
  return {
    kind: "time",
    due_on: order.due_on,
    from: order.on_time_from ?? planned.from,
    through: order.on_time_through ?? planned.through,
  };
}

function meterWindow({
  source,
  state,
  reading,
}: PmRecoveryJob): PmRecoveryWindow | null {
  const { due_reading: due, tolerance_reading } = source.order;
  if (due === null) return null;
  const { meter } = state.plan;
  const window = tolerance_reading ?? (meter ? pmMeterWindow(meter) : 0);
  return {
    kind: "meter",
    due,
    from: due - window,
    through: due + window,
    reading,
    unit: source.unit,
  };
}

function governingOf(
  { state, reading }: PmRecoveryJob,
  day: number,
): PmTrigger {
  return reading === null ? "time" : pmGoverning({ ...state, reading }, day);
}

function statusOf(w: PmRecoveryWindow, today: string): PmRecoveryStatus | null {
  if (w.kind === "time")
    return today > w.through ? "late" : today < w.from ? "upcoming" : "at_risk";
  if (w.reading === null) return null;
  return w.reading > w.through
    ? "late"
    : w.reading < w.from
      ? "upcoming"
      : "at_risk";
}

function rowOf(job: PmRecoveryJob, today: string): PmRecoveryRow | null {
  const { source, state, reading } = job;
  const { order } = source;
  if (state.ended || state.open?.cycle !== order.cycle_index) return null;
  if (ENDED.includes(order.status)) return null;
  const time = timeWindow(order, state);
  const meter = meterWindow(job);
  const window =
    time && meter
      ? governingOf(job, pmDay(today)) === "meter"
        ? meter
        : time
      : (time ?? meter);
  if (!window) return null;
  return {
    pm: { id: source.pmId, number: source.code, name: source.title },
    work_order: { id: order.id, number: order.code },
    window,
    status: statusOf(window, today),
    missing_reading: meter !== null && reading === null,
  };
}

const RANK = { late: 0, at_risk: 1, upcoming: 3 };
const rankOf = (row: PmRecoveryRow) => (row.status ? RANK[row.status] : 2);
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function compareWindows(a: PmRecoveryWindow, b: PmRecoveryWindow): number {
  if (a.kind === "time" && b.kind === "time")
    return compareText(a.due_on, b.due_on);
  if (a.kind === b.kind) return 0;
  return a.kind === "time" ? -1 : 1;
}

function compareRows(a: PmRecoveryRow, b: PmRecoveryRow): number {
  return (
    rankOf(a) - rankOf(b) ||
    compareWindows(a.window, b.window) ||
    compareText(a.work_order.number ?? "", b.work_order.number ?? "") ||
    compareText(a.work_order.id, b.work_order.id)
  );
}

/**
 * The open PM work orders that need attention at the site's day `today`, one
 * row each. An ended cycle, such as an Overdue one that never had an order,
 * has no row: it stays in the period's history.
 */
export function pmRecoveryRows(
  jobs: readonly PmRecoveryJob[],
  today: string,
): PmRecoveryRow[] {
  const rows = new Map<string, PmRecoveryRow>();
  for (const job of jobs) {
    const row = rowOf(job, today);
    if (row) rows.set(row.work_order.id, row);
  }
  return [...rows.values()].sort(compareRows);
}

type Json = Record<string, unknown>;

function bad(what: string): never {
  throw new Error(`pm recovery: ${what}`);
}

const obj = (value: unknown, what: string): Json =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Json)
    : bad(what);
const str = (value: unknown, what: string): string =>
  typeof value === "string" ? value : bad(what);
const num = (value: unknown, what: string): number =>
  typeof value === "number" && Number.isFinite(value) ? value : bad(what);
const optStr = (value: unknown, what: string) =>
  value === null ? null : str(value, what);

function readWindow(value: unknown): PmRecoveryWindow {
  const w = obj(value, "window");
  if (w.kind === "time")
    return {
      kind: "time",
      due_on: str(w.due_on, "window.due_on"),
      from: str(w.from, "window.from"),
      through: str(w.through, "window.through"),
    };
  if (w.kind !== "meter") return bad("window.kind");
  return {
    kind: "meter",
    due: num(w.due, "window.due"),
    from: num(w.from, "window.from"),
    through: num(w.through, "window.through"),
    reading: w.reading === null ? null : num(w.reading, "window.reading"),
    unit: optStr(w.unit, "window.unit"),
  };
}

function readRow(value: unknown): PmRecoveryRow {
  const row = obj(value, "row");
  const pm = obj(row.pm, "pm");
  const order = obj(row.work_order, "work_order");
  const { status, missing_reading } = row;
  if (
    status !== null &&
    status !== "late" &&
    status !== "at_risk" &&
    status !== "upcoming"
  )
    return bad("status");
  if (typeof missing_reading !== "boolean") return bad("missing_reading");
  return {
    pm: {
      id: str(pm.id, "pm.id"),
      number: optStr(pm.number, "pm.number"),
      name: optStr(pm.name, "pm.name"),
    },
    work_order: {
      id: str(order.id, "work_order.id"),
      number: optStr(order.number, "work_order.number"),
    },
    window: readWindow(row.window),
    status,
    missing_reading,
  };
}

/** `GET /pm-compliance/recovery`, checked once where it arrives. Throws on any other shape. */
export function parsePmRecoveryAnswer(body: unknown): PmRecoveryAnswer {
  const b = obj(body, "answer");
  return {
    today: str(b.today, "today"),
    rows: Array.isArray(b.rows) ? b.rows.map(readRow) : bad("rows"),
  };
}
