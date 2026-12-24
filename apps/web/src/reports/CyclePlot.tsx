import { t } from "@hum/i18n/web";
import { useId } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";
import { ChartContainer, ChartLegendContent } from "@/chart.tsx";
import * as plain from "../charts/plain-chart.tsx";
import type { PlotProps } from "./CycleTimeline.tsx";

const MET = "var(--pmc-series-met)";
const MISSED = "var(--pmc-series-missed)";
const STROKES = "M-1 1L1 -1 M0 6L6 0 M5 7L7 5";

export default function CyclePlot({ rows, ticks, unfinished }: PlotProps) {
  const hatch = useId();
  const last = unfinished ? rows.length - 1 : null;
  const tile = { patternUnits: "userSpaceOnUse", width: 6, height: 6 } as const;
  return (
    <>
      <ChartLegendContent
        config={{
          on_time: { label: t("web.pmHistory.onTime"), color: MET },
          missed: { label: t("web.pmHistory.missed"), color: MISSED },
        }}
      />
      <ChartContainer config={{}} aria-hidden="true">
        <BarChart
          data={rows}
          margin={{ top: 1, right: 0, bottom: 1, left: 0 }}
          accessibilityLayer={false}
          barCategoryGap="15%"
        >
          <defs>
            <pattern id={hatch} {...tile}>
              <rect width={6} height={6} fill={MISSED} />
              <path
                d={STROKES}
                stroke="var(--bg-sheet)"
                strokeOpacity={0.46}
                strokeWidth={1.4}
              />
            </pattern>
            <pattern id={`${hatch}-open`} {...tile}>
              <path d={STROKES} stroke={MISSED} strokeWidth={1.4} />
            </pattern>
          </defs>
          <CartesianGrid {...plain.grid} horizontalValues={ticks.slice(1)} />
          <ReferenceLine {...plain.baseline} />
          <XAxis dataKey="from" hide />
          <YAxis domain={[0, ticks.at(-1) ?? 1]} allowDecimals={false} hide />
          <Bar
            {...plain.column}
            stackId="due"
            dataKey="on_time"
            fill={MET}
            shape={plain.columnShape(MET, last)}
          />
          <Bar
            {...plain.column}
            stackId="due"
            dataKey="missed"
            fill={`url(#${hatch})`}
            shape={plain.columnShape(MISSED, last, {
              hatch: `url(#${hatch}-open)`,
            })}
          />
        </BarChart>
      </ChartContainer>
    </>
  );
}
