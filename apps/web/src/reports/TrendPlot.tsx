import { t } from "@hum/i18n/web";
import { PlainTrend } from "../charts/plain-chart.tsx";
import { pmComparisonPointText } from "../pm-comparison-copy.ts";
import {
  pmComplianceDatesText,
  pmComplianceRateText,
} from "../pm-compliance-copy.ts";
import { pmDayText } from "../pms-model.ts";
import type { TrendPlotProps } from "./PmComparison.tsx";

export default function TrendPlot({
  rows,
  unfinished,
  target,
}: TrendPlotProps) {
  const last = rows.findLast(({ current }) => current.rate !== null);
  const rate = pmComplianceRateText(last?.current.rate ?? 0);
  const open = unfinished && last === rows.at(-1);
  return (
    <div className="pmcmp-trend" aria-hidden="true">
      <ul className="hum-chart-legend">
        <li>
          <span className="pmcmp-key" />
          {t("web.pmCompare.current")}
        </li>
        <li>
          <span className="pmcmp-key is-previous" />
          {t("web.pmCompare.previous")}
        </li>
      </ul>
      <PlainTrend
        names={rows.map(({ current }) => pmDayText(current.period.from))}
        current={rows.map(({ current }) => current.rate)}
        previous={rows.map(({ previous }) => previous.rate)}
        ticks={[0, 25, 50, 75, 100].map((at) => ({
          at,
          text: pmComplianceRateText(at),
        }))}
        level={
          target === null
            ? undefined
            : {
                kind: "target",
                at: target,
                name: t("web.charts.target", {
                  value: pmComplianceRateText(target),
                }),
              }
        }
        last={
          last && {
            text: open ? t("web.charts.valueSoFar", { value: rate }) : rate,
            unfinished: open,
          }
        }
        tooltip={(at) => {
          const row = rows[at];
          if (!row) return null;
          const { current, previous } = row;
          const words = pmComparisonPointText(current);
          return (
            <div className="plain-chart-tip">
              <p>
                <span className="pmcmp-key" />
                {pmComplianceDatesText(current.period.from, current.period.to)}
                <b>
                  {unfinished && at === rows.length - 1
                    ? t("web.charts.valueSoFar", { value: words })
                    : words}
                </b>
              </p>
              <p>
                <span className="pmcmp-key is-previous" />
                {pmComplianceDatesText(
                  previous.period.from,
                  previous.period.to,
                )}
                <b>{pmComparisonPointText(previous)}</b>
              </p>
            </div>
          );
        }}
      />
    </div>
  );
}
