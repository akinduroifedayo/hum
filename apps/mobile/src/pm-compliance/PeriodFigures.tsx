import { t } from "@hum/i18n/mobile";
import type { PmCompliancePeriod } from "@hum/session";
import { type FigureRow, FigureRows } from "../charts/FigureRows";
import { rateText } from "./copy.ts";
import { periodHead } from "./history-copy.ts";

/** Each period's exact figures, newest first. A row opens its cycles. */
export function PeriodFigures({
  rows,
  chosen,
  open,
}: {
  /** Oldest first. `none` is what a period with no rate says instead. */
  rows: readonly {
    period: PmCompliancePeriod;
    date: string;
    rate: number | null;
    none: string;
  }[];
  /** The first day of the period picked on the chart above. */
  chosen?: string;
  open: (period: PmCompliancePeriod) => void;
}) {
  return (
    <FigureRows
      head={periodHead}
      rows={rows.toReversed().map(
        ({ period, date, rate, none }): FigureRow => ({
          key: period.from,
          date,
          chosen: period.from === chosen,
          ...(rate === null
            ? { figures: none }
            : {
                figures: [
                  String(period.on_time),
                  String(period.due - period.on_time),
                  String(period.due),
                  rateText(rate),
                ],
                onPress: () => open(period),
              }),
        }),
      )}
      showAll={(count) => t("mobile.customReport.showAll", { count })}
      showFewer={t("mobile.customReport.showFewer")}
    />
  );
}
