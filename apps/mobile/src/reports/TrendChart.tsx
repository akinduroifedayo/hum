import type { BacklogMeasure } from "@hum/session";
import { spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { type FigureRow, FigureRows } from "../charts/FigureRows";
import { LineChart } from "../charts/LineChart";
import { chartTicks } from "../charts/plot.ts";
import {
  limitText,
  measureText,
  overviewCopy,
  pointDate,
  pointText,
  pointValue,
  sectionNames,
  showAllText,
} from "./overview-copy.ts";
import type { TrendPoint } from "./overview-model.ts";

interface TrendChartProps {
  current: readonly TrendPoint[];
  previous: readonly (TrendPoint | null)[] | null;
  limit: number | null;
  measure: BacklogMeasure;
  picked: number;
  onPick: (index: number) => void;
}

/** Backlog over the period. A drag, a tap, the arrows or a screen reader picks a date. */
export function TrendChart({
  current,
  previous,
  limit,
  measure,
  picked,
  onPick,
}: TrendChartProps) {
  const now = current.map(({ value }) => value);
  const then = previous?.map((point) => point?.value ?? null) ?? null;
  const last = now.findLast((value) => value !== null) ?? null;
  return (
    <View style={styles.part}>
      <LineChart
        label={sectionNames.trend}
        names={{
          current: overviewCopy.current,
          previous: overviewCopy.previous,
        }}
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

/** The exact figures under the trend. A row opens that day's work. */
export function TrendFigures({
  current,
  previous,
  measure,
  picked,
  onOpen,
}: Pick<TrendChartProps, "current" | "previous" | "measure" | "picked"> & {
  onOpen: (point: TrendPoint) => void;
}) {
  return (
    <View style={styles.part}>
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
              chosen: at === picked,
              figures: [
                pointValue(point, measure),
                ...(previous
                  ? [before ? pointValue(before, measure) : overviewCopy.noDay]
                  : []),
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

const styles = StyleSheet.create({
  part: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
});
