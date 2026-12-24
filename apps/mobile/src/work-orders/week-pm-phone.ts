import { t } from "@hum/i18n/mobile";
import {
  type BacklogCard,
  dayLabel,
  siteClock,
  siteToday,
  spokenParts,
  type WeekPm,
  type WeekPmDaysWindow,
  type WeekPmFormat,
  type WeekPmLines,
  type WeekPmsHeld,
  type WorkOrder,
  weekPmCounts,
  weekPmGroupLines,
  weekPmLines,
  weekPmsAnswered,
  weekPmsFromSaved,
} from "@hum/session";
import type { Answer } from "../auth/api.ts";
import { numberText, readingText } from "../meters/copy.ts";
import type { IconName } from "../shell/icons.tsx";
import { estimateText } from "./week-hours.ts";
import type { SavedWeekPms } from "./week-pms-saved.ts";

/**
 * PMs in the planner's week on the phone (#533): the words the week puts
 * around the session's PM readings, the order group moves run in, and what
 * the week shows from the answer it holds.
 */

/** Readings as the phone writes them: `3,250 hr`, `14,450–14,550 hr`. */
export const weekPmFormat: WeekPmFormat = {
  reading: (value, unit) =>
    unit === null ? numberText(value) : readingText(value, unit),
  readingRange: (from, through, unit) => {
    const range = t("mobile.pms.meter.readingRange", {
      from: numberText(from),
      to: numberText(through),
    });
    return unit === null
      ? range
      : t("mobile.meters.numberUnit", { value: range, unit });
  },
};

/** `9 PMs due · 1 with no forecast` under the week label; nothing before the week's answer. */
export function weekPmMetaText(pms: readonly WeekPm[] | null): string | null {
  if (pms === null) return null;
  const { due: count, noForecast } = weekPmCounts(pms);
  const due = t("mobile.week-pm.meta", { count });
  return noForecast === 0
    ? due
    : t("mobile.week-pm.metaNoForecast", { due, count: noForecast });
}

/**
 * The empty week, shown only with no row in it. Its second line counts the
 * PMs due, and stays general until the week's answer comes.
 */
export function weekEmptyText(
  weekNumber: number,
  pms: readonly WeekPm[] | null,
): { title: string; body: string } {
  const count = pms === null ? null : weekPmCounts(pms).due;
  return {
    title: t("mobile.week-pm.emptyTitle", { week: weekNumber }),
    body:
      count === null
        ? t("mobile.week-pm.emptyWaiting")
        : count === 0
          ? t("mobile.week-pm.emptyNoneDue")
          : t("mobile.week-pm.emptyDue", { count }),
  };
}

/**
 * The pinned foot: `Backlog 5 · 4 PMs to place`, or `Backlog 5` for a role
 * that can't place. The no-forecast count is already under the week label.
 */
export function backlogFootText(
  cards: readonly Pick<BacklogCard, "pm">[],
  mayPlan: boolean,
): string {
  const count = cards.length;
  const pms = cards.filter((card) => card.pm !== null).length;
  if (!mayPlan || pms === 0) return t("mobile.week-pm.backlog", { count });
  return t("mobile.week-pm.backlogToPlace", {
    count,
    toPlace: t("mobile.week-pm.toPlace", { count: pms }),
  });
}

export type GroupAction = "chooseShift" | "move" | "back";

/** `both` is only for two; from three each one counts (`Move all 3`). */
export function groupActionText(action: GroupAction, count: number): string {
  const two = count === 2;
  switch (action) {
    case "chooseShift":
      return two
        ? t("mobile.week-pm.chooseShiftBoth")
        : t("mobile.week-pm.chooseShiftAll", { count });
    case "move":
      return two
        ? t("mobile.week-pm.moveBoth")
        : t("mobile.week-pm.moveAll", { count });
    case "back":
      return two
        ? t("mobile.week-pm.backBoth")
        : t("mobile.week-pm.backAll", { count });
  }
}

