import { isDay } from "@hum/session";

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

/** The pickers edit a calendar day, held at local noon. */
export const atNoon = (day: string) => new Date(`${day}T12:00:00`);
