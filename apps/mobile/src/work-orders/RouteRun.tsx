import { t } from "@hum/i18n/mobile";
import {
  type ChecklistFollowUp,
  checkpointReasonProblem,
  flagPreview,
  forecastAt,
  MAX_WORK_ORDER_REASON_LENGTH,
  numberInput,
  previewPoint,
  spokenText,
} from "@hum/session";
import { phoneSizes, phoneType, radius, spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { FormSheet } from "../asset-types/ui";
import { Field, FieldGroup, PrimaryButton, TextButton } from "../auth/ui";
import { flagText, meterDate, meterIcon, readingText } from "../meters/copy.ts";
import { noneConfirmed } from "../meters/view.ts";
import { ActivityLink, BarPrimary, PinnedAction } from "../shell/bar-actions";
import { SheetScrollView } from "../shell/DetentSheet";
import { Icon } from "../shell/icons";
import { largeTextScale, wholeWordScale } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { LoadFailedNote } from "../shell/states";
import { HumText, Press, RecordTag, useShell } from "../shell/ui";
import { useLeaveForm } from "../sites/leave-form.ts";
import { BarButton, NoConnectionBanner, ScreenBar } from "../sites/ui";
import { Panel } from "./blocks";
import {
  ChecklistStepList,
  Pending,
  type PhoneChecklist,
  RefusedFeedback,
  Signal,
} from "./ChecklistSection";
import { type ChecklistOnPhone, checklistLoadOf } from "./checklist.ts";
import { checklistCopy } from "./copy.ts";
import { routeRunCopy as words } from "./route-copy.ts";
import {
  checkpointLeft,
  nextCheckpoint,
  type RouteCheckpoint,
  type RouteOrder,
  type RouteReading,
  type RouteResult,
  type RouteRun,
} from "./route-run.ts";
import {
  assetText,
  type CheckpointAsset,
  checkpointLine,
  isPending,
  type LateCard,
  lateCardOf,
  progressText,
  queuedCheckpoints,
  runActionOf,
  type SegmentLook,
  segmentsOf,
  skippedByText,
  stepsIn,
  workText,
} from "./route-run-view.ts";
import {
  EntryField,
  FieldWithButton,
  Indent,
  StepBones,
  StepButton,
  StepFrame,
  StepNote,
} from "./step-blocks";
import {
  activeStepOf,
  checkpointAlert,
  type PickedStep,
} from "./step-model.ts";
import type { WorkOrderNode } from "./store.ts";

// Running a route on a phone (#522, DESIGN.md "Running a route"): the lifted
// card on the work order, All checkpoints, one checkpoint and its skip.

/** What the screens read and write; each write is kept here and sent later. */
export interface PhoneRouteRun {
  /** Null for a work order that walks no route. */
  read: (order: RouteOrder, checklist: ChecklistOnPhone) => RouteRun | null;
  complete: (order: RouteOrder, checkpointId: string) => RouteResult;
  skip: (
    order: RouteOrder,
    checkpointId: string,
    reason: string,
  ) => RouteResult;
  recordReading: (
    order: RouteOrder,
    meterId: string,
    value: number,
  ) => RouteResult;
}

export interface RunScreen {
  order: WorkOrderNode;
  run: RouteRun;
  checklist: ChecklistOnPhone;
  data: PhoneChecklist;
  route: PhoneRouteRun;
  connection: "online" | "offline";
  timeZone: string;
  personId: string;
  /** May record on this work order now, whatever its checkpoints say. */
  canRecord: boolean;
  canComplete: boolean;
  activity: { label: string; onPress: () => void } | null;
  assetOf: (id: string) => CheckpointAsset;
  roleOf: (personId: string) => string | null;
  nameOf: (personId: string) => string | null;
  onContinue: (from: string | null) => void;
  onCompleteOrder: () => void;
}

function problemText(result: Extract<RouteResult, { ok: false }>) {
  return result.problem === "locked" || result.problem === "recorded"
    ? words.problems[result.problem]
    : words.problems.handled;
}

function SegmentBar({
  run,
  current,
}: {
  run: RouteRun;
  current: string | null;
}) {
  const { colors } = useShell();
  const segments = segmentsOf(run, current);
  const fill: Record<SegmentLook, string> = {
    done: colors.clear,
    current: colors.focus,
    to_do: colors.hairlineStrong,
    skipped: colors.amber,
    left_out: "transparent",
  };
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={spokenText(progressText(run.progress))}
      style={[styles.segments, { gap: segments.length > 20 ? 1 : 3 }]}
    >
      {segments.map(({ id, look }) => (
        <View
          key={id}
          style={[
            styles.segment,
            { backgroundColor: fill[look] },
            look === "left_out" && [
              styles.leftOut,
              { borderColor: colors.textMuted },
            ],
          ]}
        />
      ))}
    </View>
  );
}

