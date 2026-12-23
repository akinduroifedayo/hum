import {
  type PmComplianceAnswer,
  type PmComplianceComparison,
  type PmCompliancePeriod,
  type PmComplianceTrendPoint,
  type PmComplianceTrendRow,
  pmComplianceChange,
  pmCompliancePeriodPair,
  pmComplianceTrend,
  pmComplianceTrendDraws,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { InfoRow, Section } from "../asset-types/ui";
import { HumText, useShell } from "../shell/ui";
import {
  comparisonChangeText,
  comparisonCopy,
  comparisonCountsText,
} from "./comparison-copy.ts";
import { datesText, rateText } from "./copy.ts";
import { NextTrend, TrendFigures } from "./NextTrend";
import { trendMarks } from "./trend-marks.ts";

type Open = (period: PmCompliancePeriod) => void;

export function PeriodComparison({
  value,
  comparison,
  target,
  onOpen,
}: {
  value: Pick<PmComplianceAnswer, "range" | "site">;
  comparison: PmComplianceComparison;
  /** The whole site's, or null when it has none or this is part of it. */
  target: number | null;
  onOpen: Open;
}) {
  const { look } = useShell();
  const rows = pmComplianceTrend(comparison);
  const pair = pmCompliancePeriodPair(value, comparison);
  const both = ["current", "previous"] as const;
  const next = look === "next";
  const lines = pmComplianceTrendDraws(rows) ? (
    next ? (
      <NextTrend rows={rows} today={value.range.today} target={target} />
    ) : (
      <TrendLines rows={rows} />
    )
  ) : null;
  return (
    <>
      <Section title={comparisonCopy.title} foot={comparisonCopy.basis}>
        {next ? lines : null}
        {both.map((series) => {
          const { left_out, ...point } = pair[series];
          const { from, to } = point.period;
          return (
            <PointRow
              key={series}
              label={comparisonCopy[series]}
              detail={`${datesText(from, to)} · ${comparisonCountsText(point, left_out)}`}
              point={point}
              onOpen={onOpen}
            />
          );
        })}
        <InfoRow
          plain
          label={comparisonChangeText(
            pmComplianceChange(value.site, comparison),
          )}
        />
        {next ? null : lines}
      </Section>
      {next && rows.length > 1
        ? both.map((series) => (
            <Section key={series} title={comparisonCopy.byDate[series]}>
              <TrendFigures
                points={rows.map((row) => row[series])}
                today={value.range.today}
                onOpen={onOpen}
              />
            </Section>
          ))
        : null}
      {!next && rows.length > 1
        ? both.map((series) => (
            <Section
              key={series}
              foldable
              title={comparisonCopy.byDate[series]}
            >
              {rows
                .map((row) => row[series])
                .map((point) => (
                  <PointRow
                    key={point.period.from}
                    label={datesText(point.period.from, point.period.to)}
                    detail={comparisonCountsText(point)}
                    point={point}
                    onOpen={onOpen}
                  />
                ))}
            </Section>
          ))
        : null}
    </>
  );
}

function PointRow({
  label,
  detail,
  point,
  onOpen,
}: {
  label: string;
  detail: string;
  point: PmComplianceTrendPoint;
  onOpen: Open;
}) {
  const none = point.rate === null;
  return (
    <InfoRow
      plain={none}
      label={label}
      detail={detail}
      value={point.rate === null ? undefined : rateText(point.rate)}
      onPress={none ? undefined : () => onOpen(point.period)}
    />
  );
}

function TrendLines({ rows }: { rows: PmComplianceTrendRow[] }) {
  const { colors } = useShell();
  const [width, setWidth] = useState(0);
  const height = 112;
  const series = [
    {
      name: "previous",
      color: colors.dataLastPeriod,
      dash: "5 4",
    },
    {
      name: "current",
      color: colors.dataSeries1,
      dash: undefined,
    },
  ] as const;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.trend}
    >
      <View style={styles.legend}>
        {[...series].reverse().map(({ name, color, dash }) => (
          <View key={name} style={styles.key}>
            <Svg width={20} height={4}>
              <Path
                d="M0 2L20 2"
                stroke={color}
                strokeWidth={2}
                strokeDasharray={dash}
              />
            </Svg>
            <HumText type="meta" color={colors.textSecondary}>
              {comparisonCopy[name]}
            </HumText>
          </View>
        ))}
      </View>
      <View style={styles.graph}>
        <View style={styles.axis}>
          {[100, 0].map((rate) => (
            <HumText key={rate} type="meta" color={colors.textSecondary}>
              {rateText(rate)}
            </HumText>
          ))}
        </View>
        <View
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={[styles.plot, { height, borderColor: colors.hairlineStrong }]}
        >
          {width > 0 ? (
            <Svg width={width} height={height} pointerEvents="none">
              {series.map(({ name, color, dash }) => {
                const { dots, path } = trendMarks(
                  rows.map((row) => row[name].rate),
                  width,
                  height,
                  5,
                );
                return [
                  <Path
                    key={name}
                    d={path}
                    fill="none"
                    stroke={color}
                    strokeWidth={2}
                    strokeDasharray={dash}
                  />,
                  ...dots.map(({ at, x, y }) => (
                    <Circle
                      key={`${name}:${at}`}
                      cx={x}
                      cy={y}
                      r={3}
                      fill={color}
                    />
                  )),
                ];
              })}
            </Svg>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  trend: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  key: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  graph: { flexDirection: "row", gap: spacing.sm },
  axis: { justifyContent: "space-between" },
  plot: {
    flex: 1,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
