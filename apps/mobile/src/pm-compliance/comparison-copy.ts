import { t } from "@hum/i18n/mobile";
import type { PmComplianceChange, PmComplianceTrendPoint } from "@hum/session";
import { dayText } from "./copy.ts";

export const comparisonCopy = {
  title: t("mobile.pmCompare.title"),
  basis: t("mobile.pmCompare.basis"),
  current: t("mobile.pmCompare.current"),
  previous: t("mobile.pmCompare.previous"),
  byDate: {
    current: t("mobile.pmCompare.currentByDate"),
    previous: t("mobile.pmCompare.previousByDate"),
  },
};

export function comparisonChangeText(change: PmComplianceChange): string {
  switch (change.kind) {
    case "points": {
      const count = Math.abs(change.points);
      if (count === 0) return t("mobile.pmCompare.same");
      return change.points > 0
        ? t("mobile.pmCompare.up", { count })
        : t("mobile.pmCompare.down", { count });
    }
    case "no_history":
      return change.recorded_from === null
        ? t("mobile.pmCompare.noHistoryYet")
        : t("mobile.pmCompare.noHistory", {
            date: dayText(change.recorded_from),
          });
    case "partial_history":
      return t("mobile.pmCompare.partialHistory", {
        date: dayText(change.recorded_from),
      });
    case "nothing_due_now":
      return t("mobile.pmCompare.nothingDueNow");
    case "nothing_due_before":
      return t("mobile.pmCompare.nothingDueBefore");
  }
}

export function comparisonCountsText(
  { period, rate, recorded }: PmComplianceTrendPoint,
  leftOut = 0,
): string {
  const counts =
    rate !== null
      ? t("mobile.pmHistory.compare", {
          onTime: period.on_time,
          due: period.due,
        })
      : recorded
        ? t("mobile.pmHistory.noDue")
        : t("mobile.pmCompare.noRecords");
  return leftOut > 0
    ? `${counts} · ${t("mobile.pm-compliance.rowLeftOut", { count: leftOut })}`
    : counts;
}