function AssetName({
  asset,
  muted = false,
  room,
}: {
  asset: CheckpointAsset;
  muted?: boolean;
  /** The width it has, when less than the card's: its longest word stays whole. */
  room?: number;
}) {
  const { colors, platform } = useShell();
  const { rowTitle } = phoneType[platform];
  return (
    <View style={styles.wrap}>
      <HumText
        type="body-large"
        text={rowTitle}
        maxScale={
          room ? wholeWordScale(asset.name, rowTitle.fontSize, room) : undefined
        }
        color={muted ? colors.textSecondary : colors.textPrimary}
        style={[styles.strong, styles.shrink]}
      >
        {asset.name}
      </HumText>
      {asset.code ? <RecordTag code={asset.code} /> : null}
    </View>
  );
}

/** The work order's lead on a route: the next checkpoint and how far the walk is. */
export function RouteCard({
  run,
  open,
  assetOf,
}: {
  run: RouteRun;
  /** Its checkpoints can still change. */
  open: boolean;
  assetOf: (id: string) => CheckpointAsset;
}) {
  const { colors, platform } = useShell();
  const next = open ? nextCheckpoint(run) : null;
  const progress = progressText(run.progress);
  const said = useRef(progress);
  useEffect(() => {
    if (said.current === progress) return;
    said.current = progress;
    // Android's live region below says it; iOS has none.
    if (platform === "ios")
      AccessibilityInfo.announceForAccessibility(spokenText(progress));
  }, [progress, platform]);
  const body = (
    <>
      {next ? (
        <>
          <HumText
            type="meta"
            color={colors.textSecondary}
            accessibilityRole="header"
          >
            {words.next(next.number, run.progress.total)}
          </HumText>
          <AssetName asset={assetOf(next.asset_id)} />
          <HumText type="body" color={colors.textSecondary}>
            {workText(next)}
          </HumText>
        </>
      ) : null}
      <SegmentBar run={run} current={next?.id ?? null} />
      <HumText
        type="body"
        color={colors.textPrimary}
        accessibilityLiveRegion="polite"
      >
        {progress}
      </HumText>
    </>
  );
  return <Panel kind="lead">{body}</Panel>;
}

/** Both run screens' pinned bar: Activity, then the one filled action. */
function runBar({
  screen,
  checkpoint,
  large,
  ios,
  onDone,
  onMissing,
}: {
  screen: RunScreen;
  checkpoint: RouteCheckpoint | null;
  large: boolean;
  ios: boolean;
  onDone?: () => void;
  onMissing?: (id: string) => void;
}) {
  const { activity, run, canRecord, canComplete } = screen;
  const action = runActionOf({ run, checkpoint, canRecord, canComplete });
  if (!action && !activity) return null;
  const left =
    action === "complete" && checkpoint && checkpointLeft(checkpoint);
  const first = left ? left.first : null;
  const count = left ? left.steps + left.readings : 0;
  const label =
    action === "complete"
      ? words.complete
      : action === "continue"
        ? words.continueRoute
        : words.completeOrder;
  const press =
    action === "complete"
      ? first
        ? () => onMissing?.(first.id)
        : onDone
      : action === "continue"
        ? () => screen.onContinue(checkpoint?.id ?? null)
        : screen.onCompleteOrder;
  const spoken = first ? `${label}. ${words.requiredLeft(count)}` : label;
  const missing = first ? (
    <RequiredLeft
      count={count}
      number={first.number}
      onPress={() => onMissing?.(first.id)}
    />
  ) : null;
  return (
    <PinnedActionBar style={styles.barStacked}>
      {large ? null : missing}
      {large && action ? (
        <PinnedAction
          label={label}
          accessibilityLabel={spokenText(spoken)}
          dimmed={first !== null}
          onPress={press}
        />
      ) : (
        <View style={styles.bar}>
          {activity ? (
            <ActivityLink
              label={activity.label}
              iconOnly={!ios && action !== null}
              onPress={activity.onPress}
            />
          ) : null}
          {action ? (
            <View style={styles.fill}>
              <BarPrimary
                label={label}
                spoken={spoken}
                dimmed={first !== null}
                onPress={press}
              />
            </View>
          ) : null}
        </View>
      )}
    </PinnedActionBar>
  );
}

