import { t } from "@hum/i18n/web";
import type { PmCompliancePeriod } from "@hum/session";
import type { CSSProperties } from "react";
import { pmDayText } from "../pms-model.ts";
import CyclePlot from "../reports/CyclePlot.tsx";
import { overviewTicks } from "../reports/overview/overview-model.ts";
import "../pm-compliance.css";

/** Home's height for Reports' PM history, without the edge it has beside a report. */
const ON_HOME = { padding: 0, border: 0 };
const PLOT = { "--plot-height": "160px" } as CSSProperties;

/** A column for each period, on time and not on time. The list under it has the figures. */
export default function PmColumns({
  periods,
  unfinished,
}: {
  periods: readonly PmCompliancePeriod[];
  /** The last period includes today, so more can still fall due in it. */
  unfinished: boolean;
}) {
  const [first] = periods;
  const middle = periods[Math.floor(periods.length / 2)];
  const last = periods.at(-1);
  if (!first || !middle || !last) return null;
  const ticks = overviewTicks(Math.max(...periods.map(({ due }) => due)));
  const end = pmDayText(last.to);
  return (
    <div className="pmc-history" style={ON_HOME}>
      <div className="pmc-plot" style={PLOT}>
        <CyclePlot
          rows={periods.map((period) => ({
            ...period,
            missed: period.due - period.on_time,
          }))}
          ticks={ticks}
          unfinished={unfinished}
        />
        <div className="pmc-axis" aria-hidden="true">
          {ticks.toReversed().map((at) => (
            <span key={at}>{at}</span>
          ))}
        </div>
        <div className="pmc-dates" aria-hidden="true">
          <span>{pmDayText(first.from)}</span>
          <span>{pmDayText(middle.from)}</span>
          <span>
            {unfinished ? t("web.charts.valueSoFar", { value: end }) : end}
          </span>
        </div>
      </div>
    </div>
  );
}
