import type { CSSProperties } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { type ChartConfig, ChartContainer } from "@/chart.tsx";
import {
  colorOf,
  isolatedValues,
  type Plot,
  type PlotSeries,
} from "./plot-model.ts";

const compact = (value: number) =>
  value.toLocaleString(undefined, {
    notation: "compact",
    maximumFractionDigits: 1,
  });

const tick = { fontSize: 12, fill: "var(--text-secondary)" };
const still = { isAnimationActive: false } as const;

interface TipProps {
  active?: boolean;
  label?: string | number;
}

function Tip({ plot, active, label }: TipProps & { plot: Plot }) {
  const at = Number(label);
  const place = plot.places[at];
  if (!active || place === undefined) return null;
  return (
    <div className="rb-tip">
      <strong>{place}</strong>
      {plot.series.map((series) => (
        <span key={series.key}>
          <i style={{ background: colorOf(series.color) }} />
          {series.label}
          <b>{plot.text(series, at)}</b>
        </span>
      ))}
    </div>
  );
}

function Gauge({ plot, series }: { plot: Plot; series: PlotSeries }) {
  const value = series.values[0] ?? null;
  const end = plot.axes.max ?? 100;
  const turn = value === null ? 0 : Math.min(1, Math.max(0, value / end));
  const style: CSSProperties & Record<`--${string}`, string | number> = {
    "--rb-gauge": turn,
    "--rb-gauge-color": colorOf(series.color),
  };
  return (
    <div className="rb-gauge" style={style} aria-hidden="true">
      <span>{plot.text(series, 0)}</span>
    </div>
  );
}

