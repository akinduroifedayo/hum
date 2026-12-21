import { t } from "@hum/i18n/web";
import { useId } from "react";
import { Bar, BarChart, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartLegendContent } from "@/chart.tsx";
import type { PlotProps } from "./CycleTimeline.tsx";

export default function CyclePlot({ rows, ceiling }: PlotProps) {
  const missed = useId();
  const config = {
    on_time: {
      label: t("web.pmHistory.onTime"),
      color: "var(--pmc-series-met)",
    },
    missed: {
      label: t("web.pmHistory.missed"),
      color: "var(--pmc-series-missed)",
    },
  };
  return (
    <>
      <ChartLegendContent config={config} />
      <ChartContainer config={config} aria-hidden="true">
        <BarChart
          data={rows}
          margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
          accessibilityLayer={false}
          barCategoryGap="15%"
        >
          <defs>
            <pattern
              id={missed}
              patternUnits="userSpaceOnUse"
              width={6}
              height={6}
            >
              <rect width={6} height={6} fill="var(--color-missed)" />
              <path
                d="M-1 1L1 -1 M0 6L6 0 M5 7L7 5"
                stroke="var(--bg-sheet)"
                strokeOpacity={0.46}
                strokeWidth={1.4}
              />
            </pattern>
          </defs>
          <XAxis dataKey="from" hide />
          <YAxis domain={[0, ceiling]} allowDecimals={false} hide />
          <Bar
            stackId="due"
            dataKey="on_time"
            fill="var(--color-on_time)"
            isAnimationActive={false}
            maxBarSize={36}
          />
          <Bar
            stackId="due"
            dataKey="missed"
            fill={`url(#${missed})`}
            isAnimationActive={false}
            maxBarSize={36}
          />
        </BarChart>
      </ChartContainer>
    </>
  );
}
