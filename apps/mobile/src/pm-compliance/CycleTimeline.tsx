import { t } from "@hum/i18n/mobile";
import { type PmCompliancePeriod, pmComplianceShare } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Defs, G, Path, Pattern, Rect } from "react-native-svg";
import { ChartControls, ChartLegend, ChartPlot } from "../charts/ChartPlot";
import {
  type AxisName,
  chartTicks,
  heightOf,
  plotHeight,
} from "../charts/plot.ts";
import { useChartShell } from "../charts/shell.ts";
import { Icon } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { HumText, Press } from "../shell/ui";
import { dayText, rateText } from "./copy.ts";
import { periodDates, periodResult, soFar } from "./history-copy.ts";
import { PeriodFigures } from "./PeriodFigures";

const strokes = "M-1 1L1 -1 M0 6L6 0 M5 7L7 5";

type Props = {
  periods: PmCompliancePeriod[];
  /** The site's day. A period that ends on it isn't finished. */
  today: string;
  open: (period: PmCompliancePeriod) => void;
};

/** On time and not on time in one column for each period, or a short list. */
export function CycleTimeline({ periods, today, open }: Props) {
  const populated = periods.filter((row) => row.due);
  const last = populated.at(-1);
  const end = periods.at(-1);
  if (!last || !end) return null;
  const when = (row: PmCompliancePeriod) =>
    row === end && end.to === today
      ? soFar(periodDates(row))
      : periodDates(row);
  if (populated.length <= 4)
    return (
      <View>
        {populated.map((row) => (
          <PeriodResult key={row.from} row={row} date={when(row)} open={open} />
        ))}
      </View>
    );
  return (
    <History
      periods={periods}
      unfinished={end.to === today}
      when={when}
      initial={last.from}
      open={open}
    />
  );
}

function PeriodResult({
  row,
  date,
  open,
}: {
  row: PmCompliancePeriod;
  date: string;
  open: Props["open"];
}) {
  const { colors, platform, type } = useChartShell();
  const rate = pmComplianceShare(row.on_time, row.due);
  const summary = [periodResult(row), rate === null ? null : rateText(rate)]
    .filter(Boolean)
    .join(" · ");
  return (
    <Press
      label={
        row.due
          ? t("mobile.pmHistory.open", { date, summary })
          : [date, summary].join(" · ")
      }
      state={{ disabled: !row.due }}
      onPress={row.due ? () => open(row) : undefined}
      style={[styles.result, { minHeight: touchTarget[platform].size }]}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      <View style={styles.fill}>
        <HumText type="meta" text={type.rowTitle} color={colors.textPrimary}>
          {date}
        </HumText>
        <HumText
          type="meta"
          text={type.rowMeta}
          tabular
          color={colors.textSecondary}
        >
          {summary}
        </HumText>
      </View>
      {row.due ? (
        <Icon name="chevron-right" size={14} color={colors.textMuted} />
      ) : null}
    </Press>
  );
}

