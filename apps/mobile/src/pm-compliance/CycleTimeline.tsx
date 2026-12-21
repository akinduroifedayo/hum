import { t } from "@hum/i18n/mobile";
import {
  type PmCompliancePeriod,
  pmComplianceShare,
  spokenText,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { memo, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  GestureDetector,
  useCompetingGestures,
  usePanGesture,
  useTapGesture,
} from "react-native-gesture-handler";
import { useSharedValue } from "react-native-reanimated";
import Svg, { Defs, G, Path, Pattern, Rect } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";
import { ChartStep } from "../shell/ChartStep";
import { Icon } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { datesText, dayText, rateText } from "./copy.ts";

function date(row: PmCompliancePeriod) {
  return row.from === row.to
    ? dayText(row.from, false)
    : datesText(row.from, row.to);
}
function result(row: PmCompliancePeriod) {
  return row.due
    ? t("mobile.pmHistory.compare", { onTime: row.on_time, due: row.due })
    : t("mobile.pmHistory.noDue");
}

type Props = {
  periods: PmCompliancePeriod[];
  open: (period: PmCompliancePeriod) => void;
};

export function CycleTimeline({ periods, open }: Props) {
  const populated = periods.filter((p) => p.due);
  const last = populated.at(-1);
  if (!last) return null;
  if (populated.length <= 4)
    return (
      <View>
        {populated.map((row) => (
          <Result key={row.from} row={row} open={open} />
        ))}
      </View>
    );
  return <History periods={periods} open={open} initial={last.from} />;
}

function Result({
  row,
  open,
}: {
  row: PmCompliancePeriod;
  open: Props["open"];
}) {
  const { colors, platform } = useShell();
  const rate = pmComplianceShare(row.on_time, row.due);
  const summary = [result(row), rate === null ? null : rateText(rate)]
    .filter(Boolean)
    .join(" · ");
  return (
    <Press
      label={
        row.due
          ? t("mobile.pmHistory.open", { date: date(row), summary })
          : [date(row), summary].join(" · ")
      }
      state={{ disabled: !row.due }}
      onPress={row.due ? () => open(row) : undefined}
      style={[styles.result, { minHeight: touchTarget[platform].size }]}
    >
      <View style={styles.fill}>
        <HumText type="body" color={colors.textPrimary} style={styles.date}>
          {date(row)}
        </HumText>
        <HumText type="meta" color={colors.textSecondary} style={styles.values}>
          {summary}
        </HumText>
      </View>
      {row.due > 0 && (
        <Icon name="arrow-up-right" size={16} color={colors.textSecondary} />
      )}
    </Press>
  );
}

const Columns = memo(function Columns({
  periods,
  width,
  max,
}: {
  periods: PmCompliancePeriod[];
  width: number;
  max: number;
}) {
  const { colors } = useShell();
  const slot = width / periods.length;
  const size = Math.min(slot * 0.7, 30);
  return (
    <Svg width={width} height={plotHeight} pointerEvents="none">
      <Defs>
        <Pattern
          id="late-cycle"
          width={6}
          height={6}
          patternUnits="userSpaceOnUse"
        >
          <Rect width={6} height={6} fill={colors.amberText} />
          <Path
            d="M-1 1L1 -1 M0 6L6 0 M5 7L7 5"
            stroke={colors.surface}
            strokeOpacity={0.46}
            strokeWidth={1.4}
          />
        </Pattern>
      </Defs>
      {periods.map((p, i) => {
        const x = (i + 0.5) * slot - size / 2;
        const total = (plotHeight * p.due) / max;
        const onTime = (plotHeight * p.on_time) / max;
        return (
          <G key={p.from}>
            {total > onTime && (
              <Rect
                x={x}
                y={plotHeight - total}
                width={size}
                height={total - onTime}
                fill="url(#late-cycle)"
              />
            )}
            {onTime > 0 && (
              <Rect
                x={x}
                y={plotHeight - onTime}
                width={size}
                height={onTime}
                fill={colors.clearText}
              />
            )}
          </G>
        );
      })}
    </Svg>
  );
});
function History({ periods, open, initial }: Props & { initial: string }) {
  const { colors } = useShell();
  const [chosen, select] = useState(initial);
  const [width, setWidth] = useState(0);
  const last = useSharedValue(-1);
  const count = periods.length;
  const index = Math.max(
    0,
    periods.findIndex((p) => p.from === chosen),
  );
  const setAt = (at: number) => {
    const period = periods[at];
    if (period) select(period.from);
  };
  const scrub = (x: number) => {
    "worklet";
    const at = Math.min(
      count - 1,
      Math.max(0, Math.floor((x / Math.max(width, 1)) * count)),
    );
    if (at !== last.get()) {
      last.set(at);
      scheduleOnRN(setAt, at);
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
  const selected = periods[index],
    first = periods[0],
    end = periods.at(-1);
  if (!selected || !first || !end) return null;
  const max = Math.max(...periods.map((p) => p.due));
  const step = (delta: 1 | -1) => {
    const to = periods[index + delta];
    const name =
      delta < 0 ? t("mobile.pmHistory.previous") : t("mobile.pmHistory.next");
    return (
      <ChartStep
        delta={delta}
        label={to ? [name, date(to)].join(" · ") : name}
        onStep={to ? () => select(to.from) : undefined}
      />
    );
  };
  return (
    <View style={styles.history}>
      <View style={styles.legend}>
        <HumText type="meta" style={styles.date} color={colors.textPrimary}>
          {t("mobile.pmHistory.chart")}
        </HumText>
        {[
          [colors.clearText, t("mobile.pmHistory.onTime")],
          [colors.amberText, t("mobile.pmHistory.missed")],
        ].map(([color, label]) => (
          <View style={styles.key} key={label}>
            <View style={[styles.swatch, { backgroundColor: color }]}>
              {color === colors.amberText && (
                <Svg width={10} height={10}>
                  <Path
                    d="M0 4L4 0 M0 10L10 0 M6 10L10 6"
                    stroke={colors.surface}
                    strokeOpacity={0.54}
                    strokeWidth={1.4}
                  />
                </Svg>
              )}
            </View>
            <HumText type="meta" color={colors.textSecondary}>
              {label}
            </HumText>
          </View>
        ))}
      </View>
      <View style={styles.graph}>
        <View
          style={styles.axis}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {[max, 0].map((value) => (
            <HumText key={value} type="meta" color={colors.textSecondary}>
              {value}
            </HumText>
          ))}
        </View>
        <GestureDetector gesture={gesture}>
          <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={spokenText(t("mobile.pmHistory.chart"))}
            accessibilityValue={{
              min: 1,
              max: count,
              now: index + 1,
              text: spokenText([date(selected), result(selected)].join(" · ")),
            }}
            accessibilityActions={[
              { name: "increment" },
              { name: "decrement" },
            ]}
            onAccessibilityAction={(e) => {
              const action = e.nativeEvent.actionName;
              if (action === "increment" || action === "decrement")
                setAt(index + (action === "increment" ? 1 : -1));
            }}
            onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
            style={[styles.plot, { borderColor: colors.hairlineStrong }]}
          >
            {width > 0 && (
              <>
                <View
                  pointerEvents="none"
                  style={[
                    styles.cursor,
                    {
                      left: (index * width) / count,
                      width: width / count,
                      backgroundColor: colors.surfaceSubtle,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.tick,
                      { backgroundColor: colors.textPrimary },
                    ]}
                  />
                </View>
                <Columns periods={periods} width={width} max={max} />
              </>
            )}
          </View>
        </GestureDetector>
      </View>
      <View
        style={styles.dates}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <HumText type="meta" color={colors.textSecondary}>
          {dayText(first.from, false)}
        </HumText>
        <HumText type="meta" color={colors.textSecondary}>
          {dayText(end.to, false)}
        </HumText>
      </View>
      <View style={styles.controls}>
        <View style={styles.fill}>
          <Result row={selected} open={open} />
        </View>
        {step(-1)}
        {step(1)}
      </View>
    </View>
  );
}
const plotHeight = 88;
const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  history: { gap: spacing.sm },
  graph: { flexDirection: "row", gap: spacing.sm },
  axis: { justifyContent: "space-between" },
  plot: {
    flex: 1,
    justifyContent: "flex-end",
    height: plotHeight + 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  cursor: { position: "absolute", bottom: 0, top: 0 },
  tick: { position: "absolute", bottom: -3, left: 0, right: 0, height: 3 },
  dates: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
  },
  controls: { flexDirection: "row", alignItems: "center", gap: spacing.sm },

  legend: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    alignItems: "center",
  },
  key: { flexDirection: "row", gap: spacing.unit, alignItems: "center" },
  swatch: { width: 10, height: 10, borderRadius: 2, overflow: "hidden" },
  result: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "center",
    paddingVertical: spacing.sm,
  },
  date: { fontWeight: "600" },
  values: { fontVariant: ["tabular-nums"] },
});
