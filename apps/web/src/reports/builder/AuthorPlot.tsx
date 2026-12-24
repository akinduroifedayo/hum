import type { ReportChartUnit } from "@hum/session";
import { currentDots, previousDots, splitLine } from "@hum/session/chart-marks";
import {
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  DefaultZIndexes,
  Line,
  ReferenceLine,
  Sector,
  Text,
  Tooltip,
  usePlotArea,
  useXAxisScale,
  useYAxisScale,
  useYAxisTicks,
  XAxis,
  YAxis,
  type YAxisTickContentProps,
  ZIndexLayer,
} from "recharts";
import { ChartContainer } from "@/chart.tsx";
import { axisNames, dateNames } from "../../charts/marks.ts";
import { roundParts } from "../../charts/parts.ts";
import * as plain from "../../charts/plain-chart.tsx";
import { PlotKey } from "./AuthorKeys.tsx";
import {
  type AuthorDrawing,
  hueOf,
  markText,
  placeName,
  scaleAmounts,
} from "./author-words.ts";
import { inOrder } from "./fields.tsx";
import {
  axisOf,
  GAP,
  type PlotLabel,
  partsRoom,
  plotLabels,
} from "./plot-labels.ts";
import type { PlotSeries } from "./plot-model.ts";

const RING = 14;

interface PlotProps {
  plot: AuthorDrawing;
  /** Told whether the parts have numbers instead of names. */
  onNumbered: (numbered: boolean) => void;
}

function Label({ text, box, quiet }: PlotLabel) {
  return (
    <Text
      x={box.x + box.width / 2}
      y={box.y + box.height / 2}
      textAnchor="middle"
      verticalAnchor="middle"
      fontSize={12}
      fontWeight={quiet ? 400 : 600}
      fill={quiet ? "var(--text-secondary)" : "var(--text-primary)"}
      halo={plain.HALO}
    >
      {text}
    </Text>
  );
}

function useNumbered(numbered: boolean, onNumbered: (is: boolean) => void) {
  useEffect(() => onNumbered(numbered), [numbered, onNumbered]);
}

function useSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const read = () =>
      setSize(({ width, height }) =>
        width === node.clientWidth && height === node.clientHeight
          ? { width, height }
          : { width: node.clientWidth, height: node.clientHeight },
      );
    read();
    const watch = new ResizeObserver(read);
    watch.observe(node);
    return () => watch.disconnect();
  }, [ref]);
  return size;
}

function RoundPlot({ plot, onNumbered }: PlotProps) {
  const frame = useRef<HTMLDivElement>(null);
  const { width, height } = useSize(frame);
  const { radius, numbered, parts } = roundParts(
    plot.series.map((series) => ({
      name: plot.values
        ? `${series.label} ${markText(plot, series, 0)}`
        : series.label,
      value: series.values[0] ?? 0,
    })),
    width,
    height,
  );
  useNumbered(numbered, onNumbered);
  const several = parts.filter(({ from, to }) => to > from).length > 1;
  const middle = { cx: width / 2, cy: height / 2 };
  const inner = plot.donut ? Math.max(0, radius - RING) : 0;
  return (
    <div className="rb-chart" ref={frame}>
      <svg width={width} height={height} aria-hidden="true">
        {plot.series.map((series, at) => {
          const part = parts[at];
          return part && part.to > part.from ? (
            <Sector
              key={series.key}
              {...middle}
              innerRadius={inner}
              outerRadius={radius}
              startAngle={90 - part.from}
              endAngle={90 - part.to}
              fill={hueOf(series)}
              stroke={several ? "var(--bg-sheet)" : "none"}
              strokeWidth={GAP}
            />
          ) : null;
        })}
        {parts.map(({ words }, at) =>
          words ? (
            <Text
              key={plot.series[at]?.key}
              x={words.x}
              y={words.y}
              textAnchor={words.end ? "end" : "start"}
              verticalAnchor="middle"
              fontSize={12}
              fill="var(--text-primary)"
            >
              {words.name}
            </Text>
          ) : null,
        )}
        {plot.donut && plot.detail.total ? (
          <Text
            x={middle.cx}
            y={middle.cy}
            width={inner * 1.6}
            textAnchor="middle"
            verticalAnchor="middle"
            fontSize={16}
            fontWeight={600}
            fill="var(--text-primary)"
          >
            {plot.detail.total}
          </Text>
        ) : null}
      </svg>
    </div>
  );
}

/** An amount on a scale, told apart from the scale's others. */
function ScaleAmount({
  tick: { x, y, textAnchor, verticalAnchor, payload },
  id,
  unit,
}: {
  tick: YAxisTickContentProps;
  id: "main" | "bars";
  unit: ReportChartUnit;
}) {
  const values = (useYAxisTicks(id) ?? [payload]).map(({ value }) => value);
  return (
    <Text
      {...plain.axis.tick}
      x={x}
      y={y}
      textAnchor={textAnchor}
      verticalAnchor={verticalAnchor}
    >
      {scaleAmounts(values, unit)[values.indexOf(payload.value)]}
    </Text>
  );
}

