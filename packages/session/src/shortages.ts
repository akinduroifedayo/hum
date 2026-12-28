import { openingBacklogView } from "./backlog-report.ts";
import {
  type MonitorReading,
  type MonitorStockItem,
  parseMonitorPart,
  parseMonitorReading,
  parseMonitorStoreroom,
} from "./monitor.ts";
import { amount, list, object, str, strOrNull, unreadable } from "./parse.ts";
import { titleByOf } from "./words-by.ts";
import { isWorkOrderStatus } from "./work-order-lifecycle.ts";
import type { WorkOrder } from "./work-orders.ts";

type JobName = Pick<WorkOrder, "code" | "title" | "title_by" | "status">;

/** `job_short`: neither out nor below its minimum, but a job still lacks some. */
export type ShortageKind = "stockout" | "low_stock" | "job_short";

export interface ShortageJob extends JobName {
  id: string;
  scheduled_day: string | null;
  units: number;
}

export interface Shortage {
  kind: ShortageKind;
  part: MonitorStockItem["part"];
  /** Null for a planned part that had no bin when its job was made. */
  storeroom: MonitorStockItem["storeroom"] | null;
  bins: string[];
  on_hand: number;
  available: number;
  on_order: number;
  minimum: number | null;
  /** Only the jobs the reader may see. */
  jobs: ShortageJob[];
}

/** A job due by today with reserved parts still to pick. */
export interface ShortageKit extends JobName {
  work_order_id: string;
  scheduled_day: string;
  /** Reservation lines with parts to pick, and with parts short. */
  lines: number;
  short: number;
}

export interface ShortageDeliveryLine {
  part_id: string;
  /** Null for a direct purchase, which never enters stock. */
  storeroom_id: string | null;
  due: number;
  expected_date: string | null;
}

export interface ShortageDelivery {
  id: string;
  kind: "order" | "allocation";
  code: string;
  vendor: string;
  lines: ShortageDeliveryLine[];
}

export interface ShortageBoard {
  today: string;
  shortages: Shortage[];
  kits: ShortageKit[];
  /** Null when the reader may not see purchases, which isn't "none". */
  deliveries: ShortageDelivery[] | null;
}

export const shortagesPath = (site: string): string =>
  `/api/sites/${encodeURIComponent(site)}/monitor/shortages`;

function parseJobName(job: Record<string, unknown>): JobName {
  const { status } = job;
  if (!isWorkOrderStatus(status)) return unreadable("job.status");
  return {
    code: strOrNull(job.code, "job.code"),
    title: str(job.title, "job.title"),
    ...titleByOf(job),
    status,
  };
}

function parseJob(value: unknown): ShortageJob {
  const job = object(value, "job");
  return {
    id: str(job.id, "job.id"),
    ...parseJobName(job),
    scheduled_day: strOrNull(job.scheduled_day, "job.scheduled_day"),
    units: amount(job.units, "job.units"),
  };
}

function parseShortage(value: unknown): Shortage {
  const item = object(value, "shortage");
  const { kind } = item;
  if (kind !== "stockout" && kind !== "low_stock" && kind !== "job_short")
    return unreadable("shortage.kind");
  return {
    kind,
    part: parseMonitorPart(item.part),
    storeroom:
      item.storeroom === null ? null : parseMonitorStoreroom(item.storeroom),
    bins: list(item.bins, "shortage.bins").map((bin) => str(bin, "bin")),
    on_hand: amount(item.on_hand, "shortage.on_hand"),
    available: amount(item.available, "shortage.available"),
    on_order: amount(item.on_order, "shortage.on_order"),
    minimum:
      item.minimum === null ? null : amount(item.minimum, "shortage.minimum"),
    jobs: list(item.jobs, "shortage.jobs").map(parseJob),
  };
}

function parseKit(value: unknown): ShortageKit {
  const kit = object(value, "kit");
  return {
    work_order_id: str(kit.work_order_id, "kit.work_order_id"),
    ...parseJobName(kit),
    scheduled_day: str(kit.scheduled_day, "kit.scheduled_day"),
    lines: amount(kit.lines, "kit.lines"),
    short: amount(kit.short, "kit.short"),
  };
}

function parseDelivery(value: unknown): ShortageDelivery {
  const delivery = object(value, "delivery");
  const { kind } = delivery;
  if (kind !== "order" && kind !== "allocation")
    return unreadable("delivery.kind");
  return {
    id: str(delivery.id, "delivery.id"),
    kind,
    code: str(delivery.code, "delivery.code"),
    vendor: str(delivery.vendor, "delivery.vendor"),
    lines: list(delivery.lines, "delivery.lines").map((each) => {
      const line = object(each, "line");
      return {
        part_id: str(line.part_id, "line.part_id"),
        storeroom_id: strOrNull(line.storeroom_id, "line.storeroom_id"),
        due: amount(line.due, "line.due"),
        expected_date: strOrNull(line.expected_date, "line.expected_date"),
      };
    }),
  };
}

