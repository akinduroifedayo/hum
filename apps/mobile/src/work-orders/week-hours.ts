import { t } from "@hum/i18n/mobile";

/**
 * The week's hours on the phone, as they were entered. The session rounds to
 * one decimal, so a 15-minute job read `0.3 h` and a day of them didn't add
 * up; two decimals hold every quarter of an hour.
 */
export function exactHours(hours: number): string {
  const near = Number(hours.toFixed(2));
  return String(near === 0 ? hours : near);
}

/** `0.25 h`, or `No estimate` for work without one. */
export function estimateText(hours: number, spoken = false): string {
  if (hours <= 0) return t("mobile.week-hours.none");
  const count = Number(exactHours(hours));
  return spoken
    ? t("mobile.week-hours.spokenEstimate", { count })
    : t("mobile.week-hours.estimate", { count });
}

/** `14 / 12 h` */
export function capacityText(planned: number, available: number): string {
  return t("mobile.week-hours.capacity", {
    planned: exactHours(planned),
    available: exactHours(available),
  });
}

/** `+2 h` */
export function excessText(excess: number): string {
  return t("mobile.week-hours.excess", { hours: exactHours(excess) });
}

/** `3 h over` */
export function overText(excess: number): string {
  return t("mobile.week-hours.over", { hours: exactHours(excess) });
}