function History({
  periods,
  unfinished,
  when,
  initial,
  open,
}: {
  periods: PmCompliancePeriod[];
  unfinished: boolean;
  when: (row: PmCompliancePeriod) => string;
  initial: string;
  open: Props["open"];
}) {
  const { colors, fontScale } = useChartShell();
  const [chosen, choose] = useState(initial);
  const count = periods.length;
  const index = Math.max(
    0,
    periods.findIndex(({ from }) => from === chosen),
  );
  const selected = periods[index];
  if (!selected) return null;
  const pick = (at: number) => {
    const period = periods[at];
    if (period) choose(period.from);
  };
  const ticks = chartTicks(periods.map(({ due }) => due));
  const step = (name: string, at: number) => {
    const to = periods[at];
    return {
      label: to ? [name, when(to)].join(" · ") : name,
      onStep: to ? () => pick(at) : undefined,
    };
  };
  const names = (width: number): AxisName[] => {
    const slot = width / count;
    const last = count - 1;
    const name = (at: number, weight: AxisName["weight"]) => {
      const row = periods[at];
      const day = dayText(
        row ? (at === last ? row.to : row.from) : selected.from,
        false,
      );
      return {
        x: (at + 0.5) * slot,
        text: unfinished && at === last ? soFar(day) : day,
        weight,
      };
    };
    const ends =
      fontScale >= largeTextScale
        ? [last, 0]
        : [last, 0, Math.floor(count / 2)];
    return [
      name(index, "chosen"),
      ...ends
        .filter((at) => at !== index)
        .map((at) => name(at, at === last ? "strong" : "plain")),
    ];
  };
  return (
    <View style={styles.history}>
      <ChartLegend
        items={[
          {
            label: t("mobile.pmHistory.onTime"),
            mark: (
              <View
                style={[styles.swatch, { backgroundColor: colors.clearText }]}
              />
            ),
          },
          {
            label: t("mobile.pmHistory.missed"),
            mark: (
              <Svg width={10} height={10}>
                <Rect width={10} height={10} fill={colors.amberText} />
                <Path
                  d="M0 4L4 0 M0 10L10 0 M6 10L10 6"
                  stroke={colors.surface}
                  strokeOpacity={0.46}
                  strokeWidth={1.4}
                />
              </Svg>
            ),
          },
        ]}
      />
      <ChartPlot
        label={t("mobile.pmHistory.chart")}
        said={[when(selected), periodResult(selected)].join(" · ")}
        ticks={ticks}
        count={count}
        columns
        picked={index}
        onPick={pick}
        names={names}
      >
        {(width) => (
          <Columns
            periods={periods}
            unfinished={unfinished}
            picked={index}
            width={width}
            top={ticks[0]}
          />
        )}
      </ChartPlot>
      <ChartControls
        earlier={step(t("mobile.pmHistory.previous"), index - 1)}
        later={step(t("mobile.pmHistory.next"), index + 1)}
      >
        <PeriodResult row={selected} date={when(selected)} open={open} />
      </ChartControls>
      <PeriodFigures
        rows={periods.map((row) => ({
          period: row,
          date: when(row),
          rate: pmComplianceShare(row.on_time, row.due),
          none: periodResult(row),
        }))}
        chosen={selected.from}
        open={open}
      />
    </View>
  );
}

function Columns({
  periods,
  unfinished,
  picked,
  width,
  top,
}: {
  periods: PmCompliancePeriod[];
  unfinished: boolean;
  picked: number;
  width: number;
  top: number;
}) {
  const { colors, fontScale } = useChartShell();
  const yOf = heightOf(top, fontScale);
  const slot = width / periods.length;
  const size = Math.min(slot - Math.max(2, slot * 0.3), 38);
  return (
    <Svg width={width} height={plotHeight} pointerEvents="none">
      <Defs>
        {(["late", "late-so-far"] as const).map((id) => (
          <Pattern
            key={id}
            id={id}
            width={6}
            height={6}
            patternUnits="userSpaceOnUse"
          >
            {id === "late" ? (
              <Rect width={6} height={6} fill={colors.amberText} />
            ) : null}
            <Path
              d={strokes}
              stroke={id === "late" ? colors.surface : colors.amberText}
              strokeOpacity={0.46}
              strokeWidth={1.4}
            />
          </Pattern>
        ))}
      </Defs>
      <Rect
        x={picked * slot}
        y={yOf(top)}
        width={slot}
        height={yOf(0) - yOf(top)}
        fill={colors.surfaceSubtle}
      />
      {periods.map((row, at) => {
        const x = (at + 0.5) * slot - size / 2;
        const open = unfinished && at === periods.length - 1;
        const part = (
          from: number,
          to: number,
          color: string,
          fill: string,
        ) => {
          if (to <= from) return null;
          const box = {
            x,
            y: yOf(to),
            width: size,
            height: yOf(from) - yOf(to),
          };
          // The outline sits inside the column's own edge.
          return open ? (
            <Rect
              x={box.x + 0.75}
              y={box.y + 0.75}
              width={Math.max(0, box.width - 1.5)}
              height={Math.max(0, box.height - 1.5)}
              fill={fill}
              stroke={color}
              strokeWidth={1.5}
              strokeDasharray="4 3"
            />
          ) : (
            <Rect {...box} fill={fill} />
          );
        };
        return (
          <G key={row.from}>
            {part(
              row.on_time,
              row.due,
              colors.amberText,
              open ? "url(#late-so-far)" : "url(#late)",
            )}
            {part(
              0,
              row.on_time,
              colors.clearText,
              open ? "none" : colors.clearText,
            )}
          </G>
        );
      })}
    </Svg>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  history: { gap: spacing.sm },
  swatch: { width: 10, height: 10 },
  result: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
});
