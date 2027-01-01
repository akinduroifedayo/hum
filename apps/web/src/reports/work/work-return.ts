import type { WorkMovePlace } from "@hum/session/work-movement";
import type { OpenerPlace, RecordPlace } from "../record-place.ts";

export const moveKey = ({ id, index }: WorkMovePlace): string =>
  `${id}:${index}`;

/** The job a person opened, and how much of the list was drawn. */
export interface WorkReturn extends RecordPlace {
  all: boolean;
  /** Who opened it, at which site, and the dates, filters, kind and row it was opened from. */
  where: string;
  /** Where its row stands in the list, however much is above it. */
  move: WorkMovePlace;
  /** How many rows were read below it, so it can sit where it was on screen. */
  below: number;
  /** The figure whose drawer it was in. */
  opener: OpenerPlace | null;
}

/**
 * The place goes in the report's own history entry, as Going back's stamps do
 * (#768), so every Back and Forward to it finds its row again, after a reload
 * too. It holds ids and positions, and nothing a record says.
 */
const KEY = "humWorkReturn";
type State = Record<string, unknown>;
const isObject = (v: unknown): v is State =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string";
const isNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);

interface Page {
  navigation?: { activation?: { navigationType?: string } | null };
}

/**
 * Whether Back, Forward or a reload loaded this page, not a link or the same
 * address entered again, which can keep the entry's state too.
 */
export function isReturning(
  { navigation }: Page = window as Page,
  loads: PerformanceEntryList = performance.getEntriesByType("navigation"),
): boolean {
  const how = navigation?.activation?.navigationType;
  if (how) return how === "traverse" || how === "reload";
  return loads.some(
    (entry) =>
      "type" in entry &&
      (entry.type === "back_forward" || entry.type === "reload"),
  );
}

/** An entry's state with this place in it, or with none. */
export function withReturn(state: unknown, place: WorkReturn | null): State {
  const { [KEY]: _, ...rest } = isObject(state) ? state : {};
  return place ? { ...rest, [KEY]: place } : rest;
}

/**
 * A job's own entry says it was opened from the Work report, which is the entry
 * before it. Forward to it, or a page load there, has its link back again.
 */
const JOB = "humWorkJob";
export interface OpenedJob {
  site: string;
  order: string;
  /** The reader and their roles, as `accessKey` has them. */
  reader: string;
}
export const withJob = (
  state: unknown,
  { site, order, reader }: OpenedJob,
): State => ({
  ...(isObject(state) ? state : {}),
  [JOB]: { site, order, reader },
});
export function openedJob(state: unknown, job: OpenedJob): boolean {
  const kept = isObject(state) ? state[JOB] : null;
  return (
    isObject(kept) &&
    kept.site === job.site &&
    kept.order === job.order &&
    kept.reader === job.reader
  );
}

export const hasReturn = (state: unknown) => isObject(state) && KEY in state;

/** The place an entry holds for the report as asked for now, by this reader. */
export function readReturn(state: unknown, where: string): WorkReturn | null {
  const raw = isObject(state) ? state[KEY] : null;
  if (!isObject(raw) || raw.where !== where || !isObject(raw.move)) return null;
  const { record, top, all, below, opener } = raw;
  const { id, at, index } = raw.move;
  if (!isText(record) || !isNumber(top) || !isNumber(below)) return null;
  if (!isText(id) || !isNumber(index) || (at !== null && !isText(at)))
    return null;
  const from =
    isObject(opener) &&
    isText(opener.opens) &&
    isNumber(opener.nth) &&
    isNumber(opener.top)
      ? { opens: opener.opens, nth: opener.nth, top: opener.top }
      : null;
  return {
    record,
    top,
    all: all === true,
    where,
    move: { id, at, index },
    below,
    opener: from,
  };
}

/** How many jobs a list draws: enough for the row a person comes back to. */
export function jobsDrawn(
  rows: readonly string[],
  fit: number,
  open: boolean,
  back: WorkReturn | null,
): number {
  const further = back !== null && rows.indexOf(back.record) >= fit;
  return open || back?.all || further
    ? rows.length
    : Math.min(fit, rows.length);
}

/**
 * Whether the row a person comes back to is there. The list kept from before
 * can hold it at once; only a list read since can say that it's gone.
 */
export const backTo = (
  back: WorkReturn,
  rows: readonly string[],
  readSince: boolean,
): "there" | "waiting" | "gone" =>
  rows.includes(back.record) ? "there" : readSince ? "gone" : "waiting";
