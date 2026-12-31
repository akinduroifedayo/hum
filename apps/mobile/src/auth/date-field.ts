import { t } from "@hum/i18n/mobile";
import { dayWithYear, isDay } from "@hum/session";
import { iconSize, spacing } from "@hum/tokens";
import { largeTextScale, longestWordWidth } from "../shell/layout.ts";

/** The first and last day a picker offers. */
export interface DayLimits {
  minimum?: string;
  maximum?: string;
}

/** The day a picker opens on: the one chosen, else today, inside its limits. */
export function openingDay({
  value,
  today,
  minimum,
  maximum,
}: DayLimits & { value: string; today: string }): string {
  const day = isDay(value) ? value : today;
  if (minimum && day < minimum) return minimum;
  if (maximum && day > maximum) return maximum;
  return day;
}

/** A letter of a date or of `Clear`, in em: a little over Geist's own year. */
const letter = 0.64;
const months = Array.from({ length: 12 }, (_, m) =>
  String(m + 1).padStart(2, "0"),
);

/**
 * The narrowest a date's button can be with each word whole: its icon and
 * padding, and the longest word any date has, so another day moves nothing.
 */
export function dateRoom(size: number, fontScale: number): number {
  // The first of each month in 2026 falls on every weekday.
  const words = months.map((m) => dayWithYear(`2026-${m}-01`)).join(" ");
  return Math.ceil(
    spacing.lg * 2 +
      iconSize.standard +
      spacing.sm +
      longestWordWidth(words, size * fontScale, letter),
  );
}

/**
 * Whether a date and its clock go side by side: from 400 wide, below large
 * text, and with room for each word of the date beside `Clear`. It counts
 * `Clear` even where there is none, so the pairs of one form agree and
 * clearing a date moves nothing.
 */
export function datesSideBySide({
  width,
  size,
  fontScale,
}: {
  /** The window's, inside the side insets. */
  width: number;
  size: number;
  fontScale: number;
}): boolean {
  // Android can report a phone 400 wide as 399.99999.
  const whole = Math.round(width);
  if (whole < 400 || fontScale >= largeTextScale) return false;
  const clear =
    longestWordWidth(t("mobile.date.clear"), size * fontScale, letter) +
    spacing.md * 2;
  const field = (whole - spacing.lg * 2 - spacing.md) / 2;
  return field >= dateRoom(size, fontScale) + clear;
}

/** The pickers edit a calendar day, held at local noon. */
export const atNoon = (day: string) => new Date(`${day}T12:00:00`);
