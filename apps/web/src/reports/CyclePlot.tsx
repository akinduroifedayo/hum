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
import { lookIsNext } from "../look.ts";
import type { PlotProps } from "./CycleTimeline.tsx";

export default function CyclePlot(props: PlotProps) {
  const { rows, ceiling } = props;
  const missed = useId();
  if (lookIsNext()) return <PlainCycles {...props} hatch={missed} />;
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

const MET = "var(--pmc-series-met)";
const MISSED = "var(--pmc-series-missed)";
const STROKES = "M-1 1L1 -1 M0 6L6 0 M5 7L7 5";

function PlainCycles({
  rows,
  ceiling,
  halved,
  unfinished,
  hatch,
}: PlotProps & { hatch: string }) {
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
          <CartesianGrid
            {...plain.grid}
            horizontalValues={halved ? [ceiling / 2, ceiling] : [ceiling]}
          />
          <ReferenceLine {...plain.baseline} />
          <XAxis dataKey="from" hide />
          <YAxis domain={[0, ceiling]} allowDecimals={false} hide />
          <Bar
            {...plain.column}
            stackId="due"
            dataKey="on_time"
            fill={MET}
            shape={plain.columnShape(MET, last)}
            maxBarSize={36}
          />
          <Bar
            {...plain.column}
            stackId="due"
            dataKey="missed"
            fill={`url(#${hatch})`}
            shape={plain.columnShape(MISSED, last, `url(#${hatch}-open)`)}
            maxBarSize={36}
          />
        </BarChart>
      </ChartContainer>
    </>
  );
}
