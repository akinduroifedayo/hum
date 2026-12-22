import { t } from "@hum/i18n/web";
import type { PmComplianceChange, PmComplianceTrendPoint } from "@hum/session";
import { pmComplianceRateText } from "./pm-compliance-copy.ts";
import { pmDayText } from "./pms-model.ts";

export function pmComparisonChangeText(change: PmComplianceChange): string {
  switch (change.kind) {
    case "points": {
      const count = Math.abs(change.points);
      if (count === 0) return t("web.pmCompare.same");
      return change.points > 0
        ? t("web.pmCompare.up", { count })
        : t("web.pmCompare.down", { count });
    }
    case "no_history":
      return change.recorded_from === null
        ? t("web.pmCompare.noHistoryYet")
        : t("web.pmCompare.noHistory", {
            date: pmDayText(change.recorded_from, undefined, true),
          });
    case "partial_history":
      return t("web.pmCompare.partialHistory", {
        date: pmDayText(change.recorded_from, undefined, true),
      });
    case "nothing_due_now":
      return t("web.pmCompare.nothingDueNow");
    case "nothing_due_before":
      return t("web.pmCompare.nothingDueBefore");
  }
}

export function pmComparisonCountsText({
  period,
  rate,
  recorded,
}: PmComplianceTrendPoint): string {
  if (rate !== null)
    return t("web.pmHistory.compare", {
      onTime: period.on_time,
      due: period.due,
    });
  return recorded ? t("web.pmHistory.noDue") : t("web.pmCompare.noRecords");
}

export function pmComparisonPointText(point: PmComplianceTrendPoint): string {
  const counts = pmComparisonCountsText(point);
  return point.rate === null
    ? counts
    : `${pmComplianceRateText(point.rate)} · ${counts}`;
}
