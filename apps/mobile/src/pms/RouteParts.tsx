import {
  type PmCapabilities,
  type PmRowSkipTarget,
  type RouteRow,
  routeDayText,
  spokenText,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import type { AskParts } from "../ask/AskHum";
import { InfoRow, SecondaryAction, Section } from "../asset-types/ui";
import {
  ActivityPanel,
  activityTabLabel,
  useRecordActivity,
} from "../audit/ui";
import { Note, PrimaryButton, TextButton } from "../auth/ui";
import { RowPill } from "../locations/LocationRow";
import { stateTag } from "../locations/view.ts";
import { useBack } from "../shell/back-handler.ts";
import { ActivityLink, BarPrimary } from "../shell/bar-actions";
import { Icon } from "../shell/icons";
import { barShowsTitle } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, Press, RecordTag, useShell } from "../shell/ui";
import { ScreenBar } from "../sites/ui";
import { stepLine } from "./contents.ts";
import { pmCopy } from "./copy.ts";
import { refusalText, skipUndoable, statePill } from "./model.ts";
import { Layer, PushedPage } from "./PmPages";
import type { PhonePms } from "./PmsScreen";
import { SkipSheet, StatusPill, useBackground } from "./parts";
import { routeCopy } from "./route-copy.ts";
import {
  type RouteEntry,
  type RouteStopLine,
  routeLineText,
  routeNextDetail,
  routeNextText,
  routeOrderDetail,
  routeOutcomeText,
  routePageLine,
  routeRetiredNotes,
  routeRowFlag,
  routeRowNext,
  routeRowOrder,
  routeSkipOffer,
  routeStateNotes,
  routeStopLines,
} from "./route-model.ts";

/** Cycles the page shows before `Show all`. */
const CYCLES_SHOWN = 4;