/** `WO-2556 and WO-2557`, `WO-1, WO-2 and WO-3`. */
export function codesText(codes: readonly string[]): string {
  if (codes.length < 2) return codes[0] ?? "";
  const head = codes.slice(0, -1);
  const list = head
    .slice(1)
    .reduce(
      (sum, next) => t("mobile.week-pm.codesList", { list: sum, next }),
      head[0] ?? "",
    );
  return t("mobile.week-pm.codesTwo", {
    first: list,
    last: codes.at(-1) ?? "",
  });
}

/** Move back's body: where the work leaves, and where its reason goes. */
export function backBodyText(
  codes: readonly string[],
  day: string,
  shift: string,
): string {
  return t("mobile.week-pm.backBody", {
    codes: codesText(codes),
    day: dayLabel(day),
    shift,
  });
}

/** Group moves and Back to backlog: only a role that may plan, and only while every member is Scheduled. */
export function groupActionsShown(
  orders: readonly Pick<WorkOrder, "status">[],
  mayPlan: boolean,
): boolean {
  return mayPlan && orders.every((order) => order.status === "scheduled");
}

export function hoursSpoken(hours: number): string {
  return estimateText(hours, true);
}

export const lowerFirst = (text: string) =>
  text.charAt(0).toLocaleLowerCase() + text.slice(1);

/**
 * A row's accessible name: `PM, Monthly grease, WO-2562, 1 hour, early
 * here, due Wed 23, on time from Sun 20`. Other work leads with its type.
 */
export function rowName(row: {
  kind: string;
  title: string;
  code: string;
  hours: number;
  status: string | null;
  reason: string | null;
  more?: readonly string[];
}): string {
  return spokenParts([
    row.kind,
    row.title,
    row.code,
    hoursSpoken(row.hours),
    ...(row.status ? [lowerFirst(row.status)] : []),
    ...(row.reason ? [lowerFirst(row.reason)] : []),
    ...(row.more ?? []),
  ]);
}

/** A group's accessible name: the count, the asset and the group reading. */
export function groupRowName(group: {
  kind: string;
  asset: string;
  hours: number;
  status: string | null;
  reason: string | null;
  more?: readonly string[];
}): string {
  return spokenParts([
    group.kind,
    group.asset,
    hoursSpoken(group.hours),
    ...(group.status ? [lowerFirst(group.status)] : []),
    ...(group.reason ? [lowerFirst(group.reason)] : []),
    ...(group.more ?? []),
  ]);
}

/** A colour from the shell's palette. */
export type ReadingTone =
  | "clear"
  | "clearText"
  | "focus"
  | "amber"
  | "amberText"
  | "textSecondary";

/**
 * How a reading draws: its icon and colours. Never colour alone; no
 * forecast is neutral, never amber.
 */
export function readingLook(
  lines: Pick<WeekPmLines, "reading" | "noForecast">,
): { icon: IconName; iconTone: ReadingTone; textTone: ReadingTone } | null {
  if (lines.noForecast)
    return {
      icon: "no-forecast",
      iconTone: "textSecondary",
      textTone: "textSecondary",
    };
  switch (lines.reading) {
    case "on_time":
      return {
        icon: "status-complete",
        iconTone: "clear",
        textTone: "clearText",
      };
    case "early":
      return { icon: "early", iconTone: "focus", textTone: "focus" };
    case "late":
      return { icon: "late", iconTone: "amber", textTone: "amberText" };
    default:
      return null;
  }
}

/**
 * The reading a placement would give (#533): one PM's line, or a group's.
 * None while a member has no answer, or with no forecast to read.
 */
export function placementReading(
  orderIds: readonly string[],
  pmOf: (id: string) => WeekPm | null,
  day: string,
  shared: WeekPmDaysWindow | null,
  weekStart: string,
): WeekPmLines | null {
  if (orderIds.length === 0) return null;
  const pms = orderIds.map(pmOf);
  const known = pms.filter((pm): pm is WeekPm => pm !== null);
  if (known.length !== pms.length) return null;
  const [only] = known;
  if (known.length === 1 && only) {
    const lines = weekPmLines(only, day, { weekStart });
    return lines.noForecast ? null : lines;
  }
  const lines = weekPmGroupLines(known, shared, day, { weekStart });
  return lines && { ...lines, noForecast: false };
}