function PlaceNames({ plot }: { plot: AuthorDrawing }) {
  const area = usePlotArea();
  const across = useXAxisScale();
  if (!area || !across) return null;
  const names = plot.places.map((_, at) => placeName(plot, at));
  const shown = plot.detail.dated
    ? dateNames(
        names,
        names.map(
          (_, at) => (across(at, { position: "middle" }) ?? 0) - area.x,
        ),
        0,
        area.width,
      )
    : axisNames(names, -1, area.width);
  return inOrder(shown).map(({ item: name, at, key }) => {
    const latest = plot.detail.dated && at === shown.length - 1;
    return name ? (
      <Text
        key={key}
        x={area.x + name.middle}
        y={area.y + area.height + 16}
        textAnchor="middle"
        verticalAnchor="middle"
        fontSize={12}
        fontWeight={latest ? 600 : 400}
        fill={latest ? "var(--text-primary)" : "var(--text-secondary)"}
      >
        {name.text}
      </Text>
    ) : null;
  });
}

function WordsOnPlot({
  plot,
  right,
  onNumbered,
}: PlotProps & { right: number }) {
  const area = usePlotArea();
  const across = useXAxisScale();
  const main = useYAxisScale("main");
  const bars = useYAxisScale("bars");
  const axis = axisOf(plot);
  const { labels, numbered } =
    area && across && main
      ? plotLabels(plot, {
          area,
          right,
          middle: (place) => across(place, { position: "middle" }) ?? area.x,
          up: (series, value) =>
            (axis(series) === "bars" ? bars : main)?.(value) ?? area.y,
        })
      : { labels: [], numbered: false };
  useNumbered(numbered, onNumbered);
  return (
    <ZIndexLayer zIndex={DefaultZIndexes.label}>
      {inOrder(labels).map(({ item, key }) => (
        <Label key={key} {...item} />
      ))}
    </ZIndexLayer>
  );
}

function Tip({ plot, place }: { plot: AuthorDrawing; place: number }) {
  return (
    <div className="plain-chart-tip">
      <p>
        <b>{placeName(plot, place)}</b>
      </p>
      {plot.series.map((series) => (
        <p key={series.key}>
          <PlotKey series={series} />
          {series.label}
          <b>{plot.detail.figure(series, place)}</b>
        </p>
      ))}
    </div>
  );
}

/** Parts sit a gap apart: whatever has a part under it gives up its foot. */
const stackShape =
  (draw: ReturnType<typeof plain.columnShape>, below: readonly PlotSeries[]) =>
  (props: Parameters<typeof draw>[0]) => {
    const raised = below.some(
      ({ values }) => (values[props.originalDataIndex] ?? 0) > 0,
    );
    return draw(
      raised && props.height > 0
        ? { ...props, height: Math.max(1, props.height - GAP) }
        : props,
    );
  };

