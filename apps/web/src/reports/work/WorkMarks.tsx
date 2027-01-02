import { t } from "@hum/i18n/session";
import type { WorkChart } from "@hum/session/work-report-chart";
import { useId } from "react";
import { ComposedChart, Line, XAxis, YAxis } from "recharts";
import { ChartContainer } from "@/chart.tsx";
import type { WorkEndsChart } from "./work-ends.ts";
import type { WorkPlot } from "./work-plot.ts";

const CAME = "var(--data-series-1)";
const WENT = "var(--data-series-2)";
const QUIET = "var(--border-strong)";
const EDGE = "var(--border-control)";
const INK = "var(--text-primary)";

const mark = { type: "linear", isAnimationActive: false, dot: false } as const;

export interface WorkMarksProps {
  chart: WorkChart;
  /** What is dark and coloured: between the ends, wherever they are now. */
  ends: WorkEndsChart;
  plot: WorkPlot;
}

/** Two sums of the same days can differ in the last decimal. */
const NEAR = 1e-6;

/** A line one pixel thick fills a row of pixels, never half of two. */
const row = (y: number) => Math.round(y) + 0.5;

/**
 * The marks alone. Recharts draws the three lines on the plot's own scale; the
 * columns go up and down from one baseline, so they are drawn here.
 */
export default function WorkMarks({ chart, ends, plot }: WorkMarksProps) {
  const { x, y, mid, width, height, unit } = plot;
  const clip = useId();
  const rows = [
    ...ends.before.map(({ at, value }) => ({ at, before: value })),
    ...ends.line.map(({ at, value }) => ({ at, line: value })),
    ...ends.after.map(({ at, value }) => ({ at, after: value })),
  ];
  // Hidden axes over the whole drawing, so a place on them is the plot's own.
  const across = [(0 - plot.left) / plot.slot, (width - plot.left) / plot.slot];
  const top = chart.lineTicks.at(-1) ?? 1;
  const perPixel = top / (y(0) - y(top));
  const up = [y(0) * perPixel - height * perPixel, y(0) * perPixel];
  const { from: lit, to: dim } = ends.bars;
  const bars = chart.bars.map(({ from, to, came, went }) => {
    const room = x(to) - x(from);
    const wide = Math.min(38, Math.max(2, room - Math.max(2, room * 0.32)));
    const at = x(from) + (room - wide) / 2;
    const column = (cameFill: string, wentFill: string) => (
      <>
        {came ? (
          <rect
            x={at}
            y={mid - came * unit}
            width={wide}
            height={came * unit}
            fill={cameFill}
          />
        ) : null}
        {went ? (
          <rect
            x={at}
            y={mid + 1}
            width={wide}
            height={went * unit}
            fill={wentFill}
          />
        ) : null}
      </>
    );
    const isIn = from >= lit - NEAR && to <= dim + NEAR;
    const isOut = to <= lit + NEAR || from >= dim - NEAR;
    return (
      <g key={from}>
        {isIn ? null : column(QUIET, QUIET)}
        {isOut ? null : isIn ? (
          column(CAME, WENT)
        ) : (
          // A week or month with an end inside it: only its chosen days.
          <g clipPath={`url(#${clip})`}>{column(CAME, WENT)}</g>
        )}
      </g>
    );
  });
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
              d={`M${plot.left} ${row(y(tick))}H${x(chart.length)}`}
              stroke="var(--border-hairline)"
            />
          ))}
          <path
            d={`M${plot.left} ${row(y(0))}H${x(chart.length)}M${plot.left} ${row(mid)}H${x(chart.length)}`}
            stroke={EDGE}
          />
        </g>
        <defs>
          <clipPath id={clip}>
            <rect
              x={x(lit)}
              y={0}
              width={Math.max(0, x(dim) - x(lit))}
              height={height}
            />
          </clipPath>
        </defs>
        {bars}
        <Line {...mark} dataKey="before" stroke={EDGE} strokeWidth={1.5} />
        <Line {...mark} dataKey="after" stroke={EDGE} strokeWidth={1.5} />
        <Line
          {...mark}
          dataKey="line"
          stroke="var(--color-line)"
          strokeWidth={1.75}
          strokeLinejoin="round"
        />
        {ends.closing !== null ? (
          <circle cx={x(ends.end)} cy={y(ends.closing)} r={4} fill={INK} />
        ) : null}
      </ComposedChart>
    </ChartContainer>
  );
}
