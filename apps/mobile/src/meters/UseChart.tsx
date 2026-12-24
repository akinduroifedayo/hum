import { t } from "@hum/i18n/mobile";
import {
  usageBarHeight,
  usageChart,
  usageColumns,
  usageScale,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { G, Path, Rect } from "react-native-svg";
import { Section } from "../asset-types/ui";
import { ChartControls, ChartPlot, LineKey } from "../charts/ChartPlot";
import { PlotWords } from "../charts/LineChart";
import {
  type AxisName,
  axisText,
  chartTicks,
  heightOf,
  placeWords,
  plotHeight,
} from "../charts/plot.ts";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import { StatusLine } from "../work-orders/blocks";
import { meterDate, rateText } from "./copy.ts";
import type { MeterView } from "./data.ts";
import { chartDates } from "./view.ts";

type Bar = ReturnType<typeof usageColumns>[number];
/** `usageColumns` lays its columns out over this width. */
const drawnOver = 465;

/** What each reading says the machine did a day, over the last 30 days. */
export function UseChart({
  view,
  timeZone,
}: {
  view: MeterView;
  timeZone: string;
}) {
  const { colors, fontScale, type } = useShell();
  const [now] = useState(Date.now);
  const [chosen, choose] = useState<string>();
  const chart = usageChart(view.history, now, timeZone);
  if (!chart) return null;
  const bars = usageColumns(chart.bars);
  const average = Math.max(0, chart.average);
  const averageText = t("mobile.meters.chartAverage", {
    value: rateText(chart.average),
  });
  const found = bars.findIndex(({ id }) => id === chosen);
  const index = found < 0 ? bars.length - 1 : found;
  const bar = bars[index];
  const reading =
    bar && view.history.readings.find((each) => each.id === bar.id);
  const rate =
    bar &&
    t("mobile.meters.rate", {
      reading: t("mobile.meters.numberUnit", {
        value: rateText(bar.rate),
        unit: view.history.meter.unit,
      }),
    });
  const when =
    bar &&
    [meterDate(bar.at, timeZone), reading?.actor_name]
      .filter(Boolean)
      .join(" · ");
  const days = Math.max(31, ...bars.map(({ day }) => day + 1));
  const ticks = chartTicks([usageScale(bars, average)]);
  const yOf = heightOf(ticks[0], fontScale);
  const step = (name: string, at: number) => {
    const to = bars[at];
    return {
      label: to ? [name, meterDate(to.at, timeZone)].join(" · ") : name,
      onStep: to ? () => choose(to.id) : undefined,
    };
  };
  // A day may hold no reading or several: the nearest one, then the next.
  const pick = (day: number) => {
    const least = Math.min(...bars.map((each) => Math.abs(each.day - day)));
    const near = bars.filter((each) => Math.abs(each.day - day) === least);
    const at = near.findIndex((each) => each.id === bar?.id);
    const next = near[(at + 1) % near.length];
    if (next && (least === 0 || at < 0)) choose(next.id);
  };
  const names = (width: number): AxisName[] => {
    const slot = width / days;
    const [first = "", middle = "", last = ""] = chartDates(now, timeZone);
    const ends: AxisName[] = [
      { x: (days - 0.5) * slot, text: last, weight: "strong" },
      { x: slot / 2, text: first, weight: "plain" },
    ];
    return fontScale >= largeTextScale
      ? ends
      : [...ends, { x: width / 2, text: middle, weight: "plain" }];
  };
  const averageName = (width: number) =>
    placeWords({
      lines: bars.map((each) => {
        const { x, size, y } = columnOf(each, width, ticks[0], yOf);
        return [
          { x, y: yOf(0) },
          { x, y },
          { x: x + size, y },
          { x: x + size, y: yOf(0) },
        ];
      }),
      grid: ticks.map(yOf),
      last: null,
      level: { y: yOf(average), name: averageText },
      width,
      floor: yOf(0),
      scale: fontScale,
    }).level;
  const words = bar && (
    <View accessible accessibilityLiveRegion="polite" style={styles.words}>
      <HumText
        type="body"
        text={type.rowTitle}
        tabular
        color={colors.textPrimary}
      >
        {rate}
      </HumText>
      <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
        {when}
      </HumText>
      {bar.flagged ? (
        <StatusLine
          size="row"
          icon="warning"
          label={t("mobile.meters.excluded")}
          color={colors.amberText}
        />
      ) : null}
    </View>
  );
  return (
    <Section title={t("mobile.meters.useChart")} flush>
      <View style={styles.chart}>
        <ChartPlot
          label={[t("mobile.meters.useChart"), averageText].join(" · ")}
          said={[
            rate,
            when,
            bar?.flagged ? t("mobile.meters.excluded") : undefined,
          ]
            .filter(Boolean)
            .join(" · ")}
          ticks={ticks}
          tickText={rateText}
          count={days}
          columns
          picked={bar?.day ?? days - 1}
          onPick={pick}
          onStep={(delta) => {
            const to = bars[index + delta];
            if (to) choose(to.id);
          }}
          names={names}
          foot={(width) =>
            averageName(width) ? null : (
              <View style={styles.named}>
                <LineKey color={colors.controlLine} width={1} />
                <HumText
                  type="meta"
                  text={axisText}
                  tabular
                  color={colors.textSecondary}
                  style={styles.shrink}
                >
                  {averageText}
                </HumText>
              </View>
            )
          }
        >
          {(width) => {
            const name = averageName(width);
            return (
              <>
                <Svg width={width} height={plotHeight} pointerEvents="none">
                  {bars.map((each) => (
                    <Column
                      key={each.id}
                      bar={each}
                      picked={each.id === bar?.id}
                      width={width}
                      top={ticks[0]}
                      yOf={yOf}
                    />
                  ))}
                  <Path
                    d={`M0 ${yOf(average)}L${width} ${yOf(average)}`}
                    stroke={colors.controlLine}
                    strokeWidth={1}
                  />
                </Svg>
                {name ? (
                  <PlotWords
                    box={name}
                    width={width}
                    color={colors.textSecondary}
                    text={averageText}
                  />
                ) : null}
              </>
            );
          }}
        </ChartPlot>
        {bars.length < 2 ? (
          words
        ) : (
          <ChartControls
            earlier={step(t("mobile.meters.earlier"), index - 1)}
            later={step(t("mobile.meters.later"), index + 1)}
          >
            {words}
          </ChartControls>
        )}
        {bars.some(({ flagged }) => flagged) ? (
          <HumText type="body" text={axisText} color={colors.textSecondary}>
            {t("mobile.meters.chartFlaggedOutline")}
          </HumText>
        ) : null}
      </View>
    </Section>
  );
}

/** Where a column stands. Its slot is the part of the day it may use. */
function columnOf(
  bar: Bar,
  width: number,
  top: number,
  yOf: (value: number) => number,
) {
  const left = (bar.left * width) / drawnOver;
  const slot = (bar.slot * width) / drawnOver;
  // Readings of one day share its room, so the gap shrinks with the slot.
  const size = Math.max(1, Math.min(slot * 0.7, 38));
  const { height, capped } = usageBarHeight(bar, top, yOf(0) - yOf(top));
  return {
    left,
    slot,
    size,
    x: left + (slot - size) / 2,
    y: yOf(0) - height,
    height,
    capped,
  };
}

/** A counted reading is solid. One to check has an outline only. */
function Column({
  bar,
  picked,
  width,
  top,
  yOf,
}: {
  bar: Bar;
  picked: boolean;
  width: number;
  top: number;
  yOf: (value: number) => number;
}) {
  const { colors } = useShell();
  const { left, slot, size, x, y, height, capped } = columnOf(
    bar,
    width,
    top,
    yOf,
  );
  // An outline stays hollow on the thinnest column.
  const line = Math.min(1.5, size / 3);
  return (
    <G>
      {picked ? (
        <Rect
          x={left}
          y={yOf(top)}
          width={slot}
          height={yOf(0) - yOf(top)}
          fill={colors.surfaceSubtle}
        />
      ) : null}
      {bar.flagged ? (
        <Rect
          x={x + line / 2}
          y={y + line / 2}
          width={size - line}
          height={Math.max(0, height - line)}
          fill="none"
          stroke={colors.dataLimit}
          strokeWidth={line}
        />
      ) : (
        <Rect
          x={x}
          y={y}
          width={size}
          height={height}
          fill={colors.dataSeries1}
        />
      )}
      {capped ? (
        <Path
          d={`M${left} ${y + 12}l${slot} -4v3l${-slot} 4z`}
          fill={picked ? colors.surfaceSubtle : colors.surface}
        />
      ) : null}
    </G>
  );
}

const styles = StyleSheet.create({
  chart: { padding: spacing.lg, gap: spacing.md },
  words: { gap: 2 },
  named: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  shrink: { flexShrink: 1 },
});
