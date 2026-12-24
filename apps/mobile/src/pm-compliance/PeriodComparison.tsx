import { t } from "@hum/i18n/mobile";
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
import { InfoRow, Section } from "../asset-types/ui";
import { LineChart } from "../charts/LineChart";
import { NothingRow } from "../reports/ReportParts";
import {
  comparisonChangeText,
  comparisonCopy,
  comparisonCountsText,
} from "./comparison-copy.ts";
import { complianceCopy, datesText, dayText, rateText } from "./copy.ts";
import { periodDates, soFar } from "./history-copy.ts";
import { PeriodFigures } from "./PeriodFigures";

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
  const rows = pmComplianceTrend(comparison);
  const pair = pmCompliancePeriodPair(value, comparison);
  const both = ["current", "previous"] as const;
  const [picked, pick] = useState(rows.length - 1);
  return (
    <>
      <Section title={comparisonCopy.title} foot={comparisonCopy.basis}>
        {pmComplianceTrendDraws(rows) ? (
          <TrendLines
            rows={rows}
            today={value.range.today}
            target={target}
            picked={picked}
            onPick={pick}
          />
        ) : null}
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
      </Section>
      {rows.length > 1
        ? both.map((series) => (
            <Section key={series} title={comparisonCopy.byDate[series]}>
              {rows.some((row) => row[series].rate !== null) ? (
                <TrendFigures
                  points={rows.map((row) => row[series])}
                  today={value.range.today}
                  picked={picked}
                  onOpen={onOpen}
                />
              ) : (
                <NothingRow text={complianceCopy.nothingDue} />
              )}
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

/** Both periods' rates as two lines, with the whole site's target over them. */
function TrendLines({
  rows,
  today,
  target,
  picked,
  onPick,
}: {
  rows: PmComplianceTrendRow[];
  /** The site's day. A period that ends on it isn't finished. */
  today: string;
  target: number | null;
  picked: number;
  onPick: (at: number) => void;
}) {
  const end = rows.length - 1;
  const unfinished = rows[end]?.current.period.to === today;
  const when = (text: string, at: number) =>
    unfinished && at === end ? soFar(text) : text;
  const say = (point: PmComplianceTrendPoint, dates: string) =>
    [
      dates,
      comparisonCountsText(point),
      ...(point.rate === null ? [] : [rateText(point.rate)]),
    ].join(" · ");
  const lastAt = rows.findLastIndex(({ current }) => current.rate !== null);
  const last = rows[lastAt]?.current.rate ?? null;
  return (
    <View style={styles.chart}>
      <LineChart
        label={comparisonCopy.title}
        names={comparisonCopy}
        days={rows.map(({ current: { period } }, at) =>
          when(dayText(at === end ? period.to : period.from, false), at),
        )}
        current={rows.map(({ current }) => current.rate)}
        previous={rows.map(({ previous }) => previous.rate)}
        ticks={[100, 50, 0]}
        tickText={rateText}
        level={
          target === null
            ? null
            : {
                kind: "target",
                at: target,
                name: t("mobile.charts.target", { value: rateText(target) }),
              }
        }
        last={last === null ? null : when(rateText(last), lastAt)}
        unfinished={unfinished}
        picked={picked}
        onPick={onPick}
        sayAt={(at) => {
          const row = rows[at];
          if (!row) return [];
          return [
            say(row.current, when(periodDates(row.current.period), at)),
            `${comparisonCopy.previous} · ${say(row.previous, periodDates(row.previous.period))}`,
          ];
        }}
        steps={{
          earlier: t("mobile.reportsOverview.earlier"),
          later: t("mobile.reportsOverview.later"),
        }}
      />
    </View>
  );
}

/** One period's exact figures by date. */
function TrendFigures({
  points,
  today,
  picked,
  onOpen,
}: {
  points: readonly PmComplianceTrendPoint[];
  today: string;
  picked: number;
  onOpen: (period: PmCompliancePeriod) => void;
}) {
  return (
    <View style={styles.figures}>
      <PeriodFigures
        rows={points.map((point) => {
          const dates = periodDates(point.period);
          return {
            period: point.period,
            date: point.period.to === today ? soFar(dates) : dates,
            rate: point.rate,
            none: comparisonCountsText(point),
          };
        })}
        chosen={points[picked]?.period.from}
        open={onOpen}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  figures: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
});