function parseBoard(value: unknown): ShortageBoard {
  const board = object(value, "shortages");
  return {
    today: str(board.today, "today"),
    shortages: list(board.shortages, "shortages").map(parseShortage),
    kits: list(board.kits, "kits").map(parseKit),
    deliveries:
      board.deliveries === null
        ? null
        : list(board.deliveries, "deliveries").map(parseDelivery),
  };
}

/** Throws on an answer for another site, or one it can't read. */
export const parseShortageReading = (
  body: unknown,
  site: string,
): MonitorReading<ShortageBoard> =>
  parseMonitorReading(
    body,
    { site, filters: openingBacklogView.filters },
    parseBoard,
  );

export type NextDelivery =
  | { state: "expected"; on: string }
  /** Something is on its way, with no date recorded. */
  | { state: "unknown" }
  | { state: "none" }
  | { state: "withheld" };

export interface ShortageOrder extends Omit<ShortageDelivery, "lines"> {
  due: number;
  /** The earliest recorded. */
  expected_date: string | null;
}

export interface ShortageRow extends Shortage {
  key: string;
  /** The jobs due by today. */
  jobs_today: number;
  delivery: NextDelivery;
  orders: ShortageOrder[] | null;
}

export interface ShortageView {
  stockouts: ShortageRow[];
  low_stock: ShortageRow[];
  job_short: ShortageRow[];
  /** Each job once, however many parts it lacks. */
  affected_jobs: number;
  kits: ShortageKit[];
  /** Every order still due, soonest first and undated last. */
  orders: ShortageOrder[] | null;
  receipts: { due: ShortageOrder[]; undated: ShortageOrder[] } | null;
  /** Everything was read and there is nothing to show. */
  empty: boolean;
}

function orderOf(
  { lines: _, ...order }: ShortageDelivery,
  lines: readonly ShortageDeliveryLine[],
): ShortageOrder[] {
  if (lines.length === 0) return [];
  const dates = lines.flatMap(({ expected_date }) => expected_date ?? []);
  return [
    {
      ...order,
      due: lines.reduce((sum, line) => sum + line.due, 0),
      expected_date: dates.sort()[0] ?? null,
    },
  ];
}

function bySoonest(a: ShortageOrder, b: ShortageOrder): number {
  if (a.expected_date === b.expected_date) return 0;
  if (a.expected_date === null) return 1;
  if (b.expected_date === null) return -1;
  return a.expected_date < b.expected_date ? -1 : 1;
}

const supplies = (line: ShortageDeliveryLine, item: Shortage): boolean =>
  line.part_id === item.part.id &&
  line.storeroom_id !== null &&
  (item.storeroom === null || item.storeroom.id === line.storeroom_id);

function nextDelivery(orders: readonly ShortageOrder[] | null): NextDelivery {
  if (orders === null) return { state: "withheld" };
  const [soonest] = orders;
  if (!soonest) return { state: "none" };
  return soonest.expected_date === null
    ? { state: "unknown" }
    : { state: "expected", on: soonest.expected_date };
}

export function shortageView({
  today,
  shortages,
  kits,
  deliveries,
}: ShortageBoard): ShortageView {
  const incoming = (wanted: (line: ShortageDeliveryLine) => boolean) =>
    deliveries
      ?.flatMap((each) => orderOf(each, each.lines.filter(wanted)))
      .sort(bySoonest) ?? null;
  const rows = shortages
    .map((item): ShortageRow => {
      const orders = incoming((line) => supplies(line, item));
      return {
        ...item,
        key: `shortage:${item.part.id}:${item.storeroom?.id ?? ""}`,
        jobs_today: item.jobs.filter(
          ({ scheduled_day }) =>
            scheduled_day !== null && scheduled_day <= today,
        ).length,
        delivery: nextDelivery(orders),
        orders,
      };
    })
    .sort((a, b) => Number(b.jobs_today > 0) - Number(a.jobs_today > 0));
  const orders = incoming(() => true);
  const receipts = orders && {
    due: orders.filter(
      ({ expected_date }) => expected_date !== null && expected_date <= today,
    ),
    undated: orders.filter(({ expected_date }) => expected_date === null),
  };
  const of = (kind: ShortageKind) => rows.filter((row) => row.kind === kind);
  return {
    stockouts: of("stockout"),
    low_stock: of("low_stock"),
    job_short: of("job_short"),
    affected_jobs: new Set(
      rows.flatMap(({ jobs }) => jobs.map((job) => job.id)),
    ).size,
    kits,
    orders,
    receipts,
    empty:
      rows.length === 0 &&
      kits.length === 0 &&
      receipts?.due.length === 0 &&
      receipts.undated.length === 0,
  };
}

/** Every row's key, in the order a person reads them. */
export function shortageRowKeys(view: ShortageView): string[] {
  const receipts = view.receipts
    ? [...view.receipts.due, ...view.receipts.undated]
    : [];
  return [
    ...[...view.stockouts, ...view.low_stock, ...view.job_short].map(
      ({ key }) => key,
    ),
    ...view.kits.map((kit) => `kit:${kit.work_order_id}`),
    ...receipts.map((order) => `receipt:${order.id}`),
  ];
}