/** A route in the PM list: its name, where it walks, what is due, how it went. */
export function RouteListRow({
  entry,
  onPress,
}: {
  entry: RouteEntry;
  onPress: () => void;
}) {
  const { colors, platform } = useShell();
  const ios = platform === "ios";
  const { view, node } = entry;
  const { pm } = view;
  const line = routeLineText(pm);
  const next = routeRowNext(view);
  const order = routeRowOrder(view);
  const state = statePill(view);
  const last = pm.last_outcome
    ? routeOutcomeText(pm.last_outcome, pm.stops)
    : null;
  const flag = routeRowFlag(view);
  const pill =
    node.sync === "synced" ? null : { ...stateTag(node.sync), reason: null };
  return (
    <Press
      label={[
        pm.title,
        pm.code,
        line,
        next,
        order,
        state.label,
        last?.pill.label ?? routeCopy.noOutcome,
        last?.detail,
        flag,
        pill?.label,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onPress}
      style={[styles.row, { minHeight: ios ? 60 : 72, paddingVertical: 16 }]}
    >
      <View style={[styles.fill, { gap: 6 }]}>
        <View style={styles.wrap}>
          <HumText
            type="body-large"
            color={colors.textPrimary}
            lines={{ normal: 2, large: "wrap" }}
            style={[styles.strong, styles.shrink]}
          >
            {pm.title}
          </HumText>
          {pm.code ? <RecordTag code={pm.code} /> : null}
        </View>
        <HumText type="body" color={colors.textSecondary}>
          {line}
        </HumText>
        <View style={styles.wrap}>
          <Icon name="calendar" size={16} color={colors.focus} />
          <HumText
            type="body"
            style={[styles.strong, styles.shrink]}
            color={colors.textPrimary}
          >
            {next}
          </HumText>
        </View>
        {order ? (
          <HumText type="body" color={colors.textSecondary}>
            {order}
          </HumText>
        ) : null}
        <View style={styles.wrap}>
          <StatusPill pill={state} />
          {last ? (
            <StatusPill pill={last.pill} />
          ) : (
            <HumText type="meta" color={colors.textSecondary}>
              {routeCopy.noOutcome}
            </HumText>
          )}
        </View>
        {last?.detail ? (
          <HumText type="meta" color={colors.textSecondary}>
            {last.detail}
          </HumText>
        ) : null}
        {flag ? (
          <HumText type="meta" color={colors.textSecondary}>
            {flag}
          </HumText>
        ) : null}
        {pill ? <RowPill pill={pill} style={styles.pill} fit /> : null}
      </View>
      {ios ? (
        <Icon name="chevron-right" size={14} color={colors.textMuted} />
      ) : null}
    </Press>
  );
}

/** `Routes` chosen at a site that has none. Phones never offer to add one. */
export function NoRoutes() {
  const { colors, platform } = useShell();
  return (
    <View style={[styles.empty, platform === "ios" ? null : styles.margin]}>
      <HumText
        type="title-section"
        color={colors.textPrimary}
        accessibilityRole="header"
        style={styles.centre}
      >
        {routeCopy.emptyTitle}
      </HumText>
      <HumText type="body" color={colors.textSecondary} style={styles.centre}>
        {routeCopy.emptyBody}
      </HumText>
    </View>
  );
}

export function RoutePage({
  data,
  entry,
  synced,
  backLabel,
  onBack,
  onBackPress,
  onOpenWorkOrder,
  onUndo,
  onMessage,
  ask,
}: {
  ask?: AskParts | null;
  data: Pick<PhonePms, "audit" | "timeZone" | "today" | "skip" | "online"> & {
    discard: PhonePms["discard"];
    may: Pick<PmCapabilities, "skip">;
  };
  entry: RouteEntry;
  /** This person's skip reached Hum while the page was open. */
  synced: boolean;
  backLabel: string;
  onBack: () => void;
  onBackPress?: () => void;
  onOpenWorkOrder: (id: string, pmCode: string) => void;
  onUndo: (changeId: string) => void;
  onMessage: (text: string) => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const background = useBackground();
  const ios = platform === "ios";
  const [skipping, setSkipping] = useState<PmRowSkipTarget | null>(null);
  const [reading, setReading] = useState(false);
  const { view } = entry;
  const { pm } = view;
  const activity = useRecordActivity(data.audit, "pm", pm.id);
  useBack(onBack);
  const skipTarget = routeSkipOffer(entry, data.may);
  const open = pm.open_work_order;
  const openWorkOrder = (id: string) =>
    onOpenWorkOrder(id, pm.code ?? pmCopy.title);
  const bar =
    data.audit?.maySee || skipTarget || open ? (
      <PinnedActionBar background={background}>
        <View style={styles.bar}>
          {data.audit?.maySee ? (
            <ActivityLink
              label={activityTabLabel(activity)}
              iconOnly={!ios}
              onPress={() => setReading(true)}
            />
          ) : null}
          {skipTarget ? (
            <View style={open ? null : styles.fill}>
              <PrimaryButton
                tone="secondary"
                label={routeCopy.skipCycle}
                onPress={() => setSkipping(skipTarget)}
              />
            </View>
          ) : null}
          {open ? (
            <View style={styles.fill}>
              <BarPrimary
                label={routeCopy.openOrder}
                spoken={[routeCopy.openOrder, open.code]
                  .filter(Boolean)
                  .join(", ")}
                onPress={() => openWorkOrder(open.id)}
              />
            </View>
          ) : null}
        </View>
      </PinnedActionBar>
    ) : null;

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: background }]}>
      <Layer covered={reading}>
        <ScreenBar
          kind="screen"
          title={ios ? null : (pm.code ?? pmCopy.title)}
          back={{
            label: backLabel,
            onPress: onBackPress ?? onBack,
            showLabelOnAndroid: onBackPress !== undefined,
          }}
          trailing={ask?.trigger(true)}
        />
        {ask?.strip}
        <PinnedBarScope bar={bar}>
          {(clearance) => (
            <ScrollView
              contentContainerStyle={[
                ios ? styles.iosBody : styles.androidBody,
                { paddingBottom: (clearance ?? 0) + spacing["3xl"] },
              ]}
            >
              <View style={[styles.titleBlock, ios ? null : styles.margin]}>
                <HumText
                  type={
                    ios || !barShowsTitle(platform, fontScale)
                      ? "title-page"
                      : "title-section"
                  }
                  color={colors.textPrimary}
                  accessibilityRole="header"
                >
                  {pm.title}
                </HumText>
                <View style={styles.wrap}>
                  {pm.code ? <RecordTag code={pm.code} /> : null}
                  <StatusPill pill={statePill(view)} />
                </View>
                <HumText type="body" color={colors.textSecondary}>
                  {routePageLine(pm)}
                </HumText>
              </View>
              <RouteBody
                data={data}
                entry={entry}
                synced={synced}
                onOpenWorkOrder={openWorkOrder}
                onUndo={onUndo}
              />
            </ScrollView>
          )}
        </PinnedBarScope>
      </Layer>
      {reading && data.audit ? (
        <Layer covered={false}>
          <PushedPage
            title={routeCopy.activity}
            detail={pm.title}
            back={{
              label: pm.code ?? pmCopy.pmBack,
              onPress: () => setReading(false),
            }}
            trailing={ask?.trigger(true)}
            underBar={ask?.strip}
          >
            <View style={ios ? styles.bleed : null}>
              <ActivityPanel
                activity={activity}
                access={data.audit}
                name={pm.title}
                code={pm.code}
              />
            </View>
          </PushedPage>
        </Layer>
      ) : null}
      {skipping ? (
        <SkipSheet
          data={data}
          pmId={pm.id}
          target={skipping}
          onDone={(text) => {
            setSkipping(null);
            onMessage(text);
          }}
          onClose={() => setSkipping(null)}
        />
      ) : null}
    </View>
  );
}

