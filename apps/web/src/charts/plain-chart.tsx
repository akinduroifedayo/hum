import {
  currentDots,
  previousDots,
  type Reading,
  splitLine,
} from "@hum/session/chart-marks";
import type { ReactNode } from "react";
import {
  Bar,
  type BarShapeProps,
  CartesianGrid,
  ComposedChart,
  type DotItemDotProps,
  Line,
  ReferenceLine,
  Text,
  Tooltip,
  XAxis,
  type XAxisTickContentProps,
  YAxis,
} from "recharts";
import { ChartContainer } from "@/chart.tsx";
import { nameSpot, wordsGoUnder, wordsRunLeft } from "./marks.ts";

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

/** Props for a `Bar`. Its shape comes from `columnShape`. */
export const column = { radius: 0, isAnimationActive: false } as const;

/** Props for the chart around columns. */
export const columnGaps = { barCategoryGap: "26%", barGap: 2 } as const;

/** Props for a `Line`. */
export const line = {
  type: "linear",
  strokeWidth: 1.75,
  connectNulls: false,
  isAnimationActive: false,
} as const;

/** The dot under the pointer. */
export const underPointer = (fill: string) => ({
  r: 4,
  fill,
  stroke: "var(--bg-sheet)",
  strokeWidth: 2,
});

export const HALO = { stroke: "var(--bg-sheet)", strokeWidth: 4 };
const WIDEST = 38;
const OUTLINE = 1.5;
const LEVEL = {
  limit: {
    stroke: "var(--data-limit)",
    strokeWidth: 1.5,
    words: "var(--signal-amber-text)",
  },
  target: {
    stroke: "var(--text-primary)",
    strokeWidth: 1,
    words: "var(--text-primary)",
  },
} as const;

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

/** Which way a column leans in a slot wider than itself. */
export type Lean = "start" | "middle" | "end";
const LEANS: Record<Lean, number> = { start: 0, middle: 0.5, end: 1 };

/**
 * A `Bar` shape: square columns that stay beside their neighbour, with the one
 * at `unfinished` drawn as a dashed outline inside its own edges. `hatch` fills
 * that outline. `above` gives the words over a column, quiet or bold. An amount
 * below zero comes with a height below zero and hangs from the zero line.
 */
export const columnShape =
  (
    color: string,
    unfinished: number | null,
    {
      hatch = "none",
      lean = "middle",
      quiet = false,
      above,
    }: {
      hatch?: string;
      lean?: Lean;
      quiet?: boolean;
      above?: (place: number) => string | undefined;
    } = {},
  ) =>
  ({
    x: slot,
    y,
    width: room,
    height,
    fill,
    originalDataIndex,
  }: Pick<
    BarShapeProps,
    "x" | "y" | "width" | "height" | "fill" | "originalDataIndex"
  >) => {
    if (room <= 0) return null;
    const width = Math.min(room, WIDEST);
    const x = slot + (room - width) * LEANS[lean];
    const top = Math.min(y, y + height);
    const tall = Math.abs(height);
    const words = above?.(originalDataIndex);
    return (
      <g>
        {tall === 0 ? null : originalDataIndex === unfinished ? (
          <rect
            x={x + OUTLINE / 2}
            y={top + OUTLINE / 2}
            width={Math.max(0, width - OUTLINE)}
            height={Math.max(0, tall - OUTLINE)}
            fill={hatch}
            stroke={color}
            strokeWidth={OUTLINE}
            strokeDasharray="4 3"
          />
        ) : (
          <rect x={x} y={top} width={width} height={tall} fill={fill} />
        )}
        {words ? (
          <Text
            x={x + width / 2}
            y={top - 5}
            textAnchor="middle"
            verticalAnchor="end"
            fontSize={12}
            fontWeight={quiet ? 400 : 600}
            fill={quiet ? "var(--text-secondary)" : "var(--text-primary)"}
            halo={HALO}
          >
            {words}
          </Text>
        ) : null}
      </g>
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
  /** A named line across the plot. */
  level?: { kind: "limit" | "target"; at: number; name: string } | undefined;
  /** Words by the last reading. Unfinished also dashes the last place's mark. */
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
  level,
  last,
  selected,
  onSelect,
  tooltip,
}: PlainTrendProps) {
  const end = current.length - 1;
  const top = ticks.at(-1)?.at ?? 1;
  const unfinished = last?.unfinished ?? false;
  const { firm, tail } = splitLine(current, unfinished);
  const labelled = current.findLastIndex((reading) => reading !== null);
  const series = previous ? [current, previous] : [current];
  const levelled = level ? [names.map(() => level.at)] : [];
  const under = wordsGoUnder(current, [...series.slice(1), ...levelled], top);
  const runLeft = wordsRunLeft(current);
  const rows = names.map((_, at) => ({
    at,
    current: current[at] ?? null,
    previous: previous?.[at] ?? null,
    firm: firm[at] ?? null,
    tail: tail?.[at] ?? null,
  }));
  const tickText = new Map(ticks.map(({ at, text }) => [at, text]));
  const dots =
    (shown: boolean[], fill: string, words?: string) =>
    ({ cx, cy, index }: DotItemDotProps) => {
      if (!shown[index] || cx == null || cy == null) return null;
      return (
        <g>
          <circle cx={cx} cy={cy} r={3} fill={fill} />
          {words && index === labelled ? (
            <Text
              x={Number(cx) + (runLeft ? 4 : -4)}
              y={Number(cy) + (under ? 9 : -9)}
              textAnchor={runLeft ? "end" : "start"}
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
        // recharts places a column that arrives later on the right.
        key={previous && columns ? "beside" : "alone"}
        data={rows}
        margin={{ top: 22, right: 16, bottom: 0, left: 0 }}
        {...columnGaps}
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
            shape={columnShape(PREVIOUS, null, { lean: "end" })}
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
            shape={columnShape(CURRENT, unfinished ? end : null, {
              lean: previous ? "start" : "middle",
              above: (place) => (place === labelled ? last?.text : undefined),
            })}
          />
        ) : (
          <Line {...currentLine} dataKey="firm" />
        )}
        {tail && !columns ? (
          <Line {...currentLine} dataKey="tail" strokeDasharray="2 3" />
        ) : null}
        {level ? (
          <ReferenceLine
            y={level.at}
            stroke={LEVEL[level.kind].stroke}
            strokeWidth={LEVEL[level.kind].strokeWidth}
            label={{
              value: level.name,
              position: nameSpot(level.at, series, top, columns),
              offset: 4,
              fontSize: 12,
              fontWeight: 600,
              fill: LEVEL[level.kind].words,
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