function RequiredLeft({
  count,
  number,
  onPress,
}: {
  count: number;
  number: number;
  onPress: () => void;
}) {
  const { colors, fontScale } = useShell();
  return (
    <View style={styles.required}>
      <View style={[styles.iconLine, styles.shrink]}>
        <Icon name="warning" size={16} color={colors.amberText} />
        <HumText type="body" color={colors.amberText} style={styles.shrink}>
          {words.requiredLeft(count)}
        </HumText>
      </View>
      <TextButton
        // Large words take the row, so the button goes under them.
        align={fontScale >= largeTextScale ? "start" : "end"}
        label={checklistCopy.goToStep(number)}
        onPress={onPress}
      />
    </View>
  );
}

function StatusLine({ checkpoint }: { checkpoint: RouteCheckpoint }) {
  const { colors, platform, fontScale } = useShell();
  const plain = checkpointLine(checkpoint);
  const line = { ...plain, ...checkpointAlert(checkpoint) };
  const ink = {
    clear: colors.clearText,
    amber: colors.amberText,
    redline: colors.redlineText,
    secondary: colors.textSecondary,
  }[line.tone];
  // Only what went wrong carries colour in its words, so it is found first.
  const quiet = line.tone === "secondary" || line.tone === "clear";
  const type = phoneType[platform][quiet ? "rowMeta" : "status"];
  return (
    <View style={[styles.iconLine, styles.top]}>
      {line.icon ? (
        <View
          style={[styles.lineIcon, { height: type.lineHeight * fontScale }]}
        >
          <Icon name={line.icon} size={16} color={ink} />
        </View>
      ) : null}
      <HumText
        type="body"
        text={type}
        tabular
        color={quiet ? colors.textSecondary : ink}
        style={styles.shrink}
      >
        {line.text}
      </HumText>
    </View>
  );
}

/** Every checkpoint in walk order; any still to do can be taken next. */
export function CheckpointsScreen({
  screen,
  backLabel,
  onBack,
  onOpen,
  message,
}: {
  screen: RunScreen;
  backLabel: string;
  onBack: () => void;
  onOpen: (id: string) => void;
  /** The shell's message, over this page while it is on top. */
  message: ReactNode;
}) {
  const { colors, platform, fontScale } = useShell();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const { run, assetOf } = screen;
  const rows = [...run.checkpoints, ...run.dropped];
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.canvas }]}>
      <ScreenBar
        kind="screen"
        title={null}
        back={{ label: backLabel, onPress: onBack }}
      />
      <PinnedBarScope
        bar={runBar({ screen, checkpoint: null, large, ios })}
        notice={message}
      >
        {(clearance) => (
          <ScrollView
            contentContainerStyle={[
              styles.body,
              { paddingBottom: (clearance ?? 0) + spacing["3xl"] },
            ]}
          >
            <HumText
              type="title-page"
              text={phoneType[platform].recordTitle}
              color={colors.textPrimary}
              accessibilityRole="header"
            >
              {words.allCheckpoints}
            </HumText>
            <SegmentBar run={run} current={nextCheckpoint(run)?.id ?? null} />
            <HumText
              type="body"
              color={colors.textPrimary}
              accessibilityLiveRegion="polite"
            >
              {progressText(run.progress)}
            </HumText>
            {screen.connection === "offline" ? (
              <QueuedNote screen={screen} except={null} />
            ) : null}
            <View
              style={[
                styles.list,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.hairline,
                },
              ]}
            >
              {rows.map((checkpoint, index) => (
                <CheckpointRow
                  key={checkpoint.id}
                  checkpoint={checkpoint}
                  asset={assetOf(checkpoint.asset_id)}
                  first={index === 0}
                  onPress={
                    checkpoint.shown === "left_out"
                      ? undefined
                      : () => onOpen(checkpoint.id)
                  }
                />
              ))}
            </View>
            {large && screen.activity ? (
              <ActivityLink row {...screen.activity} />
            ) : null}
          </ScrollView>
        )}
      </PinnedBarScope>
    </View>
  );
}

