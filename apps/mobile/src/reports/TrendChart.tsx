import { type BacklogMeasure, spokenText } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  GestureDetector,
  useCompetingGestures,
  usePanGesture,
  useTapGesture,
} from "react-native-gesture-handler";
import { useSharedValue } from "react-native-reanimated";
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  Stop,
} from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";
import { type FigureRow, FigureRows } from "../charts/FigureRows";
import { NextLines } from "../charts/NextLines";
import { chartTicks } from "../charts/plot.ts";
import { dayText } from "../pm-compliance/copy.ts";
import { trendMarks } from "../pm-compliance/trend-marks.ts";
import { ChartStep } from "../shell/ChartStep";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import {
  limitText,
  measureText,
  overviewCopy,
  pointDate,
  pointText,
  pointValue,
  previousText,
  sectionNames,
  showAllText,
} from "./overview-copy.ts";
import {
  areaPath,
  axisTicks,
  type OverviewWeeks,
  type TrendPoint,
} from "./overview-model.ts";

const plotHeight = 184;
const inset = 8;

interface TrendChartProps {
  current: readonly TrendPoint[];
  previous: readonly TrendPoint[] | null;
  weeks: OverviewWeeks;
  limit: number | null;
  measure: BacklogMeasure;
  picked: number;
  onPick: (index: number) => void;
}

/** Backlog week by week. A drag, a tap, the arrows or a screen reader picks a date. */
export function TrendChart(props: TrendChartProps) {
  const { look } = useShell();
  return look === "next" ? (
    <NextTrendChart {...props} />
  ) : (
    <TodayTrendChart {...props} />
  );
}

function NextTrendChart({
  current,
  previous,
  weeks,
  limit,
  measure,
  picked,
  onPick,
}: TrendChartProps) {
  const now = current.map(({ value }) => value);
  const then = previous?.map(({ value }) => value) ?? null;
  const last = now.findLast((value) => value !== null) ?? null;
  return (
    <View style={styles.next}>
      <NextLines
        label={sectionNames.trend}
        names={{ current: overviewCopy.current, previous: previousText(weeks) }}
        days={current.map((point) => pointDate(point, false))}
        current={now}
        previous={then}
        ticks={chartTicks([...now, ...(then ?? []), limit])}
        level={
          limit === null
            ? null
            : { kind: "limit", at: limit, name: limitText(limit, measure) }
        }
        last={last === null ? null : measureText(last, measure)}
        picked={picked}
        onPick={onPick}
        sayAt={(at) => {
          const point = current[at];
          const before = previous?.[at];
          return [
            ...(point ? [pointText(point, measure)] : []),
            ...(before
              ? [`${overviewCopy.previous} · ${pointText(before, measure)}`]
              : []),
          ];
        }}
        steps={overviewCopy}
      />
    </View>
  );
}

/** The new look's exact figures under the trend. A row opens that day's work. */
export function TrendFigures({
  current,
  previous,
  measure,
  onOpen,
}: Pick<TrendChartProps, "current" | "previous" | "measure"> & {
  onOpen: (point: TrendPoint) => void;
}) {
  return (
    <View style={styles.next}>
      <FigureRows
        head={[
          overviewCopy.current,
          ...(previous ? [overviewCopy.previous] : []),
        ]}
        rows={current
          .map((point, at): FigureRow => {
            const before = previous?.[at];
            return {
              key: point.day,
              date: pointDate(point, false),
              figures: [
                pointValue(point, measure),
                ...(before ? [pointValue(before, measure)] : []),
              ],
              ...(point.at !== null &&
                point.state === "known" && { onPress: () => onOpen(point) }),
            };
          })
          .reverse()}
        showAll={showAllText}
        showFewer={overviewCopy.showFewer}
      />
    </View>
  );
}

