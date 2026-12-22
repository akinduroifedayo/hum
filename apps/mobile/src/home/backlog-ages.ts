import {
  type BacklogOrder,
  daysBetween,
  type Priority,
  priorities,
  siteToday,
} from "@hum/session";
import { codeOf } from "../work-orders/model.ts";

export interface AgedJob {
  id: string;
  code: string;
  title: string;
  asset: string | null;
  priority: Priority;
  days: number;
}

export interface BacklogAges {
  /** Oldest first. */
  jobs: AgedJob[];
  /** Backlog jobs this phone holds no created date for: never zero days. */
  unknown: number;
}

export const AGE_BARS = 24;
export const OLDEST_SHOWN = 4;
export const TILES_MAX = 60;

/** Backlog's own jobs, dated by the work orders this phone synced. */
export function backlogAges(
  backlog: readonly BacklogOrder[],
  synced: readonly { id: string; created_at: string }[],
  today: string,
  timeZone: string,
): BacklogAges {
  const created = new Map(synced.map((order) => [order.id, order.created_at]));
  const jobs = backlog.flatMap((order): AgedJob[] => {
    const at = Date.parse(created.get(order.id) ?? "");
    if (Number.isNaN(at)) return [];
    return [
      {
        id: order.id,
        code: codeOf(order),
        title: order.title,
        asset: order.asset?.name ?? null,
        priority: order.priority,
        days: Math.max(
          0,
          daysBetween(siteToday(new Date(at), timeZone), today),
        ),
      },
    ];
  });
  return {
    jobs: jobs.sort(
      (a, b) =>
        b.days - a.days ||
        a.priority - b.priority ||
        a.code.localeCompare(b.code),
    ),
    unknown: backlog.length - jobs.length,
  };
}

/** The priorities Backlog holds now, each with its count. */
export const backlogLevels = (
  orders: readonly Pick<BacklogOrder, "priority">[],
): { level: Priority; count: number }[] =>
  priorities.flatMap((level) => {
    const count = orders.filter(({ priority }) => priority === level).length;
    return count > 0 ? [{ level, count }] : [];
  });

export const isUrgent = (priority: Priority): boolean => priority <= 2;

/** A bar's share of the chart's height; a job made today still shows. */
export const barShare = (days: number, oldest: number): number =>
  oldest <= 0 ? 0.08 : Math.max(0.08, days / oldest);

/** Tiles in rows of `across`; the last row is padded, so its tiles keep their width. */
export const tileRows = (tiles: readonly boolean[], across: number) =>
  Array.from({ length: Math.ceil(tiles.length / across) }, (_, row) => ({
    id: `row-${row}`,
    cells: Array.from({ length: across }, (_, column) => {
      const at = row * across + column;
      return { id: `tile-${at}`, met: tiles[at] ?? null };
    }),
  }));

/** One tile for each due PM, on time first; null when there are too many to count. */
export function complianceTiles(onTime: number, due: number): boolean[] | null {
  return due > TILES_MAX
    ? null
    : Array.from({ length: due }, (_, index) => index < onTime);
}
