import {
  type BacklogOrder,
  daysBetween,
  type Priority,
  siteToday,
  type TitleBy,
} from "@hum/session";
import { codeOf } from "../work-orders/model.ts";

export interface BacklogJob extends TitleBy {
  id: string;
  code: string;
  title: string;
  asset: string | null;
  priority: Priority;
}

export interface AgedJob extends BacklogJob {
  days: number;
}

export interface BacklogAges {
  /** Oldest first. */
  jobs: AgedJob[];
  /** Backlog jobs this phone holds no created date for: never zero days. */
  unknown: BacklogJob[];
}

export const OLDEST_SHOWN = 4;

const byPriority = (a: BacklogJob, b: BacklogJob) =>
  a.priority - b.priority || a.code.localeCompare(b.code);

/** Backlog's own jobs, dated by the work orders this phone synced. */
export function backlogAges(
  backlog: readonly BacklogOrder[],
  synced: readonly { id: string; created_at: string }[],
  today: string,
  timeZone: string,
): BacklogAges {
  const created = new Map(synced.map((order) => [order.id, order.created_at]));
  const jobs: AgedJob[] = [];
  const unknown: BacklogJob[] = [];
  for (const order of backlog) {
    const job: BacklogJob = {
      id: order.id,
      code: codeOf(order),
      title: order.title,
      ...(order.title_by && { title_by: order.title_by }),
      asset: order.asset?.name ?? null,
      priority: order.priority,
    };
    const at = Date.parse(created.get(order.id) ?? "");
    if (Number.isNaN(at)) unknown.push(job);
    else
      jobs.push({
        ...job,
        days: Math.max(
          0,
          daysBetween(siteToday(new Date(at), timeZone), today),
        ),
      });
  }
  return {
    jobs: jobs.sort((a, b) => b.days - a.days || byPriority(a, b)),
    unknown: unknown.sort(byPriority),
  };
}

export type BacklogSplit = "all" | "high" | "other";

export const isHighPriority = ({ priority }: { priority: Priority }): boolean =>
  priority <= 2;

export const splitBacklog = <T extends { priority: Priority }>(
  jobs: readonly T[],
  split: BacklogSplit,
): T[] =>
  jobs.filter(
    (job) => split === "all" || isHighPriority(job) === (split === "high"),
  );

/** The four ages Home sorts a backlog into, in whole days. */
export const homeAges = [
  { id: "week", from: 0, to: 7 },
  { id: "fortnight", from: 8, to: 14 },
  { id: "month", from: 15, to: 30 },
  { id: "older", from: 31, to: null },
] as const;
export type HomeAge = (typeof homeAges)[number]["id"];

export interface AgeRow {
  age: (typeof homeAges)[number];
  /** The work orders this row counts and lists, oldest first. */
  jobs: AgedJob[];
  /** Shares of the longest bar in the whole backlog, so a split keeps the scale. */
  highShare: number;
  otherShare: number;
}

const inAge =
  ({ from, to }: AgeRow["age"]) =>
  ({ days }: AgedJob) =>
    days >= from && (to === null || days <= to);

/** Every age in order, an empty one included. */
export function ageRows(
  jobs: readonly AgedJob[],
  split: BacklogSplit,
): AgeRow[] {
  const longest = Math.max(
    1,
    ...homeAges.map((age) => jobs.filter(inAge(age)).length),
  );
  const kept = splitBacklog(jobs, split);
  return homeAges.map((age) => {
    const own = kept.filter(inAge(age));
    const high = own.filter(isHighPriority).length;
    return {
      age,
      jobs: own,
      highShare: high / longest,
      otherShare: (own.length - high) / longest,
    };
  });
}

/** One age's own work orders, or every one with unknown ages last. */
export function listedBacklog(
  ages: BacklogAges,
  split: BacklogSplit,
  age: HomeAge | null,
): (BacklogJob & { days: number | null })[] {
  const open = ageRows(ages.jobs, split).find((row) => row.age.id === age);
  if (open) return open.jobs;
  return [
    ...splitBacklog(ages.jobs, split),
    ...splitBacklog(ages.unknown, split).map((job) => ({ ...job, days: null })),
  ];
}
