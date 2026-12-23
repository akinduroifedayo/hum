import { t } from "@hum/i18n/mobile";
import {
  type ConnectedReportChart,
  type ExplainedChoice,
  pivotPathId,
  type ReportResult,
  spokenText,
  visiblePivotHeaders,
} from "@hum/session";
import { currentDots, previousDots, splitLine } from "@hum/session/chart-marks";
import { nextResolvedColors, radius, spacing } from "@hum/tokens";
import { type ReactNode, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { InfoRow, TextAction } from "../asset-types/ui";
import { chartCard } from "../charts/plot.ts";
import { soFar } from "../pm-compliance/history-copy.ts";
import { trendMarks } from "../pm-compliance/trend-marks.ts";
import { usePad } from "../pms/PmPages";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import {
  chartName,
  effectText,
  explanationOf,
  type FactRow,
  headlineOf,
  lineRates,
  type Picture,
  type PlotPicture,
  type PlotSeries,
  pictureOf,
  pivotFacts,
  plotRows,
} from "./custom-report-model.ts";

const plotHeight = 160;
const inset = 8;
const FIRST_ROWS = 10;

/** One chart of a report: its figure, its marks and the same in words. */
export function CustomReportChart({
  chart,
  timeZone,
  choice = null,
  insight = null,
  children,
}: {
  chart: ConnectedReportChart;
  timeZone: string;
  /** The reader's choice elsewhere, when it narrows this chart. */
  choice?: ExplainedChoice | null;
  /** An optional observation, after the chart and its actions. */
  insight?: ReactNode;
  /** What the reader can do with it. */
  children?: ReactNode;
}) {
  const { colors } = useShell();
  const { result } = chart;
  const picture = useMemo(
    () => pictureOf(result, timeZone),
    [result, timeZone],
  );
  const [how, setHow] = useState(false);
  const effect = effectText(chart);
  const { now, note, tone } = headlineOf(result);
  const unavailable = result.source === "unavailable";
  const facts =
    unavailable || how ? explanationOf(result, timeZone, choice) : [];
  return (
    <ReportCard title={chartName(result.chart)}>
      <View style={styles.body}>
        {effect ? (
          <HumText type="meta" color={colors.focus}>
            {effect}
          </HumText>
        ) : null}
        {unavailable ? null : (
          <View
            accessible
            accessibilityRole="text"
            accessibilityLabel={spokenText(
              [now, note, tone?.label].filter(Boolean).join(", "),
            )}
          >
            <HumText
              type="title-page"
              color={colors.textPrimary}
              style={styles.figures}
            >
              {now}
            </HumText>
            {note ? (
              <HumText type="body" color={colors.textSecondary}>
                {note}
              </HumText>
            ) : null}
            {tone ? (
              <View style={styles.tone}>
                {tone.tone === "good" ? (
                  <Icon name="check" size={14} color={colors.clearText} />
                ) : tone.tone === "attention" ? (
                  <Icon name="warning" size={14} color={colors.amberText} />
                ) : (
                  <Icon name="alert" size={14} color={colors.redlineText} />
                )}
                <HumText type="body" color={colors.textPrimary}>
                  {tone.label}
                </HumText>
              </View>
            ) : null}
          </View>
        )}
      </View>
      <PictureView picture={picture} result={result} />
      <View style={styles.actions}>
        {children}
        {unavailable ? null : (
          <TextAction
            label={t("mobile.customReport.how")}
            icon={how ? "chevron-down" : "chevron-right"}
            onPress={() => setHow((was) => !was)}
          />
        )}
      </View>
      {facts.length > 0 ? (
        <View style={styles.body}>
          {facts.map((fact) => (
            <HumText key={fact} type="body" color={colors.textSecondary}>
              {fact}
            </HumText>
          ))}
        </View>
      ) : null}
      {insight}
    </ReportCard>
  );
}

/** A titled card on both platforms, as the Reports overview draws its charts. */
export function ReportCard({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  const { colors, look } = useShell();
  const pad = usePad();
  return (
    <View style={pad}>
      <View
        style={[
          styles.card,
          look === "next" && chartCard,
          { backgroundColor: colors.surface, borderColor: colors.hairline },
        ]}
      >
        <HumText
          type="title-section"
          color={colors.textPrimary}
          accessibilityRole="header"
          style={styles.title}
        >
          {title}
        </HumText>
        {children}
      </View>
    </View>
  );
}

function PictureView({
  picture,
  result,
}: {
  picture: Picture;
  result: ReportResult;
}) {
  const { colors } = useShell();
  const line = (text: string) => (
    <View key={text} style={styles.note}>
      <HumText type="body" color={colors.textSecondary}>
        {text}
      </HumText>
    </View>
  );
  switch (picture.kind) {
    case "number":
      return null;
    case "none":
      return picture.why ? line(picture.why) : null;
    case "plot":
      return picture.places.length === 0 ? (
        line(t("mobile.customReport.empty"))
      ) : (
        <>
          {picture.line ? <Lines plot={picture} /> : null}
          <Bars plot={picture} />
          {picture.notes.map(line)}
        </>
      );
    case "rows":
      return picture.rows.length === 0 ? (
        line(t("mobile.customReport.empty"))
      ) : (
        <>
          <Facts rows={picture.rows} />
          {picture.notes.map(line)}
        </>
      );
    case "pivot":
      return (
        <>
          <Pivot pivot={picture.pivot} result={result} />
          {picture.pivot.omitted
            ? line(
                t("mobile.customReport.pivot.omitted", {
                  count: picture.pivot.omitted.groups,
                }),
              )
            : null}
        </>
      );
  }
}

/** What an author's colour is on this phone. The period before is quiet. */
function useMarkColor() {
  const { colors, look, scheme } = useShell();
  return ({ before, color }: Pick<PlotSeries, "before" | "color">): string => {
    if (before) return colors.dataLastPeriod;
    if (look !== "next") return colors.focus;
    if (color === "iris") return colors.dataSeries1;
    const named = nextResolvedColors(scheme);
    return named[color === "teal" ? "data-series-2" : "data-series-3"];
  };
}

/** Lines over the report's dates. The rows under it say every figure. */
function Lines({ plot }: { plot: PlotPicture }) {
  const { colors, look } = useShell();
  const next = look === "next";
  const colorOf = useMarkColor();
  const [width, setWidth] = useState(0);
  const stroke = next ? 1.75 : 2;
  const marksOf = (rates: readonly (number | null)[]) =>
    trendMarks(rates, width, plotHeight, inset);
  const lines = lineRates(plot).map((each, at) => {
    const { dots, path } = marksOf(each.rates);
    const { firm, tail } = splitLine(
      each.rates,
      next && plot.unfinished && !each.before,
    );
    const shown = (each.before ? previousDots : currentDots)(each.rates);
    const alone = (place: number) =>
      !dots.some((other) => Math.abs(other.at - place) === 1);
    return {
      ...each,
      dots: dots.filter((dot) => (next ? shown[dot.at] : alone(dot.at))),
      path: next ? marksOf(firm).path : path,
      tail: tail && marksOf(tail).path,
      color: colorOf(each),
      dash: each.before ? "5 4" : at > 0 && !next ? "2 3" : undefined,
    };
  });
  return (
    <View
      style={styles.plot}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {lines.length > 1 ? (
        <View style={styles.legend}>
          {lines.map(({ key, label, color, dash }) => (
            <View key={key} style={styles.key}>
              <Svg width={20} height={4}>
                <Path
                  d="M0 2L20 2"
                  stroke={color}
                  strokeWidth={stroke}
                  strokeDasharray={dash}
                />
              </Svg>
              <HumText
                type="meta"
                color={colors.textSecondary}
                style={styles.shrink}
              >
                {label}
              </HumText>
            </View>
          ))}
        </View>
      ) : null}
      <View
        style={{ height: plotHeight }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      >
        {width > 0 ? (
          <Svg width={width} height={plotHeight} pointerEvents="none">
            <Path
              d={`M0 ${plotHeight - inset}L${width} ${plotHeight - inset}`}
              stroke={colors.hairlineStrong}
              strokeWidth={1}
            />
            {lines.map(({ key, path, color, dash }) => (
              <Path
                key={key}
                d={path}
                fill="none"
                stroke={color}
                strokeWidth={stroke}
                strokeDasharray={dash}
                strokeLinejoin="round"
              />
            ))}
            {lines.map(({ key, tail, color }) =>
              tail ? (
                <Path
                  key={`${key}/tail`}
                  d={tail}
                  fill="none"
                  stroke={color}
                  strokeWidth={stroke}
                  strokeDasharray="2 3"
                />
              ) : null,
            )}
            {lines.flatMap(({ key, dots, color }) =>
              dots.map(({ at, x, y }) => (
                <Circle key={`${key}/${at}`} cx={x} cy={y} r={3} fill={color} />
              )),
            )}
          </Svg>
        ) : null}
      </View>
    </View>
  );
}

function Bars({ plot }: { plot: PlotPicture }) {
  const { colors, look } = useShell();
  const colorOf = useMarkColor();
  const [all, setAll] = useState(false);
  const rows = plotRows(plot).map(({ unfinished, ...row }) => ({
    ...row,
    label: look === "next" && unfinished ? soFar(row.label) : row.label,
  }));
  const shown = all ? rows : rows.slice(0, FIRST_ROWS);
  return (
    <>
      {shown.map(({ key, label, marks }) => (
        <View
          key={key}
          accessible
          accessibilityRole="text"
          accessibilityLabel={spokenText(
            [label, ...marks.map(({ text }) => text)].join(", "),
          )}
          style={styles.bar}
        >
          <HumText type="body-large" color={colors.textPrimary}>
            {label}
          </HumText>
          {marks.map(({ key: mark, text, before, color, width }) => (
            <View key={mark} style={styles.mark}>
              <HumText
                type="body"
                color={before ? colors.textSecondary : colors.textPrimary}
                style={styles.figures}
              >
                {text}
              </HumText>
              {width === null ? null : (
                <View
                  style={[
                    look === "next" ? styles.square : styles.fill,
                    {
                      width: `${Math.max(1, Math.round(100 * width))}%`,
                      backgroundColor: colorOf({ before, color }),
                    },
                  ]}
                />
              )}
            </View>
          ))}
        </View>
      ))}
      <ShowAll all={all} count={rows.length} onChange={setAll} />
    </>
  );
}

function Facts({ rows }: { rows: readonly FactRow[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, FIRST_ROWS);
  return (
    <>
      {shown.map(({ key, title, facts }) => (
        <InfoRow key={key} plain label={title} detail={facts.join(" · ")} />
      ))}
      <ShowAll all={all} count={rows.length} onChange={setAll} />
    </>
  );
}

function ShowAll({
  all,
  count,
  onChange,
}: {
  all: boolean;
  count: number;
  onChange: (all: boolean) => void;
}) {
  return (
    <View style={styles.actions}>
      {count > FIRST_ROWS ? (
        <TextAction
          label={
            all
              ? t("mobile.customReport.showFewer")
              : t("mobile.customReport.showAll", { count })
          }
          onPress={() => onChange(!all)}
        />
      ) : null}
    </View>
  );
}

function Pivot({
  pivot,
  result,
}: {
  pivot: Extract<Picture, { kind: "pivot" }>["pivot"];
  result: ReportResult;
}) {
  const { colors } = useShell();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const measures = result.chart.pivot?.measures ?? [];
  const toggle = (id: string) => {
    const next = new Set(open);
    if (!next.delete(id)) next.add(id);
    setOpen(next);
  };
  return (
    <>
      {visiblePivotHeaders(pivot.rows, open).map((row) => {
        const { key, title, facts } = pivotFacts(pivot, row, measures);
        const opens = row.expandable && row.path.length > 0;
        const id = pivotPathId(row.path);
        const detail = facts.join(" · ");
        return (
          <View
            key={key}
            style={{
              paddingLeft: Math.max(0, row.path.length - 1) * spacing.lg,
            }}
          >
            {opens ? (
              <InfoRow
                label={title}
                detail={detail}
                trailing={
                  <Icon
                    name={open.has(id) ? "chevron-down" : "plus"}
                    size={16}
                    color={colors.textSecondary}
                  />
                }
                onPress={() => toggle(id)}
              />
            ) : (
              <InfoRow plain label={title} detail={detail} />
            )}
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: "hidden",
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    paddingBottom: spacing.sm,
  },
  title: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
  body: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  figures: { fontVariant: ["tabular-nums"] },
  tone: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
  note: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: spacing.sm,
  },
  plot: { gap: spacing.sm, paddingHorizontal: spacing.lg },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  key: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  shrink: { flexShrink: 1 },
  bar: {
    gap: spacing.unit,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  mark: { gap: spacing.unit },
  fill: { height: 8, borderRadius: radius.xs },
  square: { height: 8 },
});
