import { spokenText } from "@hum/session";
import { LINE } from "@hum/session/chart-marks";
import { spacing } from "@hum/tokens";
import { type ReactNode, useState } from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Svg, { Path } from "react-native-svg";
import { ChartStep } from "../shell/ChartStep";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import {
  type AxisName,
  axisText,
  figureWidth,
  heightOf,
  placeNames,
  plotHeight,
  strongAxisText,
} from "./plot.ts";
import { useScrub } from "./scrub.ts";

/**
 * A chart's plot: a scale, gridlines, the marks a chart draws and the
 * names under them. A drag, a tap or a screen reader picks a place.
 */
export function ChartPlot({
  label,
  said,
  ticks,
  tickText = String,
  count,
  columns = false,
  picked,
  onPick,
  onStep,
  names,
  foot,
  children,
}: {
  label: string;
  /** The picked place in words. */
  said: string;
  /** Highest first, down to zero. */
  ticks: readonly number[];
  tickText?: (value: number) => string;
  count: number;
  /** Places are columns side by side, not points along a line. */
  columns?: boolean;
  picked: number;
  onPick: (at: number) => void;
  /** A screen reader's step, where the next mark is not the next place. */
  onStep?: (delta: -1 | 1) => void;
  /** Most important first. */
  names: (width: number) => AxisName[];
  /** Under the names, for words the plot is too narrow to hold. */
  foot?: (width: number) => ReactNode;
  children: (width: number) => ReactNode;
}) {
  const { colors, fontScale } = useShell();
  const [width, setWidth] = useState(0);
  const pickAt = (at: number) => {
    if (at >= 0 && at < count) onPick(at);
  };
  const step = onStep ?? ((delta) => pickAt(picked + delta));
  const gesture = useScrub(count, width, columns, pickAt);
  const large = fontScale >= largeTextScale;
  const yOf = heightOf(ticks[0] ?? 1, fontScale);
  const line = LINE * fontScale;
  const scale = large ? ticks.filter((_, at) => at !== 1) : ticks;
  const scaleWidth = Math.max(
    ...ticks.map((tick) => figureWidth(tickText(tick)) * fontScale),
  );
  const beside = scaleWidth + spacing.sm;
  // Large names need the room under the scale too.
  const placed =
    width > 0
      ? placeNames(names(width), width, fontScale, large ? beside : 0)
      : [];
  const rows = placed.some(({ text }) => text.includes("\n")) ? 2 : 1;
  return (
    <View style={styles.graph}>
      <View
        style={{ width: scaleWidth }}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {scale.map((tick) => (
          <HumText
            key={tick}
            type="meta"
            text={axisText}
            tabular
            color={colors.textSecondary}
            style={[styles.tick, { top: yOf(tick) - line / 2 }]}
          >
            {tickText(tick)}
          </HumText>
        ))}
      </View>
      <View style={styles.fill}>
        <GestureDetector gesture={gesture}>
          <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={spokenText(label)}
            accessibilityValue={{
              min: 1,
              max: count,
              now: picked + 1,
              text: spokenText(said),
            }}
            accessibilityActions={[
              { name: "increment" },
              { name: "decrement" },
            ]}
            onAccessibilityAction={(e) => {
              const action = e.nativeEvent.actionName;
              if (action === "increment") step(1);
              if (action === "decrement") step(-1);
            }}
            onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
            style={{ height: plotHeight }}
          >
            {width > 0 ? (
              <>
                <Svg
                  width={width}
                  height={plotHeight}
                  pointerEvents="none"
                  style={styles.grid}
                >
                  {ticks.map((tick) => (
                    <Path
                      key={tick}
                      d={`M0 ${yOf(tick)}L${width} ${yOf(tick)}`}
                      stroke={
                        tick === 0 ? colors.hairlineStrong : colors.hairline
                      }
                      strokeWidth={1}
                    />
                  ))}
                </Svg>
                {children(width)}
              </>
            ) : null}
          </View>
        </GestureDetector>
        <View
          style={{ height: rows * line + 2 }}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {placed.map(({ x, left, width: wide, text, weight, align }) => (
            <View
              key={x}
              style={[
                styles.name,
                // One too wide for the plot runs on under the scale.
                { maxWidth: beside + width },
                // Counted, not measured, so a name may run a little wider.
                align === "flex-start"
                  ? { left }
                  : align === "flex-end"
                    ? { right: width - left - wide }
                    : {
                        left: left - spacing.sm,
                        width: wide + 2 * spacing.sm,
                        alignItems: align,
                      },
              ]}
            >
              <View
                style={
                  weight === "chosen" && [
                    styles.chosen,
                    { borderColor: colors.dataSeries1 },
                  ]
                }
              >
                <HumText
                  type="meta"
                  text={weight === "plain" ? axisText : strongAxisText}
                  tabular
                  lines={{ normal: 1, large: text.includes("\n") ? 2 : 1 }}
                  style={styles[align]}
                  color={
                    weight === "plain"
                      ? colors.textSecondary
                      : colors.textPrimary
                  }
                >
                  {text}
                </HumText>
              </View>
            </View>
          ))}
        </View>
        {width > 0 ? foot?.(width) : null}
      </View>
    </View>
  );
}

/** What the marks are, in words. A chart of one series has none. */
export function ChartLegend({
  items,
}: {
  items: readonly { label: string; mark: ReactNode }[];
}) {
  const { colors } = useShell();
  return (
    <View style={styles.legend}>
      {items.map(({ label, mark }) => (
        <View key={label} style={styles.key}>
          {mark}
          <HumText
            type="meta"
            text={axisText}
            color={colors.textSecondary}
            style={styles.shrink}
          >
            {label}
          </HumText>
        </View>
      ))}
    </View>
  );
}

export function LineKey({
  color,
  dash,
  width = 1.75,
}: {
  color: string;
  dash?: string;
  width?: number;
}) {
  return (
    <Svg width={20} height={4}>
      <Path
        d="M0 2L20 2"
        stroke={color}
        strokeWidth={width}
        strokeDasharray={dash}
      />
    </Svg>
  );
}

/**
 * The picked place in words, and a button to each side of it. Large words get
 * the card's whole width, under the buttons, which then stay in one place.
 */
export function ChartControls({
  earlier,
  later,
  children,
}: {
  earlier: { label: string; onStep: (() => void) | undefined };
  later: { label: string; onStep: (() => void) | undefined };
  children: ReactNode;
}) {
  const { fontScale } = useShell();
  const steps = (
    <View style={styles.steps}>
      <ChartStep delta={-1} {...earlier} />
      <ChartStep delta={1} {...later} />
    </View>
  );
  return fontScale >= largeTextScale ? (
    <View style={styles.stacked}>
      {steps}
      {children}
    </View>
  ) : (
    <View style={styles.controls}>
      <View style={styles.fill}>{children}</View>
      {steps}
    </View>
  );
}

const styles = StyleSheet.create({
  graph: { flexDirection: "row", gap: spacing.sm },
  fill: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  tick: { position: "absolute", right: 0 },
  grid: { position: "absolute", left: 0, top: 0 },
  name: { position: "absolute", top: 0 },
  "flex-start": { textAlign: "left" },
  center: { textAlign: "center" },
  "flex-end": { textAlign: "right" },
  chosen: { borderBottomWidth: 2 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  key: {
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  controls: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  stacked: { gap: spacing.sm },
  steps: { flexDirection: "row", justifyContent: "flex-end", gap: spacing.sm },
});
