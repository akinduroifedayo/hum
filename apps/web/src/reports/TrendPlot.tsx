import { t } from "@hum/i18n/web";
import { Line, LineChart, XAxis, YAxis } from "recharts";
import { ChartContainer } from "@/chart.tsx";
import { pmComplianceRateText } from "../pm-compliance-copy.ts";
import type { TrendPlotProps } from "./PmComparison.tsx";

export default function TrendPlot({ rows }: TrendPlotProps) {
  const config = {
    current: {
      label: t("web.pmCompare.current"),
      color: "var(--chart-series-1)",
    },
    previous: {
      label: t("web.pmCompare.previous"),
      color: "var(--chart-last-period)",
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