function RouteBody({
  data,
  entry,
  synced,
  onOpenWorkOrder,
  onUndo,
}: {
  data: Pick<PhonePms, "timeZone" | "today" | "discard">;
  entry: RouteEntry;
  synced: boolean;
  onOpenWorkOrder: (id: string) => void;
  onUndo: (changeId: string) => void;
}) {
  const { platform } = useShell();
  const { node, view } = entry;
  const { pm } = view;
  const pad = platform === "ios" ? null : styles.margin;
  const open = pm.open_work_order;
  const last = pm.last_outcome && routeOutcomeText(pm.last_outcome, pm.stops);
  const lastDay = pm.last_outcome?.due_on;
  const stops = routeStopLines(pm);
  const nextDue = (
    <InfoRow
      label={routeCopy.nextDue}
      value={routeNextText(view.next)}
      detail={routeNextDetail(view, data.today) ?? undefined}
      plain
    />
  );
  return (
    <>
      {routeStateNotes(view, data.timeZone).map(({ key, order, ...note }) => (
        <View key={key} style={pad}>
          <Note {...note} />
        </View>
      ))}
      {node.skip && node.refusal ? (
        <View style={pad}>
          <Note
            tone="redline"
            icon="alert"
            title={pmCopy.refusedTitle}
            body={refusalText(node.refusal)}
            action={
              <TextButton
                align="start"
                label={pmCopy.discard}
                onPress={() => data.discard(node.refusal?.change_id ?? "")}
              />
            }
          />
        </View>
      ) : node.skip ? (
        <Section foot={pmCopy.pendingKeeps}>
          <InfoRow
            label={pmCopy.pendingSkip(node.skip.cycle_index)}
            detail={node.skip.reason}
            trailing={
              node.sync === "synced" ? undefined : (
                <RowPill pill={{ ...stateTag(node.sync), reason: null }} />
              )
            }
            plain
          />
          {skipUndoable(node) ? (
            <InfoRow
              label={pmCopy.undo}
              onPress={() => onUndo(node.skip?.change_id ?? "")}
            />
          ) : null}
        </Section>
      ) : synced ? (
        <View style={pad}>
          <RowPill
            pill={{ label: pmCopy.skipSynced, tone: "clear", reason: null }}
            style={styles.pill}
            fit
          />
        </View>
      ) : null}
      <Section>
        {open ? null : nextDue}
        <InfoRow
          label={routeCopy.openOrder}
          value={open ? (open.code ?? routeCopy.openOrder) : routeCopy.noOrder}
          detail={routeOrderDetail(view) ?? undefined}
          onPress={open ? () => onOpenWorkOrder(open.id) : undefined}
          plain={!open}
        />
        {open ? nextDue : null}
        <InfoRow
          label={routeCopy.lastOutcome}
          value={last ? undefined : routeCopy.noOutcome}
          detail={
            last
              ? [lastDay && routeDayText(lastDay), last.detail]
                  .filter(Boolean)
                  .join(" · ")
              : undefined
          }
          trailing={last ? <StatusPill pill={last.pill} /> : undefined}
          spoken={
            last
              ? [routeCopy.lastOutcome, last.pill.label, last.detail]
                  .filter(Boolean)
                  .join(", ")
              : undefined
          }
          plain
        />
        {open?.assigned_to ? (
          <InfoRow label={routeCopy.assigned} value={open.assigned_to} plain />
        ) : null}
      </Section>
      {routeRetiredNotes(pm, data.timeZone).map((note) => (
        <View key={note.id} style={pad}>
          <Note
            tone="neutral"
            icon="information"
            body={[note.title, note.day].filter(Boolean).join(" · ")}
          />
        </View>
      ))}
      <Section title={routeCopy.checkpoints} count={stops.length}>
        {stops.map((stop) => (
          <StopRow key={stop.id} stop={stop} />
        ))}
      </Section>
      <RouteHistory
        history={entry.history}
        stops={pm.stops}
        onOpenWorkOrder={onOpenWorkOrder}
      />
    </>
  );
}

