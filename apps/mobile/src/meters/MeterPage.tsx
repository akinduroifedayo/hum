import { t } from "@hum/i18n/mobile";
import {
  type ReadingFilter,
  readingCounts,
  spokenText,
  usageBarHeight,
  usageChart,
  usageColumns,
  usageScale,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useState } from "react";
import { Modal, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Defs, G, Line, Path, Pattern, Rect } from "react-native-svg";
import {
  OptionSheet,
  SecondaryAction,
  Section,
  Segments,
} from "../asset-types/ui";
import { Note } from "../auth/ui";
import { RowPill } from "../locations/LocationRow";
import { stateTag } from "../locations/view.ts";
import { buttonLook } from "../primitives.ts";
import { ChartStep } from "../shell/ChartStep";
import { Icon, type IconName } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { Banner, PageTitle, ScreenBar } from "../sites/ui";
import { recoverDecision } from "./api.ts";
import type { MeterAsset, MetersContext } from "./context.ts";
import {
  forecastText,
  kindText,
  meterDate,
  meterIcon,
  needsCheckText,
  noForecastHelp,
  planForecasts,
  rateText,
  readingText,
} from "./copy.ts";
import {
  type MeterView,
  type PhoneMeterActions,
  type PhoneReading,
  readingRowActions,
  toCheck,
} from "./data.ts";
import {
  CheckSheet,
  MeterForm,
  ResetSheet,
  useMeterWrite,
  VoidSheet,
} from "./MeterSheets";
import {
  chartDates,
  checkNoteText,
  filterEmpty,
  type HistoryEntry,
  historyEntries,
  noneConfirmed,
  readingRow,
} from "./view.ts";

type PageSheet =
  | { kind: "check"; reading: PhoneReading }
  | { kind: "reset"; reading: PhoneReading | undefined }
  | { kind: "void"; reading: PhoneReading }
  | { kind: "menu"; reading: PhoneReading }
  | { kind: "edit" };