function TodayTrendChart({
  current,
  previous,
  weeks,
  limit,
  measure,
  picked,
  onPick,
}: TrendChartProps) {
  const { colors, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const [width, setWidth] = useState(0);
  const last = useSharedValue(-1);
  const count = current.length;
  const pickAt = (index: number) => {
    if (index >= 0 && index < count) onPick(index);
  };
  const scrub = (x: number) => {
    "worklet";
    const room = Math.max(width - 2 * inset, 1);
    const at = Math.min(
      count - 1,
      Math.max(0, Math.round(((x - inset) / room) * (count - 1))),
    );
    if (at !== last.get()) {
      last.set(at);
      scheduleOnRN(pickAt, at);
    }
  };
  const pan = usePanGesture({
    activeOffsetX: [-spacing.sm, spacing.sm],
    failOffsetY: [-spacing.sm, spacing.sm],
    maxPointers: 1,
    onActivate: (e) => {
      last.set(-1);
      scrub(e.x);
    },
    onUpdate: (e) => scrub(e.x),
  });
  const tap = useTapGesture({
    onActivate: (e) => {
      last.set(-1);
      scrub(e.x);
    },
  });
  const gesture = useCompetingGestures(pan, tap);
  const point = current[picked];
  const before = previous?.[picked];
  const first = current[0];
  if (!point || !first) return null;

  const ticks = axisTicks([
    ...current.map(({ value }) => value),
    ...(previous ?? []).map(({ value }) => value),
    limit,
  ]);
  const top = Math.max(...ticks);
  const marks = (points: readonly TrendPoint[]) =>
    trendMarks(
      points.map(({ value }) => (value === null ? null : (100 * value) / top)),
      width,
      plotHeight,
      inset,
    );
  const now = marks(current);
  const then = previous ? marks(previous) : null;
  const yOf = (value: number) =>
    inset + (plotHeight - 2 * inset) * (1 - value / top);
  const cursor =
    inset + (picked * (width - 2 * inset)) / Math.max(count - 1, 1);
  const dot = now.dots.find(({ at }) => at === picked);
  // A reading between two gaps has no line, so it needs a mark of its own.
  const alone = now.dots.filter(
    ({ at }) => !now.dots.some((other) => Math.abs(other.at - at) === 1),
  );
  const middle = current[Math.floor(count / 2)];
  const said = [
    pointText(point, measure),
    ...(before
      ? [`${overviewCopy.previous} · ${pointText(before, measure)}`]
      : []),
  ];
  const step = (delta: 1 | -1) => {
    const to = current[picked + delta];
    const name = delta < 0 ? overviewCopy.earlier : overviewCopy.later;
    return (
      <ChartStep
        delta={delta}
        label={to ? `${name} · ${pointText(to, measure)}` : name}
        onStep={to ? () => onPick(picked + delta) : undefined}
      />
    );
  };
  return (
    <View style={styles.chart}>
      <View style={styles.legend}>
        <LegendLine color={colors.focus} label={overviewCopy.current} />
        {previous ? (
          <LegendLine
            color={colors.dataLastPeriod}
            dash="5 4"
            label={previousText(weeks)}
          />
        ) : null}
        {limit === null ? null : (
          <LegendLine
            color={colors.textPrimary}
            thin
            label={limitText(limit, measure)}
          />
        )}
      </View>
      <View style={styles.graph}>
        <View
          style={styles.axis}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {(large ? [top, 0] : ticks).map((value) => (
            <HumText
              key={value}
              type="meta"
              color={colors.textSecondary}
              style={styles.values}
            >
              {value}
            </HumText>
          ))}
        </View>
        <GestureDetector gesture={gesture}>
          <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={spokenText(sectionNames.trend)}
            accessibilityValue={{
              min: 1,
              max: count,
              now: picked + 1,
              text: spokenText(said.join(", ")),
            }}
            accessibilityActions={[
              { name: "increment" },
              { name: "decrement" },
            ]}
            onAccessibilityAction={(e) => {
              const action = e.nativeEvent.actionName;
              if (action === "increment") pickAt(picked + 1);
              if (action === "decrement") pickAt(picked - 1);
            }}
            onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
            style={styles.plot}
          >
            {width > 0 ? (
              <Svg width={width} height={plotHeight} pointerEvents="none">
                <Defs>
                  <LinearGradient
                    id="overview-trend"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <Stop
                      offset="0"
                      stopColor={colors.focus}
                      stopOpacity={0.2}
                    />
                    <Stop
                      offset="1"
                      stopColor={colors.focus}
                      stopOpacity={0.02}
                    />
                  </LinearGradient>
                </Defs>
                {ticks.map((value) => (
                  <Path
                    key={value}
                    d={`M0 ${yOf(value)}L${width} ${yOf(value)}`}
                    stroke={colors.hairline}
                    strokeWidth={1}
                  />
                ))}
                <Path
                  d={areaPath(now.dots, yOf(0))}
                  fill="url(#overview-trend)"
                />
                <Path
                  d={`M${cursor} 0L${cursor} ${plotHeight}`}
                  stroke={colors.hairlineStrong}
                  strokeWidth={1}
                />
                {limit === null ? null : (
                  <Path
                    d={`M0 ${yOf(limit)}L${width} ${yOf(limit)}`}
                    stroke={colors.textPrimary}
                    strokeOpacity={0.6}
                    strokeWidth={1}
                  />
                )}
                {then ? (
                  <Path
                    d={then.path}
                    fill="none"
                    stroke={colors.dataLastPeriod}
                    strokeWidth={2}
                    strokeDasharray="5 4"
                  />
                ) : null}
                <Path
                  d={now.path}
                  fill="none"
                  stroke={colors.focus}
                  strokeWidth={2.5}
                  strokeLinejoin="round"
                />
                {alone.map(({ at, x, y }) => (
                  <Circle key={at} cx={x} cy={y} r={3} fill={colors.focus} />
                ))}
                {dot ? (
                  <Circle
                    cx={dot.x}
                    cy={dot.y}
                    r={5}
                    fill={colors.focus}
                    stroke={colors.surface}
                    strokeWidth={2}
                  />
                ) : null}
              </Svg>
            ) : null}
          </View>
        </GestureDetector>
      </View>
      <View
        style={styles.dates}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <HumText type="meta" color={colors.textSecondary}>
          {dayText(first.day, false)}
        </HumText>
        {middle && !large ? (
          <HumText type="meta" color={colors.textSecondary}>
            {dayText(middle.day, false)}
          </HumText>
        ) : null}
        <HumText type="meta" color={colors.textSecondary}>
          {overviewCopy.now}
        </HumText>
      </View>
      <View style={styles.controls}>
        <View style={styles.fill}>
          {said.map((line, i) => (
            <HumText
              key={line}
              type={i === 0 ? "row-title" : "meta"}
              color={i === 0 ? colors.textPrimary : colors.textSecondary}
              style={styles.values}
            >
              {line}
            </HumText>
          ))}
        </View>
        {step(-1)}
        {step(1)}
      </View>
    </View>
  );
}

function LegendLine({
  color,
  dash,
  thin = false,
  label,
}: {
  color: string;
  dash?: string;
  thin?: boolean;
  label: string;
}) {
  const { colors } = useShell();
  return (
    <View style={styles.key}>
      <Svg width={20} height={4}>
        <Path
          d="M0 2L20 2"
          stroke={color}
          strokeWidth={thin ? 1 : 2}
          strokeDasharray={dash}
        />
      </Svg>
      <HumText type="meta" color={colors.textSecondary}>
        {label}
      </HumText>
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { gap: spacing.sm, padding: spacing.lg },
  next: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  key: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  graph: { flexDirection: "row", gap: spacing.sm },
  axis: { alignItems: "flex-end", justifyContent: "space-between" },
  plot: { flex: 1, height: plotHeight },
  dates: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  controls: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  fill: { flex: 1, minWidth: 0 },
  values: { fontVariant: ["tabular-nums"] },
});
