import type { WeekPm } from "@hum/session";

/**
 * The week's PM answer as the planner holds it (#533): one per site and
 * week. A failed reload keeps the last good answer; nothing shows before
 * the first one.
 */
export interface WeekPmsHeld {
  key: string;
  pms: WeekPm[] | null;
  failed: boolean;
}

export const weekPmsKey = (siteId: string, weekStart: string) =>
  `${siteId}:${weekStart}`;

export const weekPmsStart = (key: string): WeekPmsHeld => ({
  key,
  pms: null,
  failed: false,
});

/**
 * Take an answer asked for `askedKey` while `shownKey` is on screen. A late
 * answer for another week changes nothing.
 */
export function weekPmsAnswered(
  held: WeekPmsHeld,
  shownKey: string,
  askedKey: string,
  answer: { ok: true; value: WeekPm[] } | { ok: false },
): WeekPmsHeld {
  if (askedKey !== shownKey) return held;
  const last = held.key === shownKey ? held.pms : null;
  return answer.ok
    ? { key: shownKey, pms: answer.value, failed: false }
    : { key: shownKey, pms: last, failed: true };
}

/**
 * What the shown week reads with: its PMs, or null until its first answer,
 * and whether that first answer failed.
 */
export function weekPmsShown(
  held: WeekPmsHeld,
  shownKey: string,
): { pms: WeekPm[] | null; failed: boolean } {
  if (held.key !== shownKey) return { pms: null, failed: false };
  return { pms: held.pms, failed: held.failed && held.pms === null };
}
