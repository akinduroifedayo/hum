import { t } from "@hum/i18n/mobile";
import { type ReadingFilter, readingCounts, spokenParts } from "@hum/session";
import { iconSize, spacing } from "@hum/tokens";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  OptionSheet,
  SecondaryAction,
  SectionTitle,
  Segments,
} from "../asset-types/ui";
import { Note } from "../auth/ui";
import { RowPill } from "../locations/LocationRow";
import { stateTag } from "../locations/view.ts";
import { ActionButton } from "../shell/action-button";
import { Icon, type IconName } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { Banner, PageTitle, ScreenBar } from "../sites/ui";
import { ListRow, Panel, PanelRow, StatusLine } from "../work-orders/blocks";
import { Lane } from "../work-orders/step-blocks";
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
import { UseChart } from "./UseChart";
import {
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
  const { colors, platform, reduceMotion, type } = useShell();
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
      animationType={reduceMotion ? "fade" : "slide"}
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
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.title}>
            <PageTitle maxScale={2}>{meter.name}</PageTitle>
            <HumText
              type="body"
              text={type.rowMeta}
              color={colors.textSecondary}
            >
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
              inset
              action={{
                label: t("mobile.meters.tryAgain"),
                onPress: context.retry,
              }}
            />
          ) : null}
          <Panel>
            <MeterFact
              icon={meterIcon(meter.kind)}
              label={t("mobile.meters.lastConfirmed")}
              value={
                last
                  ? readingText(last.value, meter.unit)
                  : noneConfirmed(history.readings)
              }
              known={last !== null}
              notes={last ? [{ id: "when", text: meterDate(last.at, tz) }] : []}
            />
            <MeterFact
              // i18n-ignore: a Hum icon ID
              icon="reports"
              label={t("mobile.meters.forecast")}
              value={forecastText(view.average, meter.unit)}
              known={view.average !== null}
              notes={forecastNotes}
            />
          </Panel>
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
            <SectionTitle
              title={t("mobile.meters.readings")}
              count={counts.all}
            />
            {noReadings ? null : (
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
            )}
            {entries.length === 0 ? (
              <Panel>
                <PanelRow style={styles.empty}>
                  <HumText
                    type="body"
                    text={type.fact}
                    color={colors.textSecondary}
                  >
                    {empty.text}
                  </HumText>
                  {empty.showAll ? (
                    <SecondaryAction
                      label={t("mobile.meters.showAll")}
                      onPress={() => setFilter("all")}
                    />
                  ) : null}
                </PanelRow>
              </Panel>
            ) : (
              <Panel>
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
              </Panel>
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
  const { colors, platform, type } = useShell();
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
        <ActionButton
          size="list"
          label={t("mobile.meters.confirmShort")}
          busy={write.busy}
          style={styles.noteAction}
          onPress={() => {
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
    <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
      {line}
    </HumText>
  ) : undefined;
  return (
    <View style={styles.stack}>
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
  const { colors, platform, type } = useShell();
  const mark = (icon: IconName) => (
    <Icon name={icon} size={iconSize.standard} color={colors.textSecondary} />
  );
  if (entry.kind === "reset")
    return (
      <ListRow
        // i18n-ignore: a Hum icon ID
        leading={mark("history")}
        title={entry.label}
        label={[entry.label, entry.text, entry.meta].join(", ")}
      >
        <HumText
          type="body"
          text={type.fact}
          tabular
          color={colors.textPrimary}
        >
          {entry.text}
        </HumText>
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {entry.meta}
        </HumText>
      </ListRow>
    );
  const row = readingRow(entry.reading, view.history, entry.decision, timeZone);
  const pending = row.pending && stateTag(row.pending);
  const reading = (
    <ListRow
      leading={mark(row.sourceIcon)}
      title={row.value}
      titleLines={2}
      titleStyle={[styles.figure, row.struck && styles.struck]}
      quiet={row.struck}
      label={[
        row.value,
        row.meta,
        ...row.lines.map((line) => line.text),
        pending?.label,
      ]
        .filter(Boolean)
        .join(", ")}
      onLongPress={platform === "ios" ? menu : undefined}
    >
      <HumText
        type="body"
        text={type.rowMeta}
        tabular
        color={colors.textSecondary}
      >
        {row.meta}
      </HumText>
      {row.lines.map((line) =>
        line.kind === "flag" && line.icon ? (
          <StatusLine
            key={line.kind}
            size="row"
            icon={line.icon}
            label={line.text}
            color={colors.amberText}
          />
        ) : (
          <View key={line.kind} style={styles.line}>
            {line.icon ? (
              <Lane
                icon={line.icon}
                size={iconSize.compact}
                line={type.rowMeta.lineHeight}
              />
            ) : null}
            <HumText
              type="body"
              text={type.rowMeta}
              color={colors.textSecondary}
              style={styles.shrink}
            >
              {line.text}
            </HumText>
          </View>
        ),
      )}
      {pending ? <RowPill pill={{ ...pending, reason: null }} /> : null}
    </ListRow>
  );
  if (platform === "ios" || !menu) return reading;
  return (
    <View style={styles.withMenu}>
      <View style={styles.fill}>{reading}</View>
      <Press
        label={t("mobile.meters.readingActions", { reading: row.value })}
        onPress={menu}
        style={styles.menuButton}
      >
        <Icon name="more-vertical" size={20} color={colors.textSecondary} />
      </Press>
    </View>
  );
}

/** One of a meter's figures, with today's words under it. */
function MeterFact({
  icon,
  label,
  value,
  known,
  notes,
}: {
  icon: IconName;
  label: string;
  value: string;
  /** Words stand in for a figure nothing gives yet. */
  known: boolean;
  notes: { id: string; text: string }[];
}) {
  const { colors, type } = useShell();
  return (
    <View
      accessible
      accessibilityLabel={spokenParts([
        label,
        value,
        ...notes.map((note) => note.text),
      ])}
    >
      <PanelRow style={styles.top}>
        <Lane icon={icon} line={type.rowMeta.lineHeight} />
        <View style={styles.words}>
          <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
            {label}
          </HumText>
          <HumText
            type="body"
            text={known ? type.rowTitle : type.fact}
            tabular
            color={known ? colors.textPrimary : colors.textSecondary}
          >
            {value}
          </HumText>
          {notes.map((note) => (
            <HumText
              key={note.id}
              type="body"
              text={type.rowMeta}
              color={colors.textSecondary}
            >
              {note.text}
            </HumText>
          ))}
        </View>
      </PanelRow>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  content: { padding: spacing.lg, gap: spacing.lg },
  title: { gap: spacing.unit },
  stack: { gap: spacing.sm },
  noteActions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  noteAction: { marginTop: spacing.sm },
  top: { alignItems: "flex-start" },
  words: { flex: 1, gap: 2 },
  empty: {
    flexDirection: "column",
    alignItems: "flex-start",
    gap: spacing.unit,
  },
  line: { flexDirection: "row", alignItems: "flex-start", gap: spacing.unit },
  figure: { fontVariant: ["tabular-nums"] },
  struck: { textDecorationLine: "line-through" },
  withMenu: { flexDirection: "row", alignItems: "center" },
  menuButton: {
    width: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
});
