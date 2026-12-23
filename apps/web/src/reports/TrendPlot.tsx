import { t } from "@hum/i18n/web";
import { Line, LineChart, XAxis, YAxis } from "recharts";
import { ChartContainer } from "@/chart.tsx";
import { PlainTrend } from "../charts/plain-chart.tsx";
import { lookIsNext } from "../look.ts";
import { pmComparisonPointText } from "../pm-comparison-copy.ts";
import {
  pmComplianceDatesText,
  pmComplianceRateText,
} from "../pm-compliance-copy.ts";
import { pmDayText } from "../pms-model.ts";
import type { TrendPlotProps } from "./PmComparison.tsx";

export default function TrendPlot(props: TrendPlotProps) {
  if (lookIsNext()) return <PlainPlot {...props} />;
  const { rows } = props;
  const config = {
    current: {
      label: t("web.pmCompare.current"),
      color: "var(--data-series-1)",
    },
    previous: {
      label: t("web.pmCompare.previous"),
      color: "var(--data-last-period)",
    },
  };
  const line = {
    type: "linear",
    strokeWidth: 2,
    activeDot: false,
    connectNulls: false,
    isAnimationActive: false,
  } as const;
  return (
    <div className="pmcmp-plot" aria-hidden="true">
      <ul className="hum-chart-legend">
        <li>
          <span className="pmcmp-key" />
          {config.current.label}
        </li>
        <li>
          <span className="pmcmp-key is-previous" />
          {config.previous.label}
        </li>
      </ul>
      <div className="pmcmp-axis">
        <span>{pmComplianceRateText(100)}</span>
        <span>{pmComplianceRateText(0)}</span>
      </div>
      <ChartContainer config={config}>
        <LineChart
          data={rows.map((row) => ({
            from: row.current.period.from,
            current: row.current.rate,
            previous: row.previous.rate,
          }))}
          margin={{ top: 4, right: 6, bottom: 4, left: 6 }}
          accessibilityLayer={false}
        >
          <XAxis dataKey="from" hide />
          <YAxis domain={[0, 100]} hide />
          <Line
            {...line}
            dataKey="previous"
            stroke="var(--color-previous)"
            strokeDasharray="5 4"
            dot={{ r: 3, fill: "var(--color-previous)", strokeWidth: 0 }}
          />
          <Line
            {...line}
            dataKey="current"
            stroke="var(--color-current)"
            dot={{ r: 3, fill: "var(--color-current)", strokeWidth: 0 }}
          />
        </LineChart>
      </ChartContainer>
    </div>
  );
}

function PlainPlot({ rows, unfinished, target }: TrendPlotProps) {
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