function PlacesPlot({ plot, onNumbered }: PlotProps) {
  const frame = useRef<HTMLDivElement>(null);
  const { width } = useSize(frame);
  const right = partsRoom(plot, width);
  const axis = axisOf(plot);
  const { unfinished } = plot.detail;
  const columns = plot.series.filter(({ mark }) => mark === "bar");
  const lines = plot.series
    .filter(({ mark }) => mark !== "bar")
    .map((series) => ({
      series,
      hue: hueOf(series),
      yAxisId: axis(series),
      dots: (series.color === null ? previousDots : currentDots)(series.values),
      ...splitLine(series.values, unfinished && series.color !== null),
    }));
  const split = columns.some((series) => axis(series) === "bars");
  const rows = plot.places.map((_, at) => ({
    at,
    ...Object.fromEntries(
      plot.series.flatMap(({ key, values, trend }) => [
        [key, values[at] ?? null],
        [
          `${key}-trend`,
          trend && at === trend.start
            ? trend.from
            : trend && at === trend.end
              ? trend.to
              : null,
        ],
      ]),
    ),
    ...Object.fromEntries(
      lines.flatMap(({ series: { key, values }, firm, tail, dots }) => [
        [`${key}-firm`, firm[at] ?? null],
        [`${key}-tail`, tail?.[at] ?? null],
        [`${key}-dots`, dots[at] ? values[at] : null],
      ]),
    ),
  }));
  const scaleOf = (id: "main" | "bars") => {
    const units = plot.series.flatMap((series) =>
      axis(series) === id ? [series.unit] : [],
    );
    const [unit] = units;
    return {
      ...plain.axis,
      yAxisId: id,
      width: 44,
      // Half a work order or half a cycle is no step on a scale.
      allowDecimals: units.some(
        (each) => each !== "work_orders" && each !== "cycles",
      ),
      tick: (tick: YAxisTickContentProps) => (
        <ScaleAmount tick={tick} id={id} unit={unit ?? "hours"} />
      ),
    };
  };
  const zeroBased = plot.series.some(({ mark }) => mark !== "line");
  const belowZero = columns.some(({ values }) =>
    values.some((value) => value !== null && value < 0),
  );
  return (
    <div ref={frame}>
      <ChartContainer config={{}} className="rb-chart" aria-hidden="true">
        <ComposedChart
          // recharts places a column that arrives later on the right.
          key={columns.map(({ key }) => key).join()}
          data={rows}
          margin={{ top: 22, right, bottom: 0, left: 0 }}
          {...plain.columnGaps}
          accessibilityLayer={false}
        >
          <CartesianGrid {...plain.grid} yAxisId="main" />
          {belowZero ? (
            <ReferenceLine
              {...plain.baseline}
              yAxisId={split ? "bars" : "main"}
            />
          ) : null}
          <XAxis
            dataKey="at"
            height={28}
            tick={false}
            tickLine={false}
            axisLine={belowZero ? false : { stroke: "var(--border-strong)" }}
          />
          <YAxis
            {...scaleOf("main")}
            domain={[
              plot.axes.min ?? (zeroBased ? 0 : "auto"),
              plot.axes.max ?? "auto",
            ]}
            allowDataOverflow={plot.axes.min !== null || plot.axes.max !== null}
          />
          {split ? <YAxis {...scaleOf("bars")} orientation="right" /> : null}
          <Tooltip
            isAnimationActive={false}
            filterNull={false}
            cursor={
              columns.length > 0
                ? { fill: "var(--bg-elevated)" }
                : { stroke: "var(--border-strong)" }
            }
            content={({ active, label }) =>
              active && label !== undefined ? (
                <Tip plot={plot} place={Number(label)} />
              ) : null
            }
          />
          {lines.map(({ series, hue, yAxisId }) =>
            series.mark === "area" ? (
              <Area
                key={series.key}
                type="linear"
                isAnimationActive={false}
                dataKey={series.key}
                yAxisId={yAxisId}
                stroke="none"
                fill={hue}
                fillOpacity={0.1}
                connectNulls={false}
                dot={false}
                activeDot={false}
              />
            ) : null,
          )}
          {columns.map((series, at) => {
            const draw = plain.columnShape(
              hueOf(series),
              unfinished && series.color !== null
                ? plot.places.length - 1
                : null,
              {
                lean:
                  plot.stacked || columns.length === 1
                    ? "middle"
                    : at === 0
                      ? "end"
                      : "start",
              },
            );
            return (
              <Bar
                key={series.key}
                {...plain.column}
                {...(plot.stacked && { stackId: "stack" })}
                dataKey={series.key}
                yAxisId={axis(series)}
                fill={hueOf(series)}
                shape={
                  plot.stacked ? stackShape(draw, columns.slice(0, at)) : draw
                }
              />
            );
          })}
          {columns.length > 0
            ? lines.flatMap(({ series: { key }, yAxisId, tail }) =>
                [`${key}-firm`, ...(tail ? [`${key}-tail`] : [])].map(
                  (part) => (
                    <Line
                      key={`${part}-edge`}
                      {...plain.line}
                      dataKey={part}
                      yAxisId={yAxisId}
                      stroke="var(--bg-sheet)"
                      strokeWidth={plain.line.strokeWidth + 2 * GAP}
                      dot={false}
                      activeDot={false}
                    />
                  ),
                ),
              )
            : null}
          {lines.map(({ series, hue, yAxisId }) =>
            series.trend ? (
              <Line
                key={`${series.key}-trend`}
                {...plain.line}
                dataKey={`${series.key}-trend`}
                yAxisId={yAxisId}
                stroke={hue}
                strokeWidth={1}
                connectNulls
                dot={false}
                activeDot={false}
              />
            ) : null,
          )}
          {lines.flatMap(({ series, hue, yAxisId, tail }) => {
            const { key, color } = series;
            const shared = {
              ...plain.line,
              yAxisId,
              stroke: hue,
              dot: false,
              activeDot: plain.underPointer(hue),
            };
            return [
              <Line
                key={`${key}-firm`}
                {...shared}
                dataKey={`${key}-firm`}
                {...(color === null && { strokeDasharray: "5 4" })}
              />,
              tail ? (
                <Line
                  key={`${key}-tail`}
                  {...shared}
                  dataKey={`${key}-tail`}
                  strokeDasharray="2 3"
                />
              ) : null,
              // A line's own dots are cut in half at the edge of a fixed scale.
              <Line
                key={`${key}-dots`}
                {...plain.line}
                dataKey={`${key}-dots`}
                yAxisId={yAxisId}
                stroke="none"
                dot={{ r: 3, fill: hue, clipDot: false }}
                activeDot={false}
              />,
            ];
          })}
          {plot.references.map(({ label, value }) => (
            <ReferenceLine
              key={`${label}:${value}`}
              yAxisId="main"
              y={value}
              stroke="var(--border-control)"
              strokeWidth={1}
              ifOverflow="extendDomain"
            />
          ))}
          <PlaceNames plot={plot} />
          <WordsOnPlot plot={plot} right={right} onNumbered={onNumbered} />
        </ComposedChart>
      </ChartContainer>
    </div>
  );
}

/** The drawing alone. Its figures are in the table under it. */
export default function AuthorPlot(props: PlotProps) {
  return props.plot.series[0]?.mark === "slice" ? (
    <RoundPlot {...props} />
  ) : (
    <PlacesPlot {...props} />
  );
}