function CheckpointRow({
  checkpoint,
  asset,
  first,
  onPress,
}: {
  checkpoint: RouteCheckpoint;
  asset: CheckpointAsset;
  first: boolean;
  onPress?: () => void;
}) {
  const { colors, platform, fontScale } = useShell();
  const { width } = useWindowDimensions();
  const room =
    width -
    (spacing.lg + 1 + phoneSizes.panel.padding) * 2 -
    (20 * fontScale + spacing.md) -
    (14 + spacing.md);
  const dropped = checkpoint.shown === "dropped";
  const label = [
    dropped ? null : String(checkpoint.number),
    assetText(asset),
    checkpointLine(checkpoint).text,
  ]
    .filter(Boolean)
    .join(", ");
  const look = [
    styles.row,
    !first && {
      borderTopWidth: 1,
      borderTopColor: colors.hairline,
    },
  ];
  const body = (
    <>
      <HumText
        type="body"
        text={phoneType[platform].fact}
        tabular
        color={colors.textSecondary}
        style={[styles.number, { minWidth: 20 * fontScale, textAlign: "left" }]}
      >
        {dropped ? "" : String(checkpoint.number)}
      </HumText>
      <View style={styles.fill}>
        <AssetName asset={asset} muted={!onPress} room={room} />
        <StatusLine checkpoint={checkpoint} />
      </View>
      {onPress ? (
        <View style={styles.chevron}>
          <Icon name="chevron-right" size={14} color={colors.textSecondary} />
        </View>
      ) : null}
    </>
  );
  return onPress ? (
    <Press
      label={spokenText(label)}
      onPress={onPress}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
      style={look}
    >
      {body}
    </Press>
  ) : (
    <View accessible accessibilityLabel={spokenText(label)} style={look}>
      {body}
    </View>
  );
}

/** With no signal: what is kept on this phone, and that it will send. */
function QueuedNote({
  screen,
  except,
}: {
  screen: RunScreen;
  /** The open checkpoint, which shows its own state. */
  except: string | null;
}) {
  const { colors } = useShell();
  const waiting = except ? queuedCheckpoints(screen.run, except) : [];
  return (
    <View style={styles.stack}>
      <NoConnectionBanner inset body={words.queued(screen.run.queued)} />
      {waiting.length > 0 ? (
        <View
          style={[
            styles.list,
            { backgroundColor: colors.surface, borderColor: colors.hairline },
          ]}
        >
          {waiting.map((checkpoint, index) => (
            <CheckpointRow
              key={checkpoint.id}
              checkpoint={checkpoint}
              asset={screen.assetOf(checkpoint.asset_id)}
              first={index === 0}
            />
          ))}
        </View>
      ) : null}
      <HumText type="meta" color={colors.textSecondary}>
        {words.offline}
      </HumText>
    </View>
  );
}

function LateCardView({ card }: { card: LateCard }) {
  const { colors, platform } = useShell();
  const type = phoneType[platform];
  return (
    <Panel kind="lead">
      <Signal icon={card.tone === "amber" ? "clock" : "alert"} tone={card.tone}>
        {card.heading}
      </Signal>
      <Indent>
        {[card.title, card.quote].map((text) =>
          text ? (
            <HumText
              key={text}
              type="body-large"
              text={text === card.title ? type.rowTitle : type.fact}
              color={colors.textPrimary}
            >
              {text}
            </HumText>
          ) : null,
        )}
        {card.who ? (
          <HumText type="meta" text={type.rowMeta} color={colors.textSecondary}>
            {card.who}
          </HumText>
        ) : null}
        <HumText type="body" text={type.fact} color={colors.textPrimary}>
          {card.body}
        </HumText>
        <HumText
          type="meta"
          text={type.rowMeta}
          tabular
          color={colors.textSecondary}
        >
          {card.times}
        </HumText>
      </Indent>
    </Panel>
  );
}

