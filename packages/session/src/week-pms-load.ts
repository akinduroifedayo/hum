import type { WeekPm } from "./week-pms.ts";

/**
 * The week's PM answer as the planner holds it (#533): one per site and
 * week. A failed reload keeps the last good answer; nothing shows before
 * the first one. The phone also starts from the answer it saved, and says
 * when that answer loaded.
 */
export interface WeekPmsHeld {
  key: string;
  pms: WeekPm[] | null;
  failed: boolean;
  /** When the held answer loaded, in ms, when the caller said so. */
  loadedAt: number | null;
}

export const weekPmsKey = (siteId: string, weekStart: string) =>
  `${siteId}:${weekStart}`;

export const weekPmsStart = (key: string): WeekPmsHeld => ({
  key,
  pms: null,
  failed: false,
  loadedAt: null,
});

/**
 * Take an answer asked for `askedKey` while `shownKey` is on screen. A late
 * answer for another week changes nothing.
 */
export function weekPmsAnswered(
  held: WeekPmsHeld,
  shownKey: string,
  askedKey: string,
  answer: { ok: true; value: WeekPm[]; at?: number } | { ok: false },
): WeekPmsHeld {
  if (askedKey !== shownKey) return held;
  const same = held.key === shownKey;
  return answer.ok
    ? {
        key: shownKey,
        pms: answer.value,
        failed: false,
        loadedAt: answer.at ?? null,
      }
    : {
        key: shownKey,
        pms: same ? held.pms : null,
        failed: true,
        loadedAt: same ? held.loadedAt : null,
      };
}

/**
 * Start the shown week from an answer saved on the device, unless an answer
 * for that week is already held. A saved answer never replaces a newer one.
 */
export function weekPmsFromSaved(
  held: WeekPmsHeld,
  shownKey: string,
  saved: { pms: WeekPm[]; savedAt: number } | null,
): WeekPmsHeld {
  if (held.key === shownKey && held.pms !== null) return held;
  if (saved)
    return {
      key: shownKey,
      pms: saved.pms,
      failed: false,
      loadedAt: saved.savedAt,
    };
  return held.key === shownKey ? held : weekPmsStart(shownKey);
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
