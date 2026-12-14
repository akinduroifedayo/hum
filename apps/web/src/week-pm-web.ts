import { t } from "@hum/i18n/web";
import {
  type BacklogCard,
  dayLabel,
  formatHours,
  spokenParts,
  type WeekPm,
  type WeekPmDaysWindow,
  type WeekPmFormat,
  type WorkOrder,
  weekPmCounts,
  weekPmGroupReading,
  weekPmSharedText,
} from "@hum/session";
import { numberText, readingText } from "./meters-copy.ts";
import { readingRangeText } from "./pm-meter-copy.ts";

/**
 * PMs in the planner's week on the web (#533): the words the page puts
 * around the session's PM readings, and the order group moves run in.
 */

/** Readings as the web writes them: `3,250 hr`, `14,450–14,550 hr`. */
export const weekPmFormat: WeekPmFormat = {
  reading: (value, unit) =>
    unit === null ? numberText(value) : readingText(value, unit),
  readingRange: (from, through, unit) =>
    unit === null
      ? t("web.pm-meter.readingRange", {
          from: numberText(from),
          to: numberText(through),
        })
      : readingRangeText(from, through, unit),
};

/** `9 PM work orders due this week · 1 with no forecast`; nothing before the week's answer. */
export function weekPmMetaText(pms: readonly WeekPm[] | null): string | null {
  if (pms === null) return null;
  const { due: count, noForecast } = weekPmCounts(pms);
  const due = t("web.week-pm.meta", { count });
  return noForecast === 0
    ? due
    : t("web.week-pm.metaNoForecast", { due, count: noForecast });
}

/**
 * The grid's empty week, shown only with no tile on it. Its second line
 * counts the PMs due, and stays general until the week's answer comes.
 */
export function weekEmptyText(
  weekNumber: number,
  pms: readonly WeekPm[] | null,
): { title: string; body: string } {
  const count = pms === null ? null : weekPmCounts(pms).due;
  return {
    title: t("web.week-pm.emptyTitle", { week: weekNumber }),
    body:
      count === null
        ? t("web.week-pm.emptyWaiting")
        : count === 0
          ? t("web.week-pm.emptyNoneDue")
          : t("web.week-pm.emptyDue", { count }),
  };
}

/** The narrow Backlog row's second part: `4 PMs to place · 1 with no forecast`. */
export function backlogPmText(cards: readonly BacklogCard[]): string | null {
  const pms = cards.flatMap((card) => (card.pm ? [card.pm] : []));
  if (pms.length === 0) return null;
  const toPlace = t("web.week-pm.toPlace", { count: pms.length });
  const noForecast = pms.filter((pm) => pm.no_forecast !== null).length;
  return noForecast === 0
    ? toPlace
    : t("web.week-pm.toPlaceNoForecast", { toPlace, count: noForecast });
}

export type GroupAction = "chooseShift" | "move" | "back" | "open";

/** `both` is only for two; from three each one counts (`Move all 3`). */
export function groupActionText(action: GroupAction, count: number): string {
  const two = count === 2;
  switch (action) {
    case "chooseShift":
      return two
        ? t("web.week-pm.chooseShiftBoth")
        : t("web.week-pm.chooseShiftAll", { count });
    case "move":
      return two
        ? t("web.week-pm.moveBoth")
        : t("web.week-pm.moveAll", { count });
    case "back":
      return two
        ? t("web.week-pm.backBoth")
        : t("web.week-pm.backAll", { count });
    case "open":
      return two
        ? t("web.week-pm.openBoth")
        : t("web.week-pm.openAll", { count });
  }
}

/** `WO-2556 and WO-2557`, `WO-1, WO-2 and WO-3`. */
export function codesText(codes: readonly string[]): string {
  if (codes.length < 2) return codes[0] ?? "";
  const head = codes.slice(0, -1);
  const list = head
    .slice(1)
    .reduce(
      (sum, next) => t("web.week-pm.codesList", { list: sum, next }),
      head[0] ?? "",
    );
  return t("web.week-pm.codesTwo", { first: list, last: codes.at(-1) ?? "" });
}