export function MeterPage({
  context,
  asset,
  view,
  actions,
  onBack,
  openActivity,
}: {
  context: MetersContext;
  asset: MeterAsset;
  view: MeterView;
  actions: PhoneMeterActions;
  onBack: () => void;
  openActivity: () => void;
}) {
  const { colors, platform, reduceMotion } = useShell();
  const [sheet, setSheet] = useState<PageSheet | null>(null);
  const [filter, setFilter] = useState<ReadingFilter>("all");
  const { meter, history } = view;
  const tz = context.timeZone;
  const close = () => setSheet(null);
  const counts = readingCounts(history.readings);
  const entries = historyEntries(history, filter, tz);
  const empty = filterEmpty(filter);
  const last = history.last_confirmed;
  const noReadings = history.readings.length === 0;
  const forecastNotes = [
    {
      id: "forecast",
      text:
        view.average === null
          ? noForecastHelp(view.noForecast)
          : t("mobile.meters.averageLabel"),
    },
    ...(history.pm_plans.length
      ? planForecasts(view, tz)
      : [{ id: "unused", text: t("mobile.meters.noPM") }]),
  ];

  const menuOptions = (reading: PhoneReading) => {
    const may = readingRowActions(actions, reading);
    return [
      ...(may.showActivity
        ? [{ id: "activity", label: t("mobile.meters.showActivity") }]
        : []),
      ...(may.void
        ? [{ id: "void", label: t("mobile.meters.voidReading") }]
        : []),
    ];
  };

  return (
    <Modal
      visible
      animationType={reduceMotion ? "none" : "slide"}
      onRequestClose={onBack}
      presentationStyle="fullScreen"
    >
      <SafeAreaView
        edges={["bottom", "left", "right"]}
        style={[styles.screen, { backgroundColor: colors.canvas }]}
      >
        <ScreenBar
          kind="screen"
          title={null}
          back={{ label: asset.name, onPress: onBack }}
          action={
            actions.edit
              ? {
                  label: t("mobile.meters.edit"),
                  onPress: () => setSheet({ kind: "edit" }),
                }
              : undefined
          }
        />
        <ScrollView
          contentContainerStyle={[
            styles.content,
            platform === "android" && styles.androidContent,
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[styles.title, platform === "android" && styles.edge]}>
            <PageTitle maxScale={2}>{meter.name}</PageTitle>
            <HumText type="body" color={colors.textSecondary}>
              {t("mobile.meters.kindUnit", {
                kind: kindText(meter.kind),
                unit: meter.unit,
              })}
            </HumText>
          </View>
          {context.load === "refresh_failed" ? (
            <Banner
              icon="alert"
              lead={t("mobile.meters.refreshFailed")}
              body=""
              inset={platform === "ios"}
              action={{
                label: t("mobile.meters.tryAgain"),
                onPress: context.retry,
              }}
            />
          ) : null}
          <Pairs
            pairs={[
              {
                icon: meterIcon(meter.kind),
                label: t("mobile.meters.lastConfirmed"),
                value: last
                  ? readingText(last.value, meter.unit)
                  : noneConfirmed(history.readings),
                mono: last !== null,
                when: last ? meterDate(last.at, tz) : null,
                notes: [],
              },
              {
                // i18n-ignore: a Hum icon ID
                icon: "reports",
                label: t("mobile.meters.forecast"),
                value: forecastText(view.average, meter.unit),
                mono: view.average !== null,
                when: null,
                notes: forecastNotes,
              },
            ]}
          />
          <CheckNote
            context={context}
            view={view}
            actions={actions}
            onCheck={(reading) => setSheet({ kind: "check", reading })}
            onReset={(reading) => setSheet({ kind: "reset", reading })}
          />
          {platform === "android" ? (
            <UseChart view={view} timeZone={tz} />
          ) : null}
          <View style={styles.stack}>
            <Section
              foldable
              title={t("mobile.meters.readings")}
              count={counts.all}
            />
            {noReadings ? null : (
              <View style={platform === "android" && styles.edge}>
                <Segments
                  label={t("mobile.meters.filters")}
                  choices={[
                    { value: "all", label: t("mobile.meters.all") },
                    {
                      value: "flagged",
                      label: t("mobile.meters.toCheck", {
                        count: counts.flagged,
                      }),
                    },
                    {
                      value: "void",
                      label: t("mobile.meters.voidCount", {
                        count: counts.void,
                      }),
                    },
                  ]}
                  value={filter}
                  onChange={setFilter}
                />
              </View>
            )}
            {entries.length === 0 ? (
              <View
                style={[styles.empty, platform === "android" && styles.edge]}
              >
                <HumText type="body" color={colors.textSecondary}>
                  {empty.text}
                </HumText>
                {empty.showAll ? (
                  <SecondaryAction
                    label={t("mobile.meters.showAll")}
                    onPress={() => setFilter("all")}
                  />
                ) : null}
              </View>
            ) : (
              <Section>
                {entries.map((entry) => (
                  <HistoryRow
                    key={
                      entry.kind === "reading"
                        ? entry.reading.id
                        : entry.decision.id
                    }
                    entry={entry}
                    view={view}
                    timeZone={tz}
                    menu={
                      entry.kind === "reading" &&
                      menuOptions(entry.reading).length > 0
                        ? () =>
                            setSheet({ kind: "menu", reading: entry.reading })
                        : undefined
                    }
                  />
                ))}
              </Section>
            )}
          </View>
        </ScrollView>
        {sheet?.kind === "menu" ? (
          <OptionSheet
            title={t("mobile.meters.readingActions", {
              reading: readingText(sheet.reading.value, meter.unit),
            })}
            options={menuOptions(sheet.reading)}
            onPick={(id) => {
              if (id === "void")
                setSheet({ kind: "void", reading: sheet.reading });
              else {
                close();
                onBack();
                openActivity();
              }
            }}
            onClose={close}
          />
        ) : null}
        {sheet?.kind === "check" ? (
          <CheckSheet
            context={context}
            view={view}
            reading={sheet.reading}
            onReset={() => setSheet({ kind: "reset", reading: sheet.reading })}
            onClose={close}
          />
        ) : null}
        {sheet?.kind === "reset" ? (
          <ResetSheet
            context={context}
            view={view}
            reading={sheet.reading}
            onClose={close}
          />
        ) : null}
        {sheet?.kind === "void" ? (
          <VoidSheet
            context={context}
            view={view}
            reading={sheet.reading}
            onClose={close}
          />
        ) : null}
        {sheet?.kind === "edit" ? (
          <MeterForm
            context={context}
            asset={asset}
            actions={actions}
            view={view}
            onClose={close}
          />
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

function CheckNote({
  context,
  view,
  actions,
  onCheck,
  onReset,
}: {
  context: MetersContext;
  view: MeterView;
  actions: PhoneMeterActions;
  onCheck: (reading: PhoneReading) => void;
  onReset: (reading: PhoneReading) => void;
}) {
  const { colors, platform } = useShell();
  const write = useMeterWrite(context, () => {});
  const waiting = toCheck(view);
  const reading = waiting.at(-1);
  if (!reading) return null;
  const line = checkNoteText(actions.checkNote);
  const action = actions.manage ? (
    platform === "ios" ? (
      <SecondaryAction
        label={t("mobile.meters.checkReading")}
        onPress={() => onCheck(reading)}
      />
    ) : (
      <View style={styles.noteActions}>
        <SecondaryAction
          label={t("mobile.meters.resetTitle")}
          onPress={() => onReset(reading)}
        />
        <FilledAction
          label={t("mobile.meters.confirmShort")}
          onPress={() => {
            if (write.busy) return;
            const decision = {
              kind: "confirm" as const,
              reading_id: reading.id,
            };
            void write.run(
              "confirm",
              () => context.api.decide(view.meter.id, decision),
              recoverDecision(context.api, view.meter.id, decision),
            );
          }}
        />
      </View>
    )
  ) : line ? (
    <HumText type="body" color={colors.textSecondary}>
      {line}
    </HumText>
  ) : undefined;
  return (
    <View style={[styles.stack, platform === "android" && styles.edge]}>
      <Note
        tone="amber"
        icon="warning"
        title={t("mobile.meters.needsCheck", { count: waiting.length })}
        body={needsCheckText(reading, view.history, context.timeZone)}
        action={action}
      />
      {write.error ? (
        <Note tone="redline" icon="alert" body={write.error} />
      ) : null}
    </View>
  );
}

function FilledAction({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  const { colors, platform, scheme, motion } = useShell();
  const look = buttonLook(colors, scheme, "primary", "default", motion);
  return (
    <Press
      label={label}
      onPress={onPress}
      style={[
        styles.filled,
        {
          minHeight: touchTarget[platform].size,
          backgroundColor: look.backgroundColor,
          borderColor: look.borderColor,
          borderWidth: look.borderWidth,
        },
      ]}
    >
      <HumText type="body" color={look.color} style={styles.strong}>
        {label}
      </HumText>
    </Press>
  );
}

function HistoryRow({
  entry,
  view,
  timeZone,
  menu,
}: {
  entry: HistoryEntry;
  view: MeterView;
  timeZone: string;
  menu: (() => void) | undefined;
}) {
  const { colors, platform } = useShell();
  if (entry.kind === "reset")
    return (
      <View style={styles.row}>
        <Icon name="history" size={16} color={colors.textSecondary} />
        <View style={styles.fill}>
          <HumText type="body-large" color={colors.textPrimary}>
            {entry.label}
          </HumText>
          <HumText type="body" mono color={colors.textPrimary}>
            {entry.text}
          </HumText>
          <HumText type="meta" color={colors.textSecondary}>
            {entry.meta}
          </HumText>
        </View>
      </View>
    );
  const row = readingRow(entry.reading, view.history, entry.decision, timeZone);
  const body = (
    <>
      <View style={styles.fill}>
        <HumText
          type="body-large"
          mono
          color={
            row.struck
              ? colors.textMuted
              : row.flagged
                ? colors.amberText
                : colors.textPrimary
          }
          style={row.struck ? styles.struck : undefined}
        >
          {row.value}
        </HumText>
        <View style={styles.line}>
          <Icon name={row.sourceIcon} size={12} color={colors.textSecondary} />
          <HumText type="meta" color={colors.textSecondary} style={styles.fill}>
            {row.meta}
          </HumText>
        </View>
        {row.lines.map((line) => (
          <View key={line.kind} style={styles.line}>
            {line.icon ? (
              <Icon
                name={line.icon}
                size={14}
                color={
                  line.kind === "flag" ? colors.amberText : colors.textSecondary
                }
              />
            ) : null}
            <HumText
              type="meta"
              color={
                line.kind === "flag"
                  ? colors.amberText
                  : line.kind === "void"
                    ? colors.textMuted
                    : colors.textSecondary
              }
              style={styles.fill}
            >
              {line.text}
            </HumText>
          </View>
        ))}
      </View>
      {row.pending ? (
        <RowPill pill={{ ...stateTag(row.pending), reason: null }} />
      ) : null}
    </>
  );
  if (platform === "android")
    return (
      <View style={styles.androidRow}>
        <View style={[styles.row, styles.fill]}>{body}</View>
        {menu ? (
          <Press
            label={t("mobile.meters.readingActions", { reading: row.value })}
            onPress={menu}
            style={styles.menuButton}
          >
            <Icon name="more-vertical" size={20} color={colors.textSecondary} />
          </Press>
        ) : null}
      </View>
    );
  return menu ? (
    <Press label={row.value} onLongPress={menu} style={styles.row}>
      {body}
    </Press>
  ) : (
    <View style={styles.row}>{body}</View>
  );
}

function UseChart({ view, timeZone }: { view: MeterView; timeZone: string }) {
  const { colors } = useShell();
  const [now] = useState(Date.now);
  const [inspected, setInspected] = useState<string>();
  const chart = usageChart(view.history, now, timeZone);
  if (!chart) return null;
  const { bars, average } = chart;
  const columns = usageColumns(bars);
  const point = columns.find((bar) => bar.id === inspected) ?? columns.at(-1);
  const current = point ? columns.indexOf(point) : -1;
  const reading =
    point && view.history.readings.find((row) => row.id === point.id);
  function jump(delta: -1 | 1) {
    if (columns.length < 2) return null;
    const to = columns[current + delta];
    const name = t(
      delta === -1 ? "mobile.meters.earlier" : "mobile.meters.later",
    );
    return (
      <ChartStep
        delta={delta}
        label={to ? [name, meterDate(to.at, timeZone)].join(" · ") : name}
        onStep={to ? () => setInspected(to.id) : undefined}
      />
    );
  }
  const max = usageScale(bars, average);
  const plotTop = 4;
  const plot = 96;
  const baseline = plotTop + plot;
  const averageY = baseline - (Math.max(0, average) * plot) / max;
  const averageText = t("mobile.meters.chartAverage", {
    value: rateText(average),
  });
  return (
    <View style={styles.stack}>
      <Section title={t("mobile.meters.useChart")} />
      <View style={[styles.stack, styles.edge]}>
        <HumText type="meta" mono color={colors.textSecondary}>
          {averageText}
        </HumText>
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={spokenText(
            `${t("mobile.meters.useChart")} · ${averageText}`,
          )}
        >
          <Svg width="100%" style={styles.chart} viewBox="0 0 467 104">
            <Defs>
              <Pattern
                id="meter-hatch"
                width="5"
                height="5"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <Path d="M0 0v5" stroke={colors.amber} strokeWidth="2" />
              </Pattern>
            </Defs>
            <Line
              x1="0"
              x2="465"
              y1={baseline}
              y2={baseline}
              stroke={colors.hairlineStrong}
              strokeWidth="1"
            />
            {columns.map((bar) => {
              const { height, capped } = usageBarHeight(bar, max, plot);
              const { x, width } = bar;
              const active = point?.id === bar.id;
              return (
                <G key={bar.id}>
                  {active ? (
                    <Rect
                      x={bar.left}
                      y={0}
                      height={baseline}
                      width={bar.slot}
                      fill={colors.tabCurrentFg}
                      fillOpacity={0.09}
                    />
                  ) : null}
                  <Rect
                    x={x}
                    y={baseline - height}
                    width={width}
                    height={height}
                    rx={Math.min(1.3, height / 2)}
                    fill={
                      bar.flagged
                        ? "url(#meter-hatch)"
                        : active
                          ? colors.tabCurrentFg
                          : colors.textSecondary
                    }
                    fillOpacity={bar.flagged || active ? 1 : 0.55}
                    stroke={bar.flagged ? colors.amber : undefined}
                    strokeWidth={bar.flagged ? (active ? 2 : 1) : 0}
                  />
                  {capped ? (
                    <Path
                      d={`M${bar.left} ${plotTop + 9}l${bar.slot} -4v3l-${bar.slot} 4z`}
                      fill={colors.canvas}
                    />
                  ) : null}
                  <Rect
                    x={bar.left}
                    y={0}
                    height={baseline}
                    width={bar.slot}
                    fill="transparent"
                    onPress={() => setInspected(bar.id)}
                  />
                </G>
              );
            })}
            <Line
              x1="0"
              x2="465"
              y1={averageY}
              y2={averageY}
              stroke={colors.textPrimary}
              strokeWidth="1"
              strokeDasharray="4 3"
            />
          </Svg>
          <View style={styles.axis}>
            {chartDates(now, timeZone).map((date) => (
              <HumText key={date} type="meta" color={colors.textSecondary}>
                {date}
              </HumText>
            ))}
          </View>
        </View>
        {point ? (
          <View
            style={[styles.sample, { backgroundColor: colors.surfaceSubtle }]}
          >
            {jump(-1)}
            <View
              style={styles.pair}
              accessible
              accessibilityLiveRegion="polite"
            >
              <HumText type="title-section" color={colors.textPrimary} mono>
                {t("mobile.meters.rate", {
                  reading: t("mobile.meters.numberUnit", {
                    value: rateText(point.rate),
                    unit: view.history.meter.unit,
                  }),
                })}
              </HumText>
              <HumText type="meta" color={colors.textSecondary}>
                {meterDate(point.at, timeZone)}
                {reading ? ` · ${reading.actor_name}` : null}
              </HumText>
              {point.flagged ? (
                <HumText type="meta" color={colors.amberText}>
                  {t("mobile.meters.excluded")}
                </HumText>
              ) : null}
            </View>
            {jump(1)}
          </View>
        ) : null}
        {bars.some((bar) => bar.flagged) ? (
          <HumText type="meta" color={colors.textSecondary}>
            {t("mobile.meters.chartFlagged")}
          </HumText>
        ) : null}
      </View>
    </View>
  );
}

interface Pair {
  icon: IconName;
  label: string;
  value: string;
  mono: boolean;
  when: string | null;
  notes: { id: string; text: string }[];
}

function Pairs({ pairs }: { pairs: Pair[] }) {
  const { colors, platform } = useShell();
  if (platform === "android")
    return (
      <View style={[styles.pairs, styles.edge]}>
        {pairs.map((pair) => (
          <View key={pair.label} style={styles.pair}>
            <HumText type="meta" color={colors.textSecondary}>
              {pair.label}
            </HumText>
            <HumText
              type="title-section"
              mono={pair.mono}
              color={pair.mono ? colors.textPrimary : colors.textSecondary}
            >
              {pair.value}
            </HumText>
            {pair.when ? (
              <HumText type="meta" color={colors.textSecondary}>
                {pair.when}
              </HumText>
            ) : null}
            {pair.notes.map((note) => (
              <HumText key={note.id} type="meta" color={colors.textSecondary}>
                {note.text}
              </HumText>
            ))}
          </View>
        ))}
      </View>
    );
  return (
    <Section>
      {pairs.map((pair) => (
        <View
          key={pair.label}
          accessible
          accessibilityLabel={spokenText(
            [
              pair.label,
              pair.value,
              pair.when,
              ...pair.notes.map((note) => note.text),
            ]
              .filter(Boolean)
              .join(", "),
          )}
          style={styles.row}
        >
          <Icon name={pair.icon} size={16} color={colors.textSecondary} />
          <View style={styles.fill}>
            <HumText type="body-large" color={colors.textPrimary}>
              {pair.label}
            </HumText>
            <HumText
              type="body"
              mono={pair.mono}
              color={pair.mono ? colors.textPrimary : colors.textSecondary}
            >
              {pair.value}
              {pair.when ? (
                <HumText type="body" color={colors.textSecondary}>
                  {` · ${pair.when}`}
                </HumText>
              ) : null}
            </HumText>
            {pair.notes.map((note) => (
              <HumText key={note.id} type="meta" color={colors.textSecondary}>
                {note.text}
              </HumText>
            ))}
          </View>
        </View>
      ))}
    </Section>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  fill: { flex: 1 },
  content: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  androidContent: { paddingHorizontal: 0 },
  edge: { paddingHorizontal: spacing.lg },
  title: { gap: spacing.unit },
  pairs: { flexDirection: "row", gap: spacing.xl },
  pair: { flex: 1, minWidth: 0, gap: spacing.unit / 2 },
  axis: { flexDirection: "row", justifyContent: "space-between" },
  stack: { gap: spacing.sm },
  empty: { gap: spacing.sm, paddingVertical: spacing.md },
  noteActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  // The same box as SecondaryAction, so the two line up side by side.
  filled: {
    alignSelf: "flex-start",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    marginTop: spacing.sm,
    borderRadius: radius.md,
  },
  strong: { fontWeight: "600" },
  line: { flexDirection: "row", alignItems: "flex-start", gap: spacing.unit },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 56,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  androidRow: { flexDirection: "row", alignItems: "stretch" },
  menuButton: { width: 48, alignItems: "center", justifyContent: "center" },
  struck: { textDecorationLine: "line-through" },
  chart: { aspectRatio: 467 / 104 },
  sample: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
  },
});
