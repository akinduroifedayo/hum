import { t } from "@hum/i18n/web-ui";
import { type CalendarDate, parseDate } from "@internationalized/date";

/**
 * What the date and time fields read, keep and say (DESIGN.md › Dates and
 * times). A day is the `YYYY-MM-DD` string a native date input gives, a time
 * its `HH:MM`; neither ever passes through a clock or a time zone here.
 */

/** A day the calendar can show, or null: empty, not a day, or a year under 1000. */
export function readDay(day: string | null | undefined): CalendarDate | null {
  if (!day || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(day)) return null;
  try {
    return parseDate(day);
  } catch {
    return null;
  }
}

/** The field's parts: none filled, some, or a whole day. */
export interface Typed {
  kind: "empty" | "part" | "full";
  /** The day once it is whole, `""` until then, as a native input gives. */
  day: string;
}

export const typedFrom = (value: string): Typed => {
  const day = readDay(value)?.toString() ?? "";
  return { kind: day ? "full" : "empty", day };
};

interface Part {
  type: string;
  text: string;
  value?: number | null | undefined;
  isPlaceholder: boolean;
}

/** Reads the parts as typed. A year still being typed (`202`) is not a day. */
export function typedDay(parts: readonly Part[]): Typed {
  const filled = new Map(
    parts
      .filter((part) => !part.isPlaceholder)
      .map((part) => [part.type, part.value]),
  );
  const [year, month, day] = ["year", "month", "day"].map((type) =>
    filled.get(type),
  );
  if (year === undefined && month === undefined && day === undefined)
    return { kind: "empty", day: "" };
  const two = (part: number | null | undefined) =>
    String(part ?? 0).padStart(2, "0");
  const whole = readDay(`${year}-${two(month)}-${two(day)}`);
  return whole
    ? { kind: "full", day: whole.toString() }
    : { kind: "part", day: "" };
}

/** A limit in words: `23 Dec`, with the year when it isn't the year of `today`. */
export function dayWords(day: string, today: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    ...(day.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }),
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00Z`));
}

/** What is wrong with the field as it stands, or null. */
export function dayProblem({
  typed,
  min,
  max,
  isRequired,
  today,
}: {
  typed: Typed;
  min?: string | undefined;
  max?: string | undefined;
  isRequired: boolean;
  today: string;
}): string | null {
  if (typed.kind === "part") return t("web-ui.date.incomplete");
  if (typed.kind === "empty")
    return isRequired ? t("web-ui.date.missing") : null;
  if (min && typed.day < min)
    return t("web-ui.date.tooEarly", { day: dayWords(min, today) });
  if (max && typed.day > max)
    return t("web-ui.date.tooLate", { day: dayWords(max, today) });
  return null;
}

/** Whether a day falls in a pair of dates, ends included. */
export function isBetween(
  day: string,
  from: string | undefined,
  to: string | undefined,
): boolean {
  return Boolean(from && to && from <= day && day <= to);
}

/** A native date-and-time value (`YYYY-MM-DDTHH:MM`) in its two parts. */
export function splitDateTime(value: string) {
  const [day = "", time = ""] = value.split("T");
  return { day, time };
}

/** The two parts as one value, `""` until both are whole. */
export const joinDateTime = ({ day, time }: { day: string; time: string }) =>
  day && time ? `${day}T${time}` : "";
