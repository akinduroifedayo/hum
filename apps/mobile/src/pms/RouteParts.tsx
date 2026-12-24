import {
  type PmCapabilities,
  type PmRowSkipTarget,
  type RouteRow,
  routeDayText,
  spokenText,
} from "@hum/session";
import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import type { AskParts } from "../ask/AskHum";
import { InfoRow, SecondaryAction, Section } from "../asset-types/ui";
import {
  ActivityPanel,
  activityTabLabel,
  useRecordActivity,
} from "../audit/ui";
import { Note, PrimaryButton, TextButton, useBackground } from "../auth/ui";
import { RowPill } from "../locations/LocationRow";
import { stateTag } from "../locations/view.ts";
import { useBack } from "../shell/back-handler.ts";
import { ActivityLink, BarPrimary } from "../shell/bar-actions";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, Press, useShell } from "../shell/ui";
import { ScreenBar } from "../sites/ui";
import { ListRow } from "../work-orders/blocks";
import { Lane } from "../work-orders/step-blocks";
import { pmCopy } from "./copy.ts";
import {
  missedWhileOff,
  refusalText,
  skipUndoable,
  statePill,
} from "./model.ts";
import {
  PmFact,
  PmHead,
  RowNote,
  RowNumber,
  StepRow,
  usePillInk,
} from "./PmFacts";
import { Layer, PushedPage } from "./PmPages";
import type { PhonePms } from "./PmsScreen";
import { SkipSheet } from "./parts";
import { routeCopy } from "./route-copy.ts";
import {
  type RouteEntry,
  type RouteStopLine,
  routeLineText,
  routeListLine,
  routeNextDetail,
  routeNextText,
  routeOrderDetail,
  routeOutcomeText,
  routePageLine,
  routePathText,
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
  const { view, node } = entry;
  const { pm } = view;
  const line = routeLineText(pm);
  const next = routeRowNext(view);
  const order = routeRowOrder(view);
  const state = statePill(view);
  const last = pm.last_outcome
    ? routeOutcomeText(pm.last_outcome, pm.stops)
    : null;
  const result = missedWhileOff(view.next, pm.last_outcome)
    ? null
    : (last?.pill.label ?? routeCopy.noOutcome);
  const flag = routeRowFlag(view);
  const pill =
    node.sync === "synced" ? null : { ...stateTag(node.sync), reason: null };
  const dated = view.next.kind === "date";
  return (
    <ListRow
      title={pm.title}
      quiet={view.state === "ended"}
      figure={dated ? next : undefined}
      under={[pm.code, routePathText(pm)].filter(Boolean).join(" · ")}
      state={<RowPill pill={state} />}
      label={[
        pm.title,
        pm.code,
        line,
        next === state.label ? null : next,
        order,
        state.label,
        result,
        last?.detail,
        flag,
        pill?.label,
      ]
        .filter(Boolean)
        .join(", ")}
      onPress={onPress}
    >
      <RowNote text={routeListLine(pm)} />
      {dated || next === state.label ? null : <RowNote text={next} />}
      {order ? <RowNote icon="work-order" text={order} /> : null}
      {result ? <RowNote icon={last?.pill.icon} text={result} /> : null}
      {last?.detail ? <RowNote text={last.detail} /> : null}
      {flag ? <RowNote text={flag} /> : null}
      {pill ? <RowPill pill={pill} /> : null}
    </ListRow>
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
  const { platform } = useShell();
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
      <PinnedActionBar>
        <View style={styles.bar}>
          {data.audit?.maySee ? (
            <ActivityLink
              label={activityTabLabel(activity)}
              // Beside two buttons its words would break theirs.
              iconOnly={!ios || Boolean(skipTarget && open)}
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
          title={pm.code ?? pmCopy.title}
          titleIsLabel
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
              <PmHead
                title={pm.title}
                code={pm.code}
                pill={statePill(view)}
                line={[routePageLine(pm)]}
              />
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
  const lastInk = usePillInk(last?.pill ?? { label: "", tone: "slate" });
  const lastLine =
    last &&
    [lastDay && routeDayText(lastDay), last.detail].filter(Boolean).join(" · ");
  const fact = (label: string, value: string, detail?: string | null) => ({
    label,
    value,
    lines: [detail],
    spoken: [label, value, detail].filter(Boolean).join(", "),
  });
  const nextDue = (
    <PmFact
      icon="calendar"
      {...fact(
        routeCopy.nextDue,
        routeNextText(view.next),
        routeNextDetail(view, data.today),
      )}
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
          />
        </View>
      ) : null}
      <Section>
        {open ? null : nextDue}
        <PmFact
          icon="work-order"
          {...fact(
            routeCopy.openOrder,
            open ? (open.code ?? routeCopy.openOrder) : routeCopy.noOrder,
            routeOrderDetail(view),
          )}
          onPress={open ? () => onOpenWorkOrder(open.id) : undefined}
        />
        {open ? nextDue : null}
        {last ? (
          <PmFact
            {...lastInk}
            label={routeCopy.lastOutcome}
            value={last.pill.label}
            lines={[lastLine]}
            spoken={[routeCopy.lastOutcome, last.pill.label, lastLine]
              .filter(Boolean)
              .join(", ")}
          />
        ) : (
          <PmFact
            icon="history"
            {...fact(routeCopy.lastOutcome, routeCopy.noOutcome)}
          />
        )}
        {open?.assigned_to ? (
          <PmFact
            icon="person"
            {...fact(routeCopy.assigned, open.assigned_to)}
          />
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

/** One checkpoint: its number in the walk, the asset, then its code and place. */
function StopRow({ stop }: { stop: RouteStopLine }) {
  const { colors, platform, type } = useShell();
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
  const row = [styles.stop, { minHeight: phoneSizes.fact.tappable[platform] }];
  const content = (
    <>
      <RowNumber value={stop.number} text={type.rowTitle} />
      <View style={styles.stopWords}>
        <HumText
          type="body-large"
          text={type.rowTitle}
          color={stop.paused ? colors.textSecondary : colors.textPrimary}
        >
          {stop.name}
        </HumText>
        <RowNote text={[stop.code, stop.work].filter(Boolean).join(" · ")} />
        {stop.paused ? <RowNote icon="pause" text={routeCopy.leftOut} /> : null}
      </View>
    </>
  );
  if (!stop.steps.length)
    return (
      <View accessible accessibilityLabel={spokenText(label)} style={row}>
        {content}
      </View>
    );
  return (
    <View>
      <Press
        label={label}
        state={{ expanded }}
        style={row}
        onPress={() => setExpanded((v) => !v)}
      >
        {content}
        <View style={expanded ? { transform: [{ rotate: "180deg" }] } : null}>
          <Lane
            icon="chevron-down"
            size={iconSize.compact}
            line={type.rowTitle.lineHeight}
          />
        </View>
      </Press>
      {expanded ? (
        <View style={{ backgroundColor: colors.surfaceSubtle }}>
          {stop.steps.map((step, index) => (
            <StepRow
              key={`${step.title}-${index}`}
              number={index + 1}
              step={step}
            />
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
              trailing={<RowPill pill={said.pill} />}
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
  centre: { textAlign: "center" },
  margin: { marginHorizontal: spacing.lg },
  bleed: { marginHorizontal: -spacing.lg },
  iosBody: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  androidBody: { paddingTop: spacing.sm, gap: spacing.md },
  pad: { padding: spacing.lg, gap: spacing.unit },
  empty: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing["2xl"],
  },
  stop: {
    flexDirection: "row",
    gap: spacing.md,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  stopWords: { flex: 1, gap: 2 },
  bar: { flexDirection: "row", alignItems: "center", gap: spacing.md },
});