export function CheckpointScreen({
  initialStep,
  screen,
  checkpoint,
  covered,
  orders,
  canFollowUp,
  canAnswer,
  backLabel,
  onBack,
  onAll,
  onSkip,
  onDone,
  onMessage,
  onFollowUp,
  onOpenOrder,
  onOpenInbox,
  message,
}: {
  screen: RunScreen;
  initialStep?: string | null;
  checkpoint: RouteCheckpoint;
  /** The skip sheet is over it. */
  covered: boolean;
  orders: readonly WorkOrderNode[];
  canFollowUp: boolean;
  canAnswer: boolean;
  backLabel: string;
  onBack: () => void;
  onAll: () => void;
  onSkip: () => void;
  onDone: (asset: string) => void;
  onMessage: (text: string) => void;
  onFollowUp: (followUp: ChecklistFollowUp) => void;
  onOpenOrder: (id: string) => void;
  onOpenInbox: (id: string) => void;
  /** The shell's message, over this page while it is on top. */
  message: ReactNode;
}) {
  const { colors, platform, fontScale, reduceMotion } = useShell();
  const [picked, setPicked] = useState<PickedStep | null>(null);
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const scroll = useRef<ScrollViewInstance>(null);
  const listY = useRef(0);
  const stepY = useRef(new Map<string, number>());
  const { run, order, checklist, data } = screen;
  const asset = screen.assetOf(checkpoint.asset_id);
  const open = checkpoint.shown === "to_do" && screen.canRecord;
  const load = checklistLoadOf({
    known: checklist.known,
    connection: screen.connection,
    syncFailed: data.syncFailed,
  });
  const left = checkpointLeft(checkpoint);
  const steps = stepsIn(checkpoint);
  const active = open
    ? activeStepOf(
        [
          ...steps.map((row) => ({
            id: row.step.id,
            open: row.counted === null,
            missing: row.missing,
          })),
          ...checkpoint.readings.map((reading) => ({
            id: reading.meter_id,
            open: reading.value === null && reading.meter !== null,
            missing: reading.missing,
          })),
        ],
        picked,
        true,
      )
    : null;
  const opening = useRef(initialStep);
  const onLayout = (id: string, y: number, focus?: () => void) => {
    stepY.current.set(id, y);
    if (opening.current === id) {
      opening.current = null;
      requestAnimationFrame(() => {
        showStep(id);
        focus?.();
      });
    }
  };
  const showStep = (id: string) =>
    scroll.current?.scrollTo({
      y: Math.max(0, listY.current + (stepY.current.get(id) ?? 0) - spacing.lg),
      animated: !reduceMotion,
    });
  const goTo = (id: string) => {
    setPicked({ id, reopened: false });
    showStep(id);
    AccessibilityInfo.announceForAccessibility(
      checklistCopy.missingAnnounce(
        left.steps + left.readings,
        left.first?.number ?? 1,
      ),
    );
  };
  const complete = () => {
    const result = screen.route.complete(order, checkpoint.id);
    if (result.ok) onDone(assetText(asset));
    else if (result.problem === "incomplete" && left.first) goTo(left.first.id);
    else onMessage(problemText(result));
  };
  const counted = checkpoint.counted;
  const lateCard = lateCardOf(checkpoint.late, {
    id: screen.personId,
    timeZone: screen.timeZone,
    roleOf: screen.roleOf,
  });
  return (
    <View
      accessibilityElementsHidden={covered}
      importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.canvas }]}
    >
      <ScreenBar
        kind="screen"
        title={null}
        back={{ label: backLabel, onPress: onBack }}
        trailing={
          <BarButton label={words.allCheckpoints} align="end" onPress={onAll} />
        }
      />
      <PinnedBarScope
        bar={runBar({
          screen,
          checkpoint,
          large,
          ios,
          onDone: complete,
          onMissing: goTo,
        })}
        notice={message}
      >
        {(clearance) => (
          <SheetScrollView
            ref={scroll}
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets={ios}
            contentContainerStyle={[
              styles.body,
              { paddingBottom: (clearance ?? 0) + spacing["3xl"] },
            ]}
          >
            <View style={styles.titleBlock}>
              {checkpoint.shown === "dropped" ? null : (
                <HumText type="meta" color={colors.textSecondary}>
                  {words.position(checkpoint.number, run.progress.total)}
                </HumText>
              )}
              <View style={styles.wrap}>
                <HumText
                  type="title-page"
                  text={phoneType[platform].recordTitle}
                  color={colors.textPrimary}
                  accessibilityRole="header"
                  style={styles.shrink}
                >
                  {asset.name}
                </HumText>
                {asset.code ? <RecordTag code={asset.code} /> : null}
              </View>
              {asset.place ? (
                <HumText type="body" color={colors.textSecondary}>
                  {asset.place}
                </HumText>
              ) : null}
            </View>
            <SegmentBar run={run} current={checkpoint.id} />
            {screen.connection === "offline" ? (
              <QueuedNote screen={screen} except={checkpoint.id} />
            ) : null}
            {lateCard ? <LateCardView card={lateCard} /> : null}
            {checkpoint.refused ? (
              <RefusedFeedback
                refusal={checkpoint.refused}
                onOpen={onOpenInbox}
                hasInboxItem={data.hasInboxItem}
              />
            ) : null}
            {checkpoint.shown === "skipped" && counted ? (
              <View
                style={[
                  styles.card,
                  styles.outlined,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.hairline,
                  },
                ]}
              >
                <Signal icon="ban" tone="amber">
                  {words.skipped}
                </Signal>
                {counted.reason ? (
                  <HumText type="body-large" color={colors.textPrimary}>
                    {counted.reason}
                  </HumText>
                ) : null}
                <HumText type="meta" color={colors.textSecondary}>
                  {skippedByText(counted, screen.roleOf, screen.timeZone)}
                </HumText>
                <Pending state={checkpoint.pending ?? undefined} />
              </View>
            ) : checkpoint.shown === "to_do" ? null : (
              <StatusLine checkpoint={checkpoint} />
            )}
            {large && open && left.first ? (
              <RequiredLeft
                count={left.steps + left.readings}
                number={left.first.number}
                onPress={() => left.first && goTo(left.first.id)}
              />
            ) : null}
            {load === "loading" ? (
              <StepBones label={words.loading} />
            ) : load === "error" ? (
              <LoadFailedNote
                title={words.errorTitle}
                body={words.errorBody}
                action={{ label: checklistCopy.tryAgain, onPress: data.retry }}
              />
            ) : load === "unavailable" ? (
              <NoConnectionBanner inset body={checklistCopy.unavailableBody} />
            ) : steps.length + checkpoint.readings.length === 0 ? (
              <HumText type="body" color={colors.textSecondary}>
                {workText(checkpoint)}
              </HumText>
            ) : (
              <View
                onLayout={(event) => {
                  listY.current = event.nativeEvent.layout.y;
                }}
              >
                <ChecklistStepList
                  rows={steps}
                  active={active}
                  onPick={setPicked}
                  checklist={checklist}
                  // A failed step's follow-up belongs to the checkpoint's asset.
                  order={{ ...order, asset_id: checkpoint.asset_id }}
                  orders={orders}
                  assetCode={asset.code}
                  canRecord={open}
                  canFollowUp={canFollowUp}
                  canAnswer={canAnswer}
                  showMissing={checkpoint.shown === "to_do"}
                  checkpoint
                  onStepLayout={onLayout}
                  onReturnTo={showStep}
                  onFollowUp={onFollowUp}
                  onOpenOrder={onOpenOrder}
                  onOpenInbox={onOpenInbox}
                  timeZone={screen.timeZone}
                  nameOf={screen.nameOf}
                  data={data}
                />
                {checkpoint.readings.map((reading, index) => (
                  <MeterRow
                    key={reading.meter_id}
                    reading={reading}
                    first={steps.length + index === 0}
                    active={reading.meter_id === active}
                    onPick={setPicked}
                    showMissing={checkpoint.shown === "to_do"}
                    timeZone={screen.timeZone}
                    save={
                      open
                        ? (value) =>
                            screen.route.recordReading(
                              order,
                              reading.meter_id,
                              value,
                            )
                        : undefined
                    }
                    hasInboxItem={data.hasInboxItem}
                    onOpenInbox={onOpenInbox}
                    onLayout={(y) => onLayout(reading.meter_id, y)}
                  />
                ))}
              </View>
            )}
            {open ? (
              <PrimaryButton
                tone="secondary"
                label={words.skip}
                onPress={onSkip}
              />
            ) : null}
            {large && screen.activity ? (
              <ActivityLink row {...screen.activity} />
            ) : null}
          </SheetScrollView>
        )}
      </PinnedBarScope>
    </View>
  );
}

