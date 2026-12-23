import type { ReactNode } from "react";
import {
  Bar,
  type BarShapeProps,
  CartesianGrid,
  ComposedChart,
  type DotItemDotProps,
  LabelList,
  Line,
  ReferenceLine,
  Text,
  Tooltip,
  XAxis,
  type XAxisTickContentProps,
  YAxis,
} from "recharts";
import { ChartContainer } from "@/chart.tsx";
import {
  currentDots,
  previousDots,
  type Reading,
  splitLine,
  wordsGoUnder,
} from "./marks.ts";

export const CURRENT = "var(--data-series-1)";
export const PREVIOUS = "var(--data-last-period)";

/** Props for the chart's `CartesianGrid`. */
export const grid = {
  vertical: false,
  stroke: "var(--border-hairline)",
  strokeWidth: 1,
  shapeRendering: "crispEdges",
} as const;

/** Props for the `ReferenceLine` at zero, under the marks and over the grid. */
export const baseline = {
  y: 0,
  stroke: "var(--border-strong)",
  strokeWidth: 1,
  shapeRendering: "crispEdges",
  zIndex: -50,
} as const;

/** Props for both axes. */
export const axis = {
  tickLine: false,
  axisLine: false,
  tick: { fontSize: 12, fill: "var(--text-secondary)" },
} as const;

/** Props for a square column. */
export const column = { radius: 0, isAnimationActive: false } as const;

const HALO = { stroke: "var(--bg-sheet)", strokeWidth: 4 };
const OUTLINE = 1.5;

/** A name under the plot, bold when it is the one that matters. */
export function AxisName({
  tick: { x, y, textAnchor, verticalAnchor },
  strong,
  children,
}: {
  tick: XAxisTickContentProps;
  strong: boolean;
  children: string;
}) {
  return (
    <Text
      x={x}
      y={y}
      textAnchor={textAnchor}
      verticalAnchor={verticalAnchor}
      fontSize={12}
      fontWeight={strong ? 600 : 400}
      fill={strong ? "var(--text-primary)" : "var(--text-secondary)"}
    >
      {children}
    </Text>
  );
}

/**
 * A `Bar` shape: square columns, with the one at `unfinished` drawn as a
 * dashed outline inside its own edges. `hatch` fills that outline.
 */
export const columnShape =
  (color: string, unfinished: number | null, hatch = "none") =>
  ({ x, y, width, height, fill, originalDataIndex }: BarShapeProps) => {
    if (width <= 0 || height <= 0) return null;
    if (originalDataIndex !== unfinished)
      return <rect x={x} y={y} width={width} height={height} fill={fill} />;
    return (
      <rect
        x={x + OUTLINE / 2}
        y={y + OUTLINE / 2}
        width={Math.max(0, width - OUTLINE)}
        height={Math.max(0, height - OUTLINE)}
        fill={hatch}
        stroke={color}
        strokeWidth={OUTLINE}
        strokeDasharray="4 3"
      />
    );
  };

export interface PlainTrendProps {
  className?: string;
  /** Lines by default. */
  columns?: boolean;
  /** The name under each place, oldest first. */
  names: string[];
  /** One reading for each place. */
  current: Reading[];
  /** The earlier period, place for place. */
  previous?: Reading[] | undefined;
  /** From zero to the top of the plot. */
  ticks: { at: number; text: string }[];
  limit?: { at: number; name: string } | undefined;
  /** Words by the last place's reading. Unfinished also dashes its mark. */
  last?: { text: string; unfinished: boolean } | undefined;
  /** The place the vertical marker is on. */
  selected?: number | undefined;
  onSelect?: ((place: number) => void) | undefined;
  tooltip: (place: number) => ReactNode;
}

