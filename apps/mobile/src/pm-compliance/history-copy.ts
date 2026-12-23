import { t } from "@hum/i18n/mobile";
import type { PmCompliancePeriod } from "@hum/session";
import { datesText, dayText } from "./copy.ts";

export const periodDates = (row: PmCompliancePeriod): string =>
  row.from === row.to ? dayText(row.from, false) : datesText(row.from, row.to);

export const periodResult = (row: PmCompliancePeriod): string =>
  row.due
    ? t("mobile.pmHistory.compare", { onTime: row.on_time, due: row.due })
    : t("mobile.pmHistory.noDue");

/** The columns of a period's exact figures. */
export const periodHead = [
  t("mobile.pmHistory.onTime"),
  t("mobile.pmHistory.missed"),
  t("mobile.charts.due"),
  t("mobile.charts.rate"),
];

export const soFar = (value: string): string =>
  t("mobile.charts.valueSoFar", { value });