/** A meter read at this checkpoint, with the meter's own warning before it is saved. */
function MeterRow({
  reading,
  first,
  active,
  onPick,
  showMissing,
  timeZone,
  save,
  hasInboxItem,
  onOpenInbox,
  onLayout,
}: {
  reading: RouteReading;
  first: boolean;
  active: boolean;
  onPick: (picked: PickedStep) => void;
  showMissing: boolean;
  timeZone: string;
  save?: (value: number) => RouteResult;
  hasInboxItem: (id: string) => boolean;
  onOpenInbox: (id: string) => void;
  onLayout: (y: number) => void;
}) {
  const { colors } = useShell();
  const [typed, setTyped] = useState("");
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { meter: view, value } = reading;
  const at = new Date().toISOString();
  const last = view ? previewPoint(view.summary, at) : null;
  const number = numberInput(typed);
  const flag =
    view && number !== null ? flagPreview(view.summary, number, at) : null;
  const name = view?.meter.name ?? words.meterMissing;
  const entering =
    save && view && (!value || (value.editable && changing)) ? save : null;
  const commit = () => {
    if (!entering || !view) return;
    if (number === null) {
      setError(t("mobile.meters.numberError"));
      return;
    }
    const result = entering(number);
    if (!result.ok) {
      setError(problemText(result));
      return;
    }
    onPick({ id: reading.meter_id, reopened: false });
    setTyped("");
    setChanging(false);
    setError(null);
    AccessibilityInfo.announceForAccessibility(
      spokenText(words.recorded(name, readingText(number, view.meter.unit))),
    );
  };
  const warning =
    flag && number !== null && view
      ? flagText(
          flag,
          view.meter,
          last,
          forecastAt(view.summary.recent_confirmed, at).average,
          number,
          at,
        )
      : null;
  const missing = reading.missing && showMissing;
  const kept = view && value ? readingText(value.value, view.meter.unit) : null;
  const pending = value && isPending(value.sync) ? value.sync : null;
  const pick = () => {
    if (value) setChanging(true);
    onPick({ id: reading.meter_id, reopened: value !== null });
  };
  const mayEnter = save && view && (!value || value.editable);
  const title = `${reading.number}. ${name}`;
  const asks = reading.required ? checklistCopy.required : null;
  const shown = !!entering && (active || typed !== "" || !!error);
  return (
    <StepFrame
      icon={
        value && !shown
          ? "status-complete"
          : missing && !shown
            ? "warning"
            : view
              ? meterIcon(view.meter.kind)
              : "reading"
      }
      iconColor={missing && !shown ? colors.amberText : undefined}
      title={title}
      spoken={[title, kept, asks].filter(Boolean).join(", ")}
      hint={kept && mayEnter && !shown ? words.changeReading : undefined}
      detail={kept ?? asks}
      detailColor={
        kept ? colors.textPrimary : missing ? colors.amberText : undefined
      }
      asks={kept ? asks : null}
      done={value !== null}
      active={active}
      open={shown}
      first={first}
      onOpen={mayEnter ? pick : undefined}
      onLayout={(event) => onLayout(event.nativeEvent.layout.y)}
      control={
        view ? (
          <FieldWithButton>
            <EntryField
              label={checklistCopy.readingLabel(name, view.meter.unit)}
              unit={view.meter.unit}
              placeholder={checklistCopy.readingPlaceholder}
              value={typed}
              onChange={(text) => {
                setTyped(text);
                setError(null);
              }}
              onFocus={active ? undefined : pick}
              keyboard="decimal-pad"
              invalid={!!error}
            />
            <StepNote>
              {last
                ? words.lastConfirmed(
                    readingText(last.value, view.meter.unit),
                    meterDate(last.at, timeZone, false),
                  )
                : noneConfirmed(view.history.readings)}
            </StepNote>
            {warning ? (
              <StepNote icon="warning" color={colors.amberText}>
                {[
                  warning,
                  flag === "lower" && view.meter.kind === "counter"
                    ? t("mobile.meters.counterNext")
                    : null,
                  t("mobile.meters.flagStillSaves"),
                ]
                  .filter(Boolean)
                  .join("\n")}
              </StepNote>
            ) : null}
            <StepButton label={checklistCopy.saveReading} onPress={commit} />
          </FieldWithButton>
        ) : null
      }
      noted={!!error || !!pending || !!reading.refused}
    >
      {pending ? <Pending state={pending} /> : null}
      {error ? (
        <Signal icon="alert" tone="redline">
          {error}
        </Signal>
      ) : null}
      {reading.refused ? (
        <>
          <StepNote>
            {view
              ? readingText(reading.refused.value, view.meter.unit)
              : String(reading.refused.value)}
          </StepNote>
          <RefusedFeedback
            refusal={reading.refused}
            onOpen={onOpenInbox}
            hasInboxItem={hasInboxItem}
          />
        </>
      ) : null}
    </StepFrame>
  );
}

