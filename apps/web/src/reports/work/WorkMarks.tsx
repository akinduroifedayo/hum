import { t } from "@hum/i18n/session";
import type { WorkChart } from "@hum/session/work-report-chart";
import { ComposedChart, Line, XAxis, YAxis } from "recharts";
import { ChartContainer } from "@/chart.tsx";
import type { WorkPlot } from "./work-plot.ts";

const CAME = "var(--data-series-1)";
const WENT = "var(--data-series-2)";
const QUIET = "var(--border-strong)";
const EDGE = "var(--border-control)";
const INK = "var(--text-primary)";

const mark = { type: "linear", isAnimationActive: false, dot: false } as const;

export interface WorkMarksProps {
  chart: WorkChart;
  plot: WorkPlot;
}

/**
 * The marks alone. Recharts draws the three lines on the plot's own scale; the
 * columns go up and down from one baseline, so they are drawn here.
 */
export default function WorkMarks({ chart, plot }: WorkMarksProps) {
  const { x, y, mid, width, height, unit } = plot;
  const rows = [
    ...chart.before.map(({ at, value }) => ({ at, before: value })),
    ...chart.line.map(({ at, value }) => ({ at, line: value })),
    ...chart.after.map(({ at, value }) => ({ at, after: value })),
  ];
  // Hidden axes over the whole drawing, so a place on them is the plot's own.
  const across = [(0 - plot.left) / plot.slot, (width - plot.left) / plot.slot];
  const top = chart.lineTicks.at(-1) ?? 1;
  const perPixel = top / (y(0) - y(top));
  const up = [y(0) * perPixel - height * perPixel, y(0) * perPixel];
  const last = chart.line.findLast(({ value }) => value !== null);
  return (
    <ChartContainer
      config={{
        line: { label: t("session.work-report.unfinished"), color: INK },
      }}
      style={{ width, height }}
      aria-hidden="true"
    >
      <ComposedChart
        data={rows}
        margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
        accessibilityLayer={false}
      >
        <XAxis
          type="number"
          dataKey="at"
          domain={across}
          allowDataOverflow
          hide
        />
        <YAxis type="number" domain={up} allowDataOverflow hide />
        <g shapeRendering="crispEdges">
          {chart.lineTicks.map((tick) => (
            <path
              key={tick}
              d={`M${plot.left} ${y(tick)}H${x(chart.length)}`}
              stroke="var(--border-hairline)"
            />
          ))}
          <path
            d={`M${plot.left} ${y(0)}H${x(chart.length)}M${plot.left} ${mid}H${x(chart.length)}`}
            stroke={EDGE}
          />
        </g>
        {chart.bars.map(({ from, to, came, went, quiet }) => {
          const room = x(to) - x(from);
          const wide = Math.min(
            38,
            Math.max(2, room - Math.max(2, room * 0.32)),
          );
          const at = x(from) + (room - wide) / 2;
          return (
            <g key={from}>
              {came ? (
                <rect
                  x={at}
                  y={mid - 0.5 - came * unit}
                  width={wide}
                  height={came * unit}
                  fill={quiet ? QUIET : CAME}
                />
              ) : null}
              {went ? (
                <rect
                  x={at}
                  y={mid + 0.5}
                  width={wide}
                  height={went * unit}
                  fill={quiet ? QUIET : WENT}
                />
              ) : null}
            </g>
          );
        })}
        <Line {...mark} dataKey="before" stroke={EDGE} strokeWidth={1.5} />
        <Line {...mark} dataKey="after" stroke={EDGE} strokeWidth={1.5} />
        <Line
          {...mark}
          dataKey="line"
          stroke="var(--color-line)"
          strokeWidth={1.75}
          strokeLinejoin="round"
        />
        {last && last.value !== null ? (
          <circle cx={x(last.at)} cy={y(last.value)} r={4} fill={INK} />
        ) : null}
      </ComposedChart>
    </ChartContainer>
  );
}
