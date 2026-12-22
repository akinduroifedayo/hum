import { backlogReportCopy } from "@hum/session";
import { Bar, BarChart, XAxis, YAxis } from "recharts";
import { ChartContainer } from "@/chart.tsx";
import type { BarsProps } from "./BacklogReport.tsx";

export default function BacklogPlot({ groups, maxOrderCount }: BarsProps) {
  return (
    <ChartContainer
      config={{
        count: {
          label: backlogReportCopy.byPriority,
          color: "var(--data-series-1)",
        },
      }}
      aria-hidden="true"
    >
      <BarChart
        layout="vertical"
        data={groups.map(({ priority, orders }) => ({
          priority,
          count: orders.length,
        }))}
        margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
        accessibilityLayer={false}
      >
        <XAxis type="number" domain={[0, maxOrderCount]} hide />
        <YAxis type="category" dataKey="priority" hide />
        <Bar
          dataKey="count"
          fill="var(--color-count)"
          isAnimationActive={false}
          barSize={16}
        />
      </BarChart>
    </ChartContainer>
  );
}
