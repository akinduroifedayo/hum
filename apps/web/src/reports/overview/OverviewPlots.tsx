// Adapted from BoardUI (revenue-chart-card, orders-chart-card) for Hum.
// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see ./BOARDUI-LICENSE
import { t } from "@hum/i18n/web";
import type { ReportOverviewSettings } from "@hum/session";
import { useId } from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartContainer } from "@/chart.tsx";
import { pmDayText } from "../../pms-model.ts";
import {
  overviewPointLimitText,
  overviewPreviousText,
  overviewReadingText,
} from "./overview-copy.ts";
import {
  type OverviewPoint,
  type OverviewReading,
  overviewTicks,
} from "./overview-model.ts";

const CURRENT = "var(--rov-current)";
const PREVIOUS = "var(--data-last-period)";
const PREVIOUS_BAR = "var(--rov-previous-bar)";
const GRID = "var(--border-hairline)";
const TICK = { fontSize: 12, fill: "var(--text-secondary)" };

export interface TrendPlotProps {
  points: OverviewPoint[];
  settings: ReportOverviewSettings;
  limit: number | null;
  selected: number | null;
  /** Absent while a date can't narrow the list. */
  onSelect?: (ago: number) => void;
}

const countOf = (reading: OverviewReading): number | null =>
  reading.kind === "count" ? reading.count : null;

export function OverviewTrendPlot({
  points,
  settings: { style, compare },
  limit,
  selected,
  onSelect,
}: TrendPlotProps) {
  const gradient = useId();
  const rows = points.map((point) => ({
    point,
    ago: point.ago,
    current: countOf(point.current.reading),
    previous: countOf(point.previous.reading),
  }));
  const ticks = overviewTicks(
    Math.max(
      0,
      limit ?? 0,
      ...rows.flatMap((row) => [
        row.current ?? 0,
        compare ? (row.previous ?? 0) : 0,
      ]),
    ),
  );
  const days = new Map(points.map(({ ago, current }) => [ago, current.day]));
  const bars = style === "bars";
  return (
    <ChartContainer
      className="rov-chart"
      config={{
        current: {
          label: t("web.reports-overview.current"),
          color: CURRENT,
        },
        previous: {
          label: t("web.reports-overview.previous", { count: points.length }),
          color: PREVIOUS,
        },
      }}
      aria-hidden="true"
    >
      <ComposedChart
        data={rows}
        margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
        barCategoryGap="26%"
        barGap={2}
        accessibilityLayer={false}
        onClick={(state) => {
          const row = rows.find(
            ({ ago }) => String(ago) === String(state.activeLabel),
          );
          if (row) onSelect?.(row.ago);
        }}
      >
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={CURRENT} stopOpacity={0.2} />
            <stop offset="100%" stopColor={CURRENT} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke={GRID} />
        <YAxis
          width={34}
          domain={[0, ticks.at(-1) ?? 1]}
          ticks={ticks}
          tickLine={false}
          axisLine={false}
          tick={TICK}
        />
        <XAxis
          dataKey="ago"
          tickFormatter={(ago) => {
            const day = days.get(Number(ago));
            return day ? pmDayText(day) : "";
          }}
          tickLine={false}
          axisLine={false}
          tickMargin={10}
          minTickGap={18}
          interval="preserveStartEnd"
          tick={TICK}
        />
        <Tooltip
          isAnimationActive={false}
          cursor={
            bars
              ? { fill: "var(--bg-ground)" }
              : { stroke: PREVIOUS, strokeDasharray: "3 3" }
          }
          content={({ active, payload }) => {
            const row = payload?.[0]?.payload as
              | (typeof rows)[number]
              | undefined;
            return active && row ? (
              <TrendTooltip point={row.point} compare={compare} limit={limit} />
            ) : null;
          }}
        />
        {compare && bars ? (
          <Bar
            dataKey="previous"
            fill={PREVIOUS_BAR}
            radius={[3, 3, 0, 0]}
            isAnimationActive={false}
          />
        ) : null}
        {compare && !bars ? (
          <Line
            type="linear"
            dataKey="previous"
            stroke={PREVIOUS}
            strokeWidth={1.5}
            strokeDasharray="5 5"
            dot={false}
            activeDot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
        ) : null}
        {bars ? (
          <Bar
            dataKey="current"
            fill={CURRENT}
            radius={[3, 3, 0, 0]}
            isAnimationActive={false}
          />
        ) : null}
        {style === "area" ? (
          <Area
            type="linear"
            dataKey="current"
            stroke="none"
            fill={`url(#${gradient})`}
            activeDot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
        ) : null}
        {bars ? null : (
          <Line
            type="linear"
            dataKey="current"
            stroke={CURRENT}
            strokeWidth={2.5}
            dot={{ r: 2.5, fill: CURRENT, strokeWidth: 0 }}
            activeDot={{
              r: 5,
              fill: CURRENT,
              stroke: "var(--bg-sheet)",
              strokeWidth: 2,
            }}
            connectNulls={false}
            isAnimationActive={false}
          />
        )}
        {limit === null ? null : (
          <ReferenceLine
            y={limit}
            stroke="var(--text-primary)"
            strokeOpacity={0.6}
          />
        )}
        {selected === null ? null : (
          <ReferenceLine x={selected} stroke={CURRENT} strokeWidth={1.5} />
        )}
      </ComposedChart>
    </ChartContainer>
  );
}