export function PlainTrend({
  className,
  columns = false,
  names,
  current,
  previous,
  ticks,
  limit,
  last,
  selected,
  onSelect,
  tooltip,
}: PlainTrendProps) {
  const end = current.length - 1;
  const top = ticks.at(-1)?.at ?? 1;
  const unfinished = last?.unfinished ?? false;
  const { firm, tail } = splitLine(current, unfinished);
  const under = wordsGoUnder(current, top);
  const rows = names.map((_, at) => ({
    at,
    current: current[at] ?? null,
    previous: previous?.[at] ?? null,
    firm: firm[at] ?? null,
    tail: tail?.[at] ?? null,
    words: at === end && current[at] != null ? last?.text : undefined,
  }));
  const tickText = new Map(ticks.map(({ at, text }) => [at, text]));
  const line = {
    type: "linear",
    strokeWidth: 1.75,
    connectNulls: false,
    isAnimationActive: false,
  } as const;
  const underPointer = (fill: string) => ({
    r: 4,
    fill,
    stroke: "var(--bg-sheet)",
    strokeWidth: 2,
  });
  const dots =
    (shown: boolean[], fill: string, words?: string) =>
    ({ cx, cy, index }: DotItemDotProps) => {
      if (!shown[index] || cx == null || cy == null) return null;
      return (
        <g>
          <circle cx={cx} cy={cy} r={3} fill={fill} />
          {words && index === end ? (
            <Text
              x={Number(cx) + 4}
              y={Number(cy) + (under ? 9 : -9)}
              textAnchor="end"
              verticalAnchor={under ? "start" : "end"}
              fontSize={12}
              fontWeight={600}
              fill="var(--text-primary)"
              halo={HALO}
            >
              {words}
            </Text>
          ) : null}
        </g>
      );
    };
  const currentLine = {
    ...line,
    stroke: CURRENT,
    dot: dots(currentDots(current), CURRENT, last?.text),
    activeDot: underPointer(CURRENT),
  };
  return (
    <ChartContainer className={className ?? ""} config={{}} aria-hidden="true">
      <ComposedChart
        data={rows}
        margin={{ top: 22, right: 16, bottom: 0, left: 0 }}
        barCategoryGap="26%"
        barGap={2}
        accessibilityLayer={false}
        onClick={({ activeLabel }) => {
          if (activeLabel !== undefined) onSelect?.(Number(activeLabel));
        }}
      >
        <CartesianGrid {...grid} />
        <ReferenceLine {...baseline} />
        <YAxis
          {...axis}
          width={42}
          domain={[0, top]}
          ticks={ticks.map(({ at }) => at)}
          tickFormatter={(at) => tickText.get(Number(at)) ?? ""}
        />
        <XAxis
          {...axis}
          dataKey="at"
          tickFormatter={(at) => names[Number(at)] ?? ""}
          tickMargin={10}
          minTickGap={18}
          interval="preserveStartEnd"
          tick={(tick: XAxisTickContentProps) => (
            <AxisName tick={tick} strong={Number(tick.payload.value) === end}>
              {names[Number(tick.payload.value)] ?? ""}
            </AxisName>
          )}
        />
        <Tooltip
          isAnimationActive={false}
          filterNull={false}
          cursor={
            columns
              ? { fill: "var(--bg-elevated)" }
              : { stroke: "var(--border-strong)" }
          }
          content={({ active, label }) =>
            active && label !== undefined ? tooltip(Number(label)) : null
          }
        />
        {previous && columns ? (
          <Bar
            {...column}
            dataKey="previous"
            fill={PREVIOUS}
            shape={columnShape(PREVIOUS, null)}
          />
        ) : null}
        {previous && !columns ? (
          <Line
            {...line}
            dataKey="previous"
            stroke={PREVIOUS}
            strokeDasharray="5 4"
            dot={dots(previousDots(previous), PREVIOUS)}
            activeDot={underPointer(PREVIOUS)}
          />
        ) : null}
        {columns ? (
          <Bar
            {...column}
            dataKey="current"
            fill={CURRENT}
            shape={columnShape(CURRENT, unfinished ? end : null)}
          >
            <LabelList
              dataKey="words"
              position="top"
              fontSize={12}
              fontWeight={600}
              fill="var(--text-primary)"
              halo={HALO}
            />
          </Bar>
        ) : (
          <Line {...currentLine} dataKey="firm" />
        )}
        {tail && !columns ? (
          <Line {...currentLine} dataKey="tail" strokeDasharray="2 3" />
        ) : null}
        {limit ? (
          <ReferenceLine
            y={limit.at}
            stroke="var(--data-limit)"
            strokeWidth={1.5}
            label={{
              value: limit.name,
              position: "insideBottomLeft",
              offset: 4,
              fontSize: 12,
              fontWeight: 600,
              fill: "var(--signal-amber-text)",
              halo: HALO,
            }}
          />
        ) : null}
        {selected === undefined ? null : (
          <ReferenceLine x={selected} stroke={CURRENT} strokeWidth={1.5} />
        )}
      </ComposedChart>
    </ChartContainer>
  );
}