export function SkipCheckpointSheet({
  asset,
  onSkip,
  onClose,
}: {
  asset: string;
  /** The problem to show, or null once it is kept. */
  onSkip: (reason: string) => string | null;
  onClose: () => void;
}) {
  const { colors, fontScale } = useShell();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const leaveForm = useLeaveForm(reason !== "", null);
  const close = () => leaveForm(onClose);
  const problem = checkpointReasonProblem(reason);
  const tooLong =
    problem === "too_long"
      ? words.reasonTooLong(MAX_WORK_ORDER_REASON_LENGTH)
      : null;
  return (
    <FormSheet
      title={words.skip}
      confirm={{
        label: words.skip,
        disabled: problem !== null,
        busy: false,
        onPress: () => setError(onSkip(reason)),
      }}
      onClose={close}
    >
      <HumText type="body" color={colors.textPrimary}>
        {words.skipBody(asset)}
      </HumText>
      <FieldGroup>
        <Field
          label={words.reason}
          value={reason}
          onChangeText={(value) => {
            setReason(value);
            setError(null);
          }}
          help={words.reasonRequired}
          error={tooLong ?? error ?? undefined}
          multiline
          // At large text the keyboard would cover the field it opens for.
          autoFocus={fontScale < largeTextScale}
        />
      </FieldGroup>
    </FormSheet>
  );
}

/** What to tell the person when a skip couldn't be kept. */
export function skipProblem(result: RouteResult) {
  return result.ok ? null : problemText(result);
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  strong: { fontWeight: "600" },
  stack: { gap: spacing.sm },
  body: { padding: spacing.lg, gap: spacing.lg },
  titleBlock: { gap: spacing.unit },
  card: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.md },
  outlined: {
    borderRadius: phoneSizes.panel.radius,
    borderWidth: 1,
    padding: phoneSizes.panel.padding,
  },
  list: {
    borderRadius: phoneSizes.card.radius,
    borderWidth: 1,
    overflow: "hidden",
  },
  wrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  iconLine: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
  segments: { flexDirection: "row", alignItems: "center" },
  segment: { flex: 1, height: 6, borderRadius: 3 },
  leftOut: { borderWidth: 1, borderStyle: "dashed" },
  row: {
    flexDirection: "row",
    gap: spacing.md,
    minHeight: 64,
    alignItems: "flex-start",
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: spacing.md,
  },
  top: { alignItems: "flex-start" },
  lineIcon: { justifyContent: "center" },
  chevron: { alignSelf: "center" },
  number: { minWidth: 20, textAlign: "right" },
  bar: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  barStacked: { gap: spacing.sm },
  required: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
});