function TrendTooltip({
  point: { current, previous },
  compare,
  limit,
}: {
  point: OverviewPoint;
  compare: boolean;
  limit: number | null;
}) {
  return (
    <div className="rov-tooltip">
      <strong>{pmDayText(current.day)}</strong>
      <p>
        <i className="rov-key" />
        {t("web.reports-overview.current")}
        <b>{overviewReadingText(current.reading)}</b>
      </p>
      {compare ? (
        <p>
          <i className="rov-key is-previous" />
          {pmDayText(previous.day)}
          <b>{overviewReadingText(previous.reading)}</b>
        </p>
      ) : null}
      {limit !== null && current.reading.kind === "count" ? (
        <small>{overviewPointLimitText(current.reading.count, limit)}</small>
      ) : null}
    </div>
  );
}

export interface BreakdownPlotProps {
  rows: {
    key: string;
    name: string;
    count: number;
    before: number | null;
    dim: boolean;
    selectable: boolean;
  }[];
  compare: boolean;
  onSelect: (key: string) => void;
}

export function OverviewBreakdownPlot({
  rows,
  compare,
  onSelect,
}: BreakdownPlotProps) {
  const names = new Map(rows.map(({ key, name }) => [key, name]));
  return (
    <ChartContainer
      className="rov-chart"
      config={{
        count: { label: t("web.reports-overview.current"), color: CURRENT },
      }}
      aria-hidden="true"
    >
      <BarChart
        data={rows}
        margin={{ top: 22, right: 0, bottom: 0, left: 0 }}
        barGap={4}
        accessibilityLayer={false}
        onClick={(state) => {
          const row = rows.find(({ key }) => key === String(state.activeLabel));
          if (row?.selectable) onSelect(row.key);
        }}
      >
        <CartesianGrid vertical={false} stroke={GRID} />
        <YAxis hide domain={[0, "dataMax"]} />
        <XAxis
          dataKey="key"
          tickFormatter={(key) => names.get(String(key)) ?? ""}
          tickLine={false}
          axisLine={false}
          interval={rows.length > 6 ? "preserveStartEnd" : 0}
          tickMargin={8}
          tick={TICK}
        />
        {compare ? (
          <Bar
            dataKey="before"
            fill={PREVIOUS_BAR}
            maxBarSize={38}
            radius={[4, 4, 0, 0]}
            isAnimationActive={false}
          >
            <LabelList
              dataKey="before"
              position="top"
              fontSize={12}
              fill="var(--text-secondary)"
            />
          </Bar>
        ) : null}
        <Bar
          dataKey="count"
          fill={CURRENT}
          maxBarSize={38}
          radius={[4, 4, 0, 0]}
          isAnimationActive={false}
        >
          {rows.map(({ key, dim }) => (
            <Cell key={key} fill={CURRENT} fillOpacity={dim ? 0.3 : 1} />
          ))}
          <LabelList
            dataKey="count"
            position="top"
            fontSize={13}
            fontWeight={600}
            fill="var(--text-primary)"
          />
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}