/** Move back's body: where the work leaves, and where its reason goes. */
export function backBodyText(
  codes: readonly string[],
  day: string,
  shift: string,
): string {
  return t("web.week-pm.backBody", {
    codes: codesText(codes),
    day: dayLabel(day),
    shift,
  });
}

/** The PM a work order came from, for `Open PM`. */
export function pmIdOf(
  order: Pick<WorkOrder, "pm" | "pm_meter">,
): string | null {
  return order.pm?.id ?? order.pm_meter?.pm_id ?? null;
}

/** Group moves and back-to-backlog: only the Planner online, and only while every member is Scheduled. */
export function groupActionsShown(
  orders: readonly Pick<WorkOrder, "status">[],
  allowMutate: boolean,
): boolean {
  return allowMutate && orders.every((order) => order.status === "scheduled");
}

/**
 * The opened group's note: `Shared window Tue 15 – Sat 19 Dec. Placed on Wed
 * 16 Dec, both are on time.` Mixed or unreadable members leave the reading
 * to the line above it.
 */
export function groupNoteText(
  pms: readonly WeekPm[],
  shared: WeekPmDaysWindow | null,
  day: string,
  weekStart: string,
): string {
  const sharedText = weekPmSharedText(shared, { weekStart, sheet: true });
  const reading = weekPmGroupReading(pms, day);
  const params = { shared: sharedText, day: dayLabel(day) };
  if (!reading?.allOnTime) return t("web.week-pm.placed", params);
  return pms.length === 2
    ? t("web.week-pm.placedBoth", params)
    : t("web.week-pm.placedAll", { ...params, count: pms.length });
}

export function countedOnceText(hours: readonly number[]): string {
  const parts = hours
    .map((h) => `${formatHours(h)} h`)
    .reduce((sum, next) => t("web.week-pm.plus", { sum, next }));
  return t("web.week-pm.counted", { parts });
}

export function hoursSpoken(hours: number): string {
  return t("web.week-pm.hoursSpoken", { count: Number(formatHours(hours)) });
}

const lowerFirst = (text: string) =>
  text.charAt(0).toLocaleLowerCase() + text.slice(1);

/**
 * A PM tile's accessible name: `PM, Monthly grease, Case Sealer CS-3,
 * WO-2562, 1 hour, early here, due Wed 23, on time from Sun 20`.
 */
export function pmTileName(tile: {
  kind: string;
  title: string;
  code: string;
  hours: number;
  status: string | null;
  reason: string;
}): string {
  return spokenParts([
    tile.kind,
    tile.title,
    tile.code,
    hoursSpoken(tile.hours),
    ...(tile.status ? [lowerFirst(tile.status)] : []),
    lowerFirst(tile.reason),
  ]);
}

/** A group's accessible name: the count, the asset and the group reading. */
export function groupTileName(group: {
  kind: string;
  asset: string;
  hours: number;
  status: string | null;
  reason: string | null;
}): string {
  return spokenParts([
    group.kind,
    group.asset,
    hoursSpoken(group.hours),
    ...(group.status ? [lowerFirst(group.status)] : []),
    ...(group.reason ? [lowerFirst(group.reason)] : []),
  ]);
}

export interface InTurn<E> {
  moved: string[];
  /** The first that didn't move, and why; the rest were not tried. */
  failed: { id: string; error: E } | null;
  untried: string[];
}

/** Moves a group one work order at a time, stopping at the first refusal. */
export async function moveInTurn<E>(
  ids: readonly string[],
  move: (id: string) => Promise<{ ok: true } | { ok: false; error: E }>,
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
    t("web.week-pm.moved", { codes: codesText(outcome.moved.map(codeOf)) }),
    t("web.week-pm.notMoved", { codes: codesText(stayed.map(codeOf)) }),
    why,
  ].join(" ");
}