/** The drawing alone. Its figures are in the table beside it. */
export default function ChartPlot({
  plot,
  gradientId,
}: {
  plot: Plot;
  gradientId: string;
}) {
  const [first] = plot.series;
  if (!first) return null;
  if (first.mark === "gauge") return <Gauge plot={plot} series={first} />;
  const config: ChartConfig = Object.fromEntries(
    plot.series.map(({ key, label, color }) => [
      key,
      { label, color: colorOf(color) },
    ]),
  );

  if (first.mark === "slice")
    return (
      <ChartContainer config={config} className="rb-chart" aria-hidden="true">
        <PieChart accessibilityLayer={false}>
          <Pie
            {...still}
            data={plot.series.map((series) => ({
              name: series.label,
              value: series.values[0] ?? 0,
            }))}
            dataKey="value"
            nameKey="name"
            innerRadius={plot.donut ? "58%" : 0}
            outerRadius="82%"
            stroke="var(--bg-sheet)"
            strokeWidth={2}
            label={({ index }: { index?: number }) => {
              const series = plot.series[index ?? -1];
              if (!series) return "";
              return plot.values
                ? `${series.label} ${plot.text(series, 0)}`
                : series.label;
            }}
            labelLine={{ stroke: "var(--border-strong)" }}
          >
            {plot.series.map(({ key, color }) => (
              <Cell key={key} fill={colorOf(color)} />
            ))}
          </Pie>
        </PieChart>
      </ChartContainer>
    );

  const split = new Set(plot.series.map(({ unit }) => unit)).size > 1;
  const axisOf = ({ mark }: PlotSeries) =>
    split && mark === "bar" ? "bars" : "main";
  const isolated =
    plot.places.length === 1
      ? []
      : plot.series
          .filter(({ mark }) => mark !== "bar")
          .map((series) => ({
            series,
            key: `${series.key}-isolated`,
            values: isolatedValues(series.values),
          }))
          .filter(({ values }) => values.some((value) => value !== null));
  const data = plot.places.map((_, at) => ({
    at,
    ...Object.fromEntries(
      isolated.map(({ key, values }) => [key, values[at] ?? null]),
    ),
    ...Object.fromEntries(
      plot.series.flatMap(({ key, values, trend }) => [
        [key, values[at] ?? null],
        ...(trend
          ? [
              [
                `${key}-trend`,
                at === trend.start
                  ? trend.from
                  : at === trend.end
                    ? trend.to
                    : null,
              ],
            ]
          : []),
      ]),
    ),
  }));
  const zeroBased = plot.series.some(({ mark }) => mark !== "line");
  const area = plot.series.find(({ mark }) => mark === "area") ?? first;
  const areaColor = colorOf(area.color);
  return (
    <ChartContainer config={config} className="rb-chart" aria-hidden="true">
      <ComposedChart
        data={data}
        margin={{ top: 12, right: 12, bottom: 4, left: 0 }}
        accessibilityLayer={false}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={areaColor} stopOpacity={0.2} />
            <stop offset="100%" stopColor={areaColor} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--border-hairline)" />
        <XAxis
          dataKey="at"
          tick={tick}
          tickLine={false}
          axisLine={{ stroke: "var(--border-hairline)" }}
          tickFormatter={(at: number) => plot.places[at] ?? ""}
          minTickGap={24}
        />
        <YAxis
          yAxisId="main"
          tick={tick}
          tickLine={false}
          axisLine={false}
          width={44}
          tickFormatter={compact}
          domain={[
            plot.axes.min ?? (zeroBased ? 0 : "auto"),
            plot.axes.max ?? "auto",
          ]}
          allowDataOverflow={plot.axes.min !== null || plot.axes.max !== null}
        />
        {split ? (
          <YAxis
            yAxisId="bars"
            orientation="right"
            tick={tick}
            tickLine={false}
            axisLine={false}
            width={44}
            tickFormatter={compact}
          />
        ) : null}
        <Tooltip
          {...still}
          cursor={{ stroke: "var(--border-strong)", fill: "var(--bg-tray)" }}
          content={({ active, label }: TipProps) => (
            <Tip plot={plot} active={active} label={label} />
          )}
        />
        {plot.series.map((series) => {
          const color = colorOf(series.color);
          const shared = {
            ...still,
            dataKey: series.key,
            yAxisId: axisOf(series),
          };
          const labels = plot.values ? (
            <LabelList
              dataKey={series.key}
              position="top"
              fontSize={12}
              fill="var(--text-primary)"
              formatter={(value: unknown) =>
                typeof value === "number" ? compact(value) : ""
              }
            />
          ) : null;
          if (series.mark === "bar")
            return (
              <Bar
                key={series.key}
                {...shared}
                fill={color}
                stackId={plot.stacked ? "stack" : undefined}
                stroke={plot.stacked ? "var(--bg-sheet)" : undefined}
                strokeWidth={plot.stacked ? 2 : 0}
                radius={plot.stacked ? 0 : [4, 4, 0, 0]}
                maxBarSize={40}
              >
                {labels}
              </Bar>
            );
          if (series.mark === "area")
            return (
              <Area
                key={series.key}
                {...shared}
                type="monotone"
                stroke={color}
                strokeWidth={2.5}
                fill={`url(#${gradientId})`}
                connectNulls={false}
                dot={plot.places.length === 1}
              >
                {labels}
              </Area>
            );
          return (
            <Line
              key={series.key}
              {...shared}
              type="monotone"
              stroke={color}
              strokeWidth={series.color === null ? 1.5 : 2.5}
              strokeDasharray={series.color === null ? "5 5" : undefined}
              connectNulls={false}
              dot={plot.places.length === 1}
            >
              {series.color === null ? null : labels}
            </Line>
          );
        })}
        {isolated.map(({ series, key }) => (
          <Line
            key={key}
            {...still}
            dataKey={key}
            yAxisId={axisOf(series)}
            stroke="none"
            connectNulls={false}
            dot={{
              r: 3,
              fill: colorOf(series.color),
              strokeWidth: 0,
              clipDot: false,
            }}
            activeDot={false}
          />
        ))}
        {plot.series.map((series) =>
          series.trend ? (
            <Line
              key={`${series.key}-trend`}
              {...still}
              dataKey={`${series.key}-trend`}
              yAxisId={axisOf(series)}
              stroke={colorOf(series.color)}
              strokeWidth={1.5}
              strokeDasharray="2 4"
              connectNulls
              dot={false}
              activeDot={false}
            />
          ) : null,
        )}
        {plot.references.map(({ label, value }) => (
          <ReferenceLine
            key={`${label}:${value}`}
            yAxisId="main"
            y={value}
            stroke="var(--text-muted)"
            strokeDasharray="4 4"
            ifOverflow="extendDomain"
            label={{
              value: label,
              position: "insideTopRight",
              fontSize: 12,
              fill: "var(--text-secondary)",
            }}
          />
        ))}
      </ComposedChart>
    </ChartContainer>
  );
}
