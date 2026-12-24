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
import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import { type ReactNode, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { InfoRow, Section, TextAction } from "../asset-types/ui";
import { authorColor } from "../charts/author-color.ts";
import { soFar } from "../pm-compliance/history-copy.ts";
import { trendMarks } from "../pm-compliance/trend-marks.ts";
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";
import {
  chartName,
  effectText,
  explanationOf,
  type FactRow,
  headlineOf,
  type Picture,
  type PlotPicture,
  type PlotSeries,
  pictureOf,
  pivotFacts,
  plotRates,
  plotRows,
} from "./custom-report-model.ts";
import { ReportFigure } from "./ReportParts";

const plotHeight = 160;
const inset = 8;
/** What a chart lists before `Show all`. */
export const FIRST_ROWS = 12;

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
  const { now, note, tone } = useMemo(() => headlineOf(result), [result]);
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
            <ReportFigure value={now} />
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

/** A chart's grouped card under its name, as the Reports overview draws its own. */
export function ReportCard({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <Section title={title}>
      <View style={styles.card}>{children}</View>
    </Section>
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
  const { colors, scheme } = useShell();
  return ({ before, color }: Pick<PlotSeries, "before" | "color">): string => {
    return before ? colors.dataLastPeriod : authorColor(color, scheme);
  };
}

/** Lines over the report's dates. The rows under it say every figure. */
function Lines({ plot }: { plot: PlotPicture }) {
  const { colors, type } = useShell();
  const colorOf = useMarkColor();
  const [width, setWidth] = useState(0);
  const stroke = 1.75;
  const marksOf = (rates: readonly (number | null)[]) =>
    trendMarks(rates, width, plotHeight, inset);
  const { zero, rates } = plotRates(plot);
  const base = inset + (plotHeight - 2 * inset) * (1 - zero / 100);
  const middle = plot.places.length === 1 ? width / 2 - inset : 0;
  const lines = plot.series.map(({ key, label, before, color, texts }, of) => {
    const line = rates[of] ?? [];
    const { firm, tail } = splitLine(line, plot.unfinished && !before);
    const shown = (before ? previousDots : currentDots)(line);
    return {
      key,
      label,
      dots: marksOf(line)
        .dots.filter(({ at }) => shown[at])
        .map(({ at, x, y }) => ({ at, x: x + middle, y, text: texts[at] })),
      path: marksOf(firm).path,
      tail: tail && marksOf(tail).path,
      color: colorOf({ before, color }),
      dash: before ? "5 4" : undefined,
    };
  });
  const readings = plot.series.flatMap(({ values }) =>
    values.filter((value) => value !== null),
  );
  // One reading alone has no line to read it by, so its figure is beside it.
  const [lone] = readings.length === 1 ? lines.flatMap(({ dots }) => dots) : [];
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
              d={`M0 ${base}L${width} ${base}`}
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
        {lone ? (
          <HumText
            type="meta"
            text={type.rowMeta}
            tabular
            color={colors.textPrimary}
            style={[
              styles.lone,
              { top: Math.max(0, lone.y - type.rowMeta.lineHeight / 2) },
              lone.x > width / 2
                ? { right: width - lone.x + inset }
                : { left: lone.x + inset },
            ]}
          >
            {lone.text}
          </HumText>
        ) : null}
      </View>
    </View>
  );
}

function Bars({ plot }: { plot: PlotPicture }) {
  const { colors, type } = useShell();
  const colorOf = useMarkColor();
  const [all, setAll] = useState(false);
  const rows = plotRows(plot);
  const shown = all ? rows : rows.slice(0, FIRST_ROWS);
  return (
    <>
      {shown.map(({ key, label, unfinished, marks }) => {
        const name = unfinished ? soFar(label) : label;
        return (
          <View
            key={key}
            accessible
            accessibilityRole="text"
            accessibilityLabel={spokenText(
              [name, ...marks.map(({ text }) => text)].join(", "),
            )}
            style={[styles.bar, { borderColor: colors.hairline }]}
          >
            <HumText
              type="body-large"
              text={type.fact}
              color={colors.textPrimary}
            >
              {name}
            </HumText>
            {marks.map(({ key: mark, text, before, color, from, width }) => (
              <View key={mark} style={styles.mark}>
                <HumText
                  type="body"
                  text={type.rowMeta}
                  tabular
                  color={before ? colors.textSecondary : colors.textPrimary}
                >
                  {text}
                </HumText>
                {width === null ? null : (
                  <View
                    style={[
                      styles.fill,
                      {
                        marginLeft: `${Math.round(100 * from)}%`,
                        width: `${Math.max(1, Math.round(100 * width))}%`,
                      },
                      // Its days aren't over, so it is only outlined.
                      unfinished && !before
                        ? [
                            styles.open,
                            { borderColor: colorOf({ before, color }) },
                          ]
                        : { backgroundColor: colorOf({ before, color }) },
                    ]}
                  />
                )}
              </View>
            ))}
          </View>
        );
      })}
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
  if (count <= FIRST_ROWS) return null;
  return (
    <View style={styles.actions}>
      <TextAction
        label={
          all
            ? t("mobile.customReport.showFewer")
            : t("mobile.customReport.showAll", { count })
        }
        onPress={() => onChange(!all)}
      />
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
              <OpeningRow
                title={title}
                detail={detail}
                open={open.has(id)}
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

/** A row that opens the rows under it here: its mark turns, no page comes. */
function OpeningRow({
  title,
  detail,
  open,
  onPress,
}: {
  title: string;
  detail: string;
  open: boolean;
  onPress: () => void;
}) {
  const { colors, platform, type } = useShell();
  return (
    <Press
      label={[title, detail].join(", ")}
      state={{ expanded: open }}
      onPress={onPress}
      style={[
        styles.opening,
        { minHeight: phoneSizes.fact.tappable[platform] },
      ]}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      <View style={styles.words}>
        <HumText type="body-large" text={type.fact} color={colors.textPrimary}>
          {title}
        </HumText>
        <HumText type="body" color={colors.textSecondary}>
          {detail}
        </HumText>
      </View>
      <Icon
        name={open ? "chevron-down" : "chevron-right"}
        size={iconSize.small}
        color={colors.textSecondary}
      />
    </Press>
  );
}

const styles = StyleSheet.create({
  card: { paddingBottom: spacing.sm },
  body: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  tone: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
  note: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: spacing.sm,
  },
  plot: { gap: spacing.sm, paddingHorizontal: spacing.lg },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  key: {
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  shrink: { flexShrink: 1 },
  opening: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  words: { flex: 1 },
  lone: { position: "absolute" },
  bar: {
    gap: spacing.unit,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
  },
  mark: { gap: spacing.unit },
  fill: { height: 8 },
  open: { borderWidth: 1.5, borderStyle: "dashed" },
});
