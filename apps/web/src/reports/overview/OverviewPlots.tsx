// Adapted from BoardUI (revenue-chart-card, orders-chart-card) for Hum.
// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see ./BOARDUI-LICENSE
import { t } from "@hum/i18n/web";
import type { ReportOverviewSettings } from "@hum/session";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  XAxis,
  type XAxisTickContentProps,
  YAxis,
} from "recharts";
import { ChartContainer } from "@/chart.tsx";
import { axisNames } from "../../charts/marks.ts";
import * as plain from "../../charts/plain-chart.tsx";
import { pmDayText } from "../../pms-model.ts";
import {
  overviewPointLimitText,
  overviewReadingText,
} from "./overview-copy.ts";
import {
  type OverviewPoint,
  type OverviewReading,
  overviewTicks,
} from "./overview-model.ts";

export interface TrendPlotProps {
  points: OverviewPoint[];
  settings: ReportOverviewSettings;
  limit: number | null;
  selected: string | null;
  /** Absent while a date can't narrow the list. */
  onSelect?: (day: string) => void;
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
  const rows = points.map(({ current, previous }) => ({
    day: current.now ? null : current.day,
    current: countOf(current.reading),
    previous: previous && countOf(previous.reading),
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
  const last = rows.findLast(({ current }) => current !== null)?.current;
  const place = rows.findIndex(({ day }) => day !== null && day === selected);
  return (
    <plain.PlainTrend
      className="rov-chart"
      columns={style === "bars"}
      names={points.map(({ current }) => pmDayText(current.day))}
      current={rows.map(({ current }) => current)}
      previous={compare ? rows.map(({ previous }) => previous) : undefined}
      ticks={ticks.map((at) => ({ at, text: String(at) }))}
      level={
        limit === null
          ? undefined
          : {
              kind: "limit",
              at: limit,
              name: t("web.reports-overview.limitKey", { limit }),
            }
      }
      last={
        last == null ? undefined : { text: String(last), unfinished: false }
      }
      selected={place < 0 ? undefined : place}
      onSelect={(at) => {
        const row = rows[at];
        if (row?.day) onSelect?.(row.day);
      }}
      tooltip={(at) => {
        const point = points[at];
        return point ? (
          <TrendTooltip point={point} compare={compare} limit={limit} />
        ) : null;
      }}
    />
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
      {compare && previous ? (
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
    chosen: boolean;
    selectable: boolean;
  }[];
  compare: boolean;
  onSelect: (key: string) => void;
}

/** Draws the line under the chosen name exactly as wide as the name. */
function underline(group: SVGGElement | null) {
  const name = group?.querySelector("text")?.getBBox();
  const line = group?.querySelector("rect");
  line?.setAttribute("x", String(name?.x ?? 0));
  line?.setAttribute("width", String(name?.width ?? 0));
}

export function OverviewBreakdownPlot({
  rows,
  compare,
  onSelect,
}: BreakdownPlotProps) {
  const names = rows.map(({ name }) => name);
  const chosen = rows.findIndex((row) => row.chosen);
  const ticks = overviewTicks(
    Math.max(
      ...rows.map(({ count, before }) =>
        Math.max(count, compare ? (before ?? 0) : 0),
      ),
    ),
  );
  return (
    <ChartContainer className="rov-chart" config={{}} aria-hidden="true">
      <BarChart
        // recharts places a column that arrives later on the right.
        key={compare ? "beside" : "alone"}
        data={rows}
        margin={{ top: 22, right: 0, bottom: 4, left: 0 }}
        barGap={2}
        accessibilityLayer={false}
        onClick={(state) => {
          const row = rows.find(({ key }) => key === String(state.activeLabel));
          if (row?.selectable) onSelect(row.key);
        }}
      >
        <CartesianGrid {...plain.grid} />
        <ReferenceLine {...plain.baseline} />
        <YAxis hide domain={[0, ticks.at(-1) ?? 1]} ticks={ticks} />
        <XAxis
          {...plain.axis}
          dataKey="key"
          interval={0}
          tickMargin={8}
          tick={(tick: XAxisTickContentProps) => {
            const at = rows.findIndex(
              ({ key }) => key === String(tick.payload.value),
            );
            const width = Number(tick.width ?? 0);
            const name = axisNames(names, chosen, width)[at];
            if (!name) return null;
            const x =
              Number(tick.x) + name.middle - ((at + 0.5) * width) / rows.length;
            return (
              <g ref={(group) => underline(group)}>
                <plain.AxisName tick={{ ...tick, x }} strong={at === chosen}>
                  {name.text}
                </plain.AxisName>
                {at === chosen ? (
                  <rect
                    y={Number(tick.y) + 15}
                    height={2}
                    fill={plain.CURRENT}
                  />
                ) : null}
              </g>
            );
          }}
        />
        {compare ? (
          <Bar
            {...plain.column}
            dataKey="before"
            fill={plain.PREVIOUS}
            shape={plain.columnShape(plain.PREVIOUS, null, {
              lean: "end",
              quiet: true,
              above: (at) => rows[at]?.before?.toString(),
            })}
          />
        ) : null}
        <Bar
          {...plain.column}
          dataKey="count"
          fill={plain.CURRENT}
          shape={plain.columnShape(plain.CURRENT, null, {
            lean: compare ? "start" : "middle",
            above: (at) => rows[at]?.count.toString(),
          })}
        />
      </BarChart>
    </ChartContainer>
  );
}
