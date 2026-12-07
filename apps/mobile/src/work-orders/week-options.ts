import type { WeekOption } from "./WeekParts";

/**
 * The week options menu. iOS shows its native sheet (`week-options.ios.ts`);
 * elsewhere this returns false and the screen shows `WeekOptionsSheet`.
 */
export function showWeekOptions(
  _title: string,
  _options: readonly WeekOption[],
  _note: string | null,
  _onPick: (id: WeekOption["id"]) => void,
): boolean {
  return false;
}