function StopRow({ stop }: { stop: RouteStopLine }) {
  const { colors } = useShell();
  const ink = stop.paused ? colors.textSecondary : colors.textPrimary;
  const [expanded, setExpanded] = useState(false);
  const label = [
    stop.number,
    stop.name,
    stop.code,
    stop.work,
    stop.paused && routeCopy.leftOut,
  ]
    .filter(Boolean)
    .join(" · ");
  const content = (
    <>
      <HumText
        type="body"
        mono
        color={colors.textSecondary}
        style={styles.number}
      >
        {String(stop.number)}
      </HumText>
      <View style={styles.fill}>
        <View style={styles.wrap}>
          <HumText
            type="body-large"
            color={ink}
            style={[styles.strong, styles.shrink]}
          >
            {stop.name}
          </HumText>
          {stop.code ? <RecordTag code={stop.code} /> : null}
        </View>
        <HumText type="body" color={colors.textSecondary}>
          {stop.work}
        </HumText>
        {stop.paused ? (
          <View style={styles.iconLine}>
            <Icon name="pause" size={14} color={colors.textSecondary} />
            <HumText
              type="meta"
              color={colors.textSecondary}
              style={styles.shrink}
            >
              {routeCopy.leftOut}
            </HumText>
          </View>
        ) : null}
      </View>
    </>
  );
  if (!stop.steps.length)
    return (
      <View
        accessible
        accessibilityLabel={spokenText(label)}
        style={styles.stop}
      >
        {content}
      </View>
    );
  return (
    <View>
      <Press
        label={label}
        state={{ expanded }}
        style={styles.stop}
        onPress={() => setExpanded((v) => !v)}
      >
        {content}
        <View
          style={[
            styles.stopChevron,
            expanded && { transform: [{ rotate: "180deg" }] },
          ]}
        >
          <Icon name="chevron-down" size={16} color={colors.textSecondary} />
        </View>
      </Press>
      {expanded ? (
        <View
          style={[
            styles.stopInstructions,
            { backgroundColor: colors.surfaceSubtle },
          ]}
        >
          {stop.steps.map((step, index) => (
            <View key={`${step.title}-${index}`} style={styles.stopInstruction}>
              <HumText type="meta" mono color={colors.textSecondary}>
                {String(index + 1)}
              </HumText>
              <View style={styles.fill}>
                <HumText type="body" color={colors.textPrimary}>
                  {step.title}
                </HumText>
                <HumText type="meta" color={colors.textSecondary}>
                  {stepLine(step)}
                </HumText>
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function RouteHistory({
  history,
  stops,
  onOpenWorkOrder,
}: {
  history: RouteEntry["history"];
  stops: RouteRow["stops"];
  onOpenWorkOrder: (id: string) => void;
}) {
  const { colors, platform } = useShell();
  const [all, setAll] = useState(false);
  if (history.length === 0)
    return (
      <Section foldable title={routeCopy.history}>
        <View style={styles.pad}>
          <HumText type="body-large" color={colors.textPrimary}>
            {routeCopy.noHistory}
          </HumText>
          <HumText type="body" color={colors.textSecondary}>
            {routeCopy.noHistoryBody}
          </HumText>
        </View>
      </Section>
    );
  const rest = !all && history.length > CYCLES_SHOWN;
  return (
    <>
      <Section foldable title={routeCopy.history}>
        {(rest ? history.slice(0, CYCLES_SHOWN) : history).map((outcome) => {
          const said = routeOutcomeText(outcome, stops);
          const day = outcome.due_on
            ? routeDayText(outcome.due_on)
            : pmCopy.cycle(outcome.cycle_index);
          // A skipped cycle's order was cancelled with it, so it has no link.
          const order =
            outcome.outcome === "skipped" || outcome.outcome === "paused"
              ? null
              : outcome.work_order_id;
          const detail = [
            said.history,
            outcome.outcome === "paused"
              ? routeCopy.noWorkOrder
              : order && outcome.work_order_code,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <InfoRow
              key={outcome.id}
              label={day}
              spoken={[day, said.pill.label, detail].filter(Boolean).join(", ")}
              trailing={<StatusPill pill={said.pill} />}
              detail={detail || undefined}
              onPress={order ? () => onOpenWorkOrder(order) : undefined}
              plain={!order}
            />
          );
        })}
      </Section>
      {rest ? (
        <View style={platform === "ios" ? null : styles.margin}>
          <SecondaryAction
            label={routeCopy.showAllCycles(history.length)}
            onPress={() => setAll(true)}
          />
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  strong: { fontWeight: "600" },
  centre: { textAlign: "center" },
  margin: { marginHorizontal: spacing.lg },
  bleed: { marginHorizontal: -spacing.lg },
  iosBody: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  androidBody: { paddingTop: spacing.sm, gap: spacing.md },
  titleBlock: { gap: spacing.sm, paddingHorizontal: spacing.unit },
  pad: { padding: spacing.lg, gap: spacing.unit },
  empty: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing["2xl"],
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  wrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  pill: { alignSelf: "flex-start", marginTop: spacing.unit },
  stopChevron: { justifyContent: "center" },
  stopInstructions: { gap: spacing.md, padding: spacing.lg },
  stopInstruction: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "baseline",
  },
  stop: {
    flexDirection: "row",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  number: { minWidth: 20, textAlign: "right" },
  iconLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
  },
  bar: { flexDirection: "row", alignItems: "center", gap: spacing.md },
});