/** `Week as loaded Sat 12 Dec, 09:42`, in the site's time. */
export function asLoadedText(at: number, timeZone: string): string {
  const when = new Date(at);
  return t("mobile.week-pm.asLoaded", {
    day: dayLabel(siteToday(when, timeZone)),
    time: siteClock(when, timeZone),
  });
}

export interface InTurn<E> {
  moved: string[];
  /** The first that didn't move, and why; the rest were not tried. */
  failed: { id: string; error: E } | null;
  untried: string[];
}

/** Moves a group one work order at a time, each its own write, stopping at the first refusal. */
export async function moveInTurn<E>(
  ids: readonly string[],
  move: (
    id: string,
  ) =>
    | Promise<{ ok: true } | { ok: false; error: E }>
    | { ok: true }
    | { ok: false; error: E },
): Promise<InTurn<E>> {
  const moved: string[] = [];
  for (const [i, id] of ids.entries()) {
    const res = await move(id);
    if (!res.ok)
      return {
        moved,
        failed: { id, error: res.error },
        untried: ids.slice(i + 1),
      };
    moved.push(id);
  }
  return { moved, failed: null, untried: [] };
}

/**
 * What a part-moved group says: `WO-2556 moved. WO-2557 did not move.`
 * then why. With nothing moved, only why.
 */
export function inTurnText(
  outcome: InTurn<unknown>,
  codeOf: (id: string) => string,
  why: string,
): string {
  if (outcome.failed === null || outcome.moved.length === 0) return why;
  const stayed = [outcome.failed.id, ...outcome.untried];
  return [
    t("mobile.week-pm.moved", { codes: codesText(outcome.moved.map(codeOf)) }),
    t("mobile.week-pm.notMoved", { codes: codesText(stayed.map(codeOf)) }),
    why,
  ].join(" ");
}

/**
 * Take an answer asked for `askedKey`, starting the shown week from what the
 * phone saved, so a failed reload keeps the saved answer on screen. A late
 * answer for another week changes nothing.
 */
export function weekPmsTake(
  held: WeekPmsHeld,
  shownKey: string,
  askedKey: string,
  saved: SavedWeekPms | null,
  res: Answer<WeekPm[], unknown>,
  at: number,
): WeekPmsHeld {
  if (askedKey !== shownKey) return held;
  return weekPmsAnswered(
    weekPmsFromSaved(held, shownKey, saved),
    shownKey,
    askedKey,
    res.kind === "ok" ? { ok: true, value: res.value, at } : { ok: false },
  );
}

/** What the week shows from the PM answer it holds (#533, offline decision). */
export type WeekPmsView =
  /** First load online with nothing held: the skeleton. */
  | { kind: "loading" }
  /** Nothing on the phone and the load failed: the error block. */
  | { kind: "failed" }
  /** Offline with nothing on the phone for the week. */
  | { kind: "offline_empty" }
  | {
      kind: "ready";
      /** Null shows every PM as an ordinary work order with no count. */
      pms: WeekPm[] | null;
      /** Offline, when the shown answer loaded. */
      asLoaded: number | null;
      /** A load failed with the week on the phone still shown: Try again. */
      retry: boolean;
    };

export function weekPmsViewOf({
  held,
  shownKey,
  online,
  hasWork,
}: {
  held: WeekPmsHeld;
  shownKey: string;
  online: boolean;
  /** The phone holds work orders for this week or its backlog. */
  hasWork: boolean;
}): WeekPmsView {
  const pms = held.key === shownKey ? held.pms : null;
  const failed = held.key === shownKey && held.failed;
  if (pms === null) {
    if (online && !failed) return { kind: "loading" };
    if (!hasWork) return { kind: online ? "failed" : "offline_empty" };
  }
  return {
    kind: "ready",
    pms,
    asLoaded: !online && pms !== null ? held.loadedAt : null,
    retry: online && failed,
  };
}
