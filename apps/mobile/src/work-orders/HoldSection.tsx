import { t } from "@hum/i18n/mobile";
import {
  type HoldReason,
  holdNoteProblem,
  holdReasonIconOf,
  liveTimeCategories,
  MAX_TIME_ENTRY_MS,
  NORMAL_CATEGORY,
  spokenText,
  type TimeCategory,
  type WorkOrder,
  workOrderStatusLabels,
} from "@hum/session";
import { nextPhoneSizes, nextPhoneType, radius, spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { buttonLook, segmentedLook } from "../primitives";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset, useSafeWidth } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { HumText, Press, useShell } from "../shell/ui";
import { SheetHeader } from "../sites/ui";
import {
  formatPhoneDuration,
  type PhoneHoldPanelView,
  type PhoneTimeStripView,
  parsePhoneManualTime,
} from "./hold-model.ts";
import { codeOf } from "./model.ts";
import {
  HoldFields,
  HoldFooter,
  NextHoldPanel,
  NextTimeStrip,
  TimeTotal,
} from "./next/steps-hold";
import {
  ChoiceCard,
  ChoiceRow,
  EntryField,
  StepInput,
  StepNote,
} from "./next/steps-kit";
import { minutesOf } from "./next/steps-model.ts";
import { StatusChip, TimerRunningChip } from "./StatusChip";
import { Input } from "./WorkOrdersScreen";

/**
 * Approved phone Hold panel (PHONE STANDARD · WO-1039).
 * Inset group showing On hold pill + hold icon, right-aligned mono duration,
 * reason icon + reason + who/when, optional inset note, and unmet readiness.
 */
export function PhoneHoldPanel({ panel }: { panel: PhoneHoldPanelView }) {
  const { colors, look } = useShell();
  const label = t(
    "mobile.work-orders.HoldSection.PhoneHoldPanel.accessibilityLabel",
    {
      reason: panel.reason,
      duration: panel.duration,
      heldByAt: panel.heldByAt,
    },
  );
  if (look === "next")
    return <NextHoldPanel panel={panel} label={spokenText(label)} />;
  return (
    <View
      style={[
        styles.holdCard,
        {
          backgroundColor: colors.holdPanelBg,
          borderColor: colors.hairline,
        },
      ]}
      accessibilityRole="summary"
      accessibilityLabel={spokenText(label)}
    >
      <View style={styles.holdHead}>
        <StatusChip status="on_hold" />
        <View style={styles.durationWrap}>
          <HumText
            type="meta"
            color={colors.textSecondary}
            lines={{ normal: 1, large: "wrap" }}
          >
            {t("mobile.work-orders.HoldSection.PhoneHoldPanel.2")}
          </HumText>
          <HumText
            type="body"
            mono
            color={colors.textPrimary}
            lines={{ normal: 1, large: "wrap" }}
          >
            {panel.duration}
          </HumText>
        </View>
      </View>

      <View style={styles.reasonRow}>
        <View style={styles.iconLane}>
          <Icon name={panel.icon} size={20} color={colors.amber} />
        </View>
        <View style={styles.reasonBody}>
          <HumText type="body" color={colors.textPrimary} style={styles.bold}>
            {panel.reason}
          </HumText>
          <HumText type="meta" color={colors.textSecondary}>
            {panel.heldByAt}
            {panel.pending
              ? t("mobile.work-orders.HoldSection.PhoneHoldPanel.3")
              : ""}
          </HumText>
          {panel.note ? (
            <HumText
              type="body"
              color={colors.textPrimary}
              style={styles.noteText}
            >
              {panel.note}
            </HumText>
          ) : null}
        </View>
      </View>

      {panel.unmetSummary ? (
        <View
          style={[styles.readinessLine, { borderTopColor: colors.hairline }]}
        >
          <View style={styles.iconLane}>
            <Icon name="alert" size={16} color={colors.amberText} />
          </View>
          <HumText type="meta" color={colors.amberText} style={styles.flex}>
            {panel.unmetSummary}
          </HumText>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Approved per-person Time worked strip (DESIGN.md strip C).
 * Tabular mono readouts, separate On hold duration, 48pt hit targets on controls.
 */
export function PhoneTimeStrip({
  strip,
  startGuarded,
  startInBar = false,
  stopInNextStep = false,
  onStartTimer,
  onStopTimer,
  onAddTime,
}: {
  strip: PhoneTimeStripView;
  startGuarded: boolean;
  /** `Start timer` is the pinned bar's primary, so the strip doesn't repeat it. */
  startInBar?: boolean;
  /** The new look's `Next step` card has `Stop timer`. */
  stopInNextStep?: boolean;
  onStartTimer: () => void;
  onStopTimer: () => void;
  onAddTime: () => void;
}) {
  const { colors, scheme, motion, look } = useShell();
  if (look === "next")
    return (
      <NextTimeStrip
        strip={strip}
        startGuarded={startGuarded}
        startInBar={startInBar}
        stopInNextStep={stopInNextStep}
        onStartTimer={onStartTimer}
        onStopTimer={onStopTimer}
        onAddTime={onAddTime}
      />
    );
  // One primary per view: the pinned bar holds it, so Start timer, Stop
  // timer and Add time are the standard secondary (DESIGN.md One primary).
  const secondary = buttonLook(colors, scheme, "secondary", "default", motion);
  const secondaryStyle = {
    backgroundColor: secondary.backgroundColor,
    borderColor: secondary.borderColor,
    borderWidth: secondary.borderWidth,
  };
  return (
    <View
      style={[
        styles.timeCard,
        {
          backgroundColor: colors.surfaceElevated,
          borderColor: colors.hairline,
        },
      ]}
    >
      <View style={styles.timeHeader}>
        <View style={styles.timeTitleRow}>
          <HumText type="title-section" color={colors.textPrimary}>
            {t("mobile.work-orders.HoldSection.PhoneTimeStrip")}
          </HumText>
          <HumText
            type="body"
            mono
            color={colors.textPrimary}
            style={styles.bold}
          >
            {strip.workedText}
          </HumText>
          {strip.timersStopped ? (
            <HumText type="meta" color={colors.textSecondary}>
              {t("mobile.work-orders.HoldSection.PhoneTimeStrip.2")}
            </HumText>
          ) : null}
        </View>
        {strip.heldText ? (
          <HumText type="meta" color={colors.textSecondary}>
            {t("mobile.work-orders.HoldSection.PhoneTimeStrip.3")}{" "}
            <HumText type="meta" mono color={colors.textSecondary}>
              {strip.heldText}
            </HumText>{" "}
            {t("mobile.work-orders.HoldSection.PhoneTimeStrip.4")}
          </HumText>
        ) : null}
      </View>

      {strip.myTimer.stoppedByHoldLine ? (
        <View
          style={[
            styles.stoppedBanner,
            {
              backgroundColor: colors.surfaceSubtle,
              borderColor: colors.hairline,
            },
          ]}
        >
          <Icon name="hold" size={14} color={colors.textSecondary} />
          <HumText type="meta" color={colors.textPrimary} style={styles.flex}>
            {strip.myTimer.stoppedByHoldLine}
          </HumText>
        </View>
      ) : null}

      {strip.people.length === 0 ? (
        <HumText type="body" color={colors.textSecondary}>
          {t("mobile.work-orders.HoldSection.PhoneTimeStrip.5")}
        </HumText>
      ) : (
        <View style={styles.personList}>
          {strip.people.map((person) => (
            <View
              key={person.personId}
              style={[styles.personRow, { borderTopColor: colors.hairline }]}
            >
              <View style={styles.personLeft}>
                <Icon name="timer" size={16} color={colors.textSecondary} />
                <View style={styles.flex}>
                  <HumText type="body" color={colors.textPrimary}>
                    {person.name}
                    {person.isViewer
                      ? t("mobile.work-orders.HoldSection.PhoneTimeStrip.6")
                      : ""}
                  </HumText>
                  {person.running ? (
                    <View style={styles.runningLine}>
                      <TimerRunningChip />
                      {person.whileOnHold ? (
                        <HumText type="meta" color={colors.amberText}>
                          {t("mobile.work-orders.HoldSection.PhoneTimeStrip.9")}
                        </HumText>
                      ) : null}
                    </View>
                  ) : (
                    <HumText
                      type="meta"
                      color={
                        person.whileOnHold
                          ? colors.amberText
                          : colors.textSecondary
                      }
                    >
                      {t("mobile.work-orders.HoldSection.PhoneTimeStrip.8")}
                      {person.whileOnHold
                        ? t("mobile.work-orders.HoldSection.PhoneTimeStrip.9")
                        : ""}
                    </HumText>
                  )}
                </View>
              </View>
              <HumText type="body" mono color={colors.textPrimary}>
                {person.duration}
              </HumText>
            </View>
          ))}
        </View>
      )}

      {strip.myTimer.canLog ? (
        <View style={[styles.timeActions, { borderTopColor: colors.hairline }]}>
          {strip.myTimer.canStart ? (
            startInBar ? null : (
              <Press
                label={t("mobile.work-orders.HoldSection.PhoneTimeStrip.label")}
                onPress={startGuarded ? undefined : onStartTimer}
                style={[
                  styles.actionBtn,
                  {
                    backgroundColor: secondary.backgroundColor,
                    borderColor: secondary.borderColor,
                    borderWidth: secondary.borderWidth,
                    opacity: startGuarded ? 0.5 : 1,
                  },
                ]}
              >
                <Icon name="timer" size={16} color={secondary.color} />
                <HumText
                  type="body"
                  color={secondary.color}
                  style={styles.bold}
                >
                  {t("mobile.work-orders.HoldSection.PhoneTimeStrip.10")}
                </HumText>
              </Press>
            )
          ) : strip.myTimer.canStop ? (
            <Press
              label={t("mobile.work-orders.HoldSection.PhoneTimeStrip.label.2")}
              onPress={onStopTimer}
              style={[styles.actionBtn, secondaryStyle]}
            >
              <Icon name="pause" size={16} color={secondary.color} />
              <HumText type="body" color={secondary.color} style={styles.bold}>
                {t("mobile.work-orders.HoldSection.PhoneTimeStrip.11")}
              </HumText>
            </Press>
          ) : null}
          <Press
            label={t("mobile.work-orders.HoldSection.PhoneTimeStrip.label.3")}
            onPress={onAddTime}
            style={[styles.actionBtn, secondaryStyle]}
          >
            <HumText type="body" color={secondary.color}>
              {t("mobile.work-orders.HoldSection.PhoneTimeStrip.12")}
            </HumText>
          </Press>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Put on hold modal sheet (#144-23 / #145-15).
 * Requires a reason, optional note, names running timers that stop,
 * preserves selections on failure with Retry, and works offline.
 */
export function PutOnHoldSheet({
  order,
  siteName,
  reasons,
  timersWarning,
  error,
  onSubmit,
  onClose,
}: {
  order: WorkOrder;
  siteName: string;
  reasons: readonly HoldReason[];
  timersWarning: string | null;
  error: string | null;
  onSubmit: (reasonKey: string, note: string | null) => void;
  onClose: () => void;
}) {
  const { colors, reduceMotion, look } = useShell();
  const next = look === "next";
  const bottomInset = useBottomInset();
  const scroll = useRef<ScrollViewInstance>(null);
  const [reasonKey, setReasonKey] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);

  useBack(onClose);

  const confirm = () => {
    if (!reasonKey) {
      setReasonError(
        t("mobile.work-orders.HoldSection.PutOnHoldSheet.confirm"),
      );
      // The error is above the reasons, which may have scrolled away.
      if (next) scroll.current?.scrollTo({ y: 0, animated: !reduceMotion });
      return;
    }
    if (holdNoteProblem(note)) {
      setNoteError(
        t("mobile.work-orders.HoldSection.PutOnHoldSheet.confirm.2"),
      );
      return;
    }
    setReasonError(null);
    setNoteError(null);
    onSubmit(reasonKey, note.trim() ? note.trim() : null);
  };
  const intro = t("mobile.work-orders.HoldSection.PutOnHoldSheet.2", {
    workOrderStatusLabels: workOrderStatusLabels[order.status],
  });
  const site = t("mobile.work-orders.HoldSection.PutOnHoldSheet.4", {
    siteName,
  });
  const choose = (key: string) => {
    setReasonKey(key);
    setReasonError(null);
  };
  const typeNote = (v: string) => {
    setNote(v);
    if (noteError) setNoteError(null);
  };
  const save = (
    <PrimaryButton
      label={t("mobile.work-orders.HoldSection.PutOnHoldSheet.label.4")}
      onPress={confirm}
    />
  );

  return (
    <Modal
      visible
      transparent
      animationType={reduceMotion ? "none" : "slide"}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.sheetBackdrop}
      >
        <View
          style={[
            styles.sheetCard,
            {
              backgroundColor: colors.surface,
              paddingBottom: bottomInset + spacing.md,
            },
            next && styles.nextSheet,
          ]}
        >
          <SheetHeader
            title={t("mobile.work-orders.HoldSection.PutOnHoldSheet", {
              codeOf: codeOf(order),
            })}
            cancel={t("mobile.work-orders.HoldSection.PutOnHoldSheet.label")}
            onClose={onClose}
          />

          <ScrollView
            ref={scroll}
            style={styles.sheetScroll}
            contentContainerStyle={[
              styles.sheetContent,
              next && styles.nextContent,
            ]}
            keyboardShouldPersistTaps="handled"
          >
            {next ? (
              <HoldFields
                intro={intro}
                reasons={reasons}
                reasonKey={reasonKey}
                reasonError={reasonError}
                site={site}
                onChoose={choose}
              >
                <StepInput
                  label={t("mobile.work-orders.HoldSection.PutOnHoldSheet.5")}
                  value={note}
                  onChange={typeNote}
                  multiline
                  placeholder={t(
                    "mobile.work-orders.HoldSection.PutOnHoldSheet.placeholder",
                  )}
                  error={noteError}
                />
              </HoldFields>
            ) : (
              <>
                <HumText type="body" color={colors.textSecondary}>
                  {intro}
                </HumText>

                {timersWarning ? (
                  <View
                    style={[
                      styles.warningBox,
                      { backgroundColor: colors.amberBg },
                    ]}
                  >
                    <Icon name="timer" size={16} color={colors.amberText} />
                    <HumText
                      type="body"
                      color={colors.amberText}
                      style={styles.flex}
                    >
                      {timersWarning}
                    </HumText>
                  </View>
                ) : null}

                <HumText type="meta" color={colors.textSecondary}>
                  {t("mobile.work-orders.HoldSection.PutOnHoldSheet.3")}
                </HumText>

                <View style={styles.reasonOptions}>
                  {reasons.map((r) => {
                    const selected = reasonKey === r.key;
                    return (
                      <Press
                        key={r.key}
                        label={r.name}
                        role="radio"
                        state={{ selected }}
                        onPress={() => choose(r.key)}
                        style={[
                          styles.reasonOption,
                          {
                            borderColor: selected
                              ? colors.textPrimary
                              : colors.controlLine,
                            backgroundColor: selected
                              ? colors.surfaceSubtle
                              : colors.surfaceElevated,
                          },
                        ]}
                      >
                        <Icon
                          name={holdReasonIconOf(r)}
                          size={18}
                          color={
                            selected ? colors.textPrimary : colors.textSecondary
                          }
                        />
                        <HumText
                          type="body"
                          color={colors.textPrimary}
                          style={styles.flex}
                        >
                          {r.name}
                        </HumText>
                        {selected ? (
                          <Icon
                            name="check"
                            size={16}
                            color={colors.textPrimary}
                          />
                        ) : null}
                      </Press>
                    );
                  })}
                </View>

                {reasonError ? (
                  <HumText type="meta" color={colors.redlineText}>
                    {reasonError}
                  </HumText>
                ) : null}

                <HumText type="meta" color={colors.textSecondary}>
                  {site}
                </HumText>

                <Input
                  label={t("mobile.work-orders.HoldSection.PutOnHoldSheet.5")}
                  value={note}
                  onChange={typeNote}
                  multiline
                  placeholder={t(
                    "mobile.work-orders.HoldSection.PutOnHoldSheet.placeholder",
                  )}
                  error={noteError}
                />

                {error ? (
                  <View
                    style={[
                      styles.errorBox,
                      { backgroundColor: colors.redlineBg },
                    ]}
                  >
                    <HumText
                      type="body"
                      color={colors.redlineText}
                      style={styles.flex}
                    >
                      {error}
                    </HumText>
                    {reasonKey ? (
                      <TextButton
                        label={t(
                          "mobile.work-orders.HoldSection.PutOnHoldSheet.label.2",
                        )}
                        onPress={confirm}
                      />
                    ) : null}
                  </View>
                ) : null}
              </>
            )}
          </ScrollView>

          {next ? (
            <HoldFooter
              timers={timersWarning}
              error={error}
              onRetry={reasonKey ? confirm : undefined}
            >
              {save}
            </HoldFooter>
          ) : (
            <View style={styles.sheetFooter}>{save}</View>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const standardTimeIcons = new Map<string, IconName>([
  [NORMAL_CATEGORY, "clock"],
  ["overtime", "timer"],
  ["travel", "pin"],
]);

export function TimeCategoryField({
  categories,
  selected,
  current,
  onChoose,
}: {
  categories: readonly TimeCategory[];
  selected: string;
  current?: string;
  onChoose: (key: string) => void;
}) {
  const { colors, fontScale, platform, scheme, look } = useShell();
  const next = look === "next";
  const width = useSafeWidth();
  const [expanded, setExpanded] = useState(false);
  const label = t("mobile.work-orders.time.category");
  const more = t("mobile.work-orders.time.moreCategories");
  const seg = segmentedLook(colors, scheme, platform, look);
  const stacked = fontScale >= largeTextScale || width < 320;
  const standard = [...standardTimeIcons.keys()].flatMap((key) =>
    categories.filter((category) => category.key === key),
  );
  const extra = categories.filter(({ key }) => !standardTimeIcons.has(key));
  const chosenExtra = extra.find(({ key }) => key === selected);
  const caption = ({ name, multiplier }: TimeCategory) =>
    Number(multiplier) === 1
      ? name
      : t("mobile.work-orders.time.categoryMultiplier", { name, multiplier });

  const option = (category: TimeCategory, index: number, segment: boolean) => {
    const chosen = selected === category.key;
    const isCurrent = current === category.key;
    const color = chosen ? colors.textPrimary : colors.textSecondary;
    return (
      <Press
        key={category.key}
        label={
          isCurrent
            ? t("mobile.cost.time.currentOption", {
                category: caption(category),
              })
            : caption(category)
        }
        role="radio"
        state={{ checked: chosen, disabled: isCurrent }}
        onPress={isCurrent ? undefined : () => onChoose(category.key)}
        style={[
          styles.categoryOption,
          segment
            ? {
                flex: stacked ? undefined : 1,
                justifyContent: stacked ? "flex-start" : "center",
                minHeight: seg.minHeight,
                borderRadius: seg.segmentRadius,
                backgroundColor: chosen ? seg.chosenColor : undefined,
                boxShadow: chosen ? seg.chosenShadow : undefined,
              }
            : {
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: colors.controlLine,
                backgroundColor: chosen
                  ? colors.surfaceSubtle
                  : colors.surfaceElevated,
              },
          segment && seg.material && index > 0
            ? stacked
              ? { borderTopWidth: 1, borderTopColor: seg.borderColor }
              : { borderLeftWidth: 1, borderLeftColor: seg.borderColor }
            : null,
        ]}
      >
        {chosen && segment && seg.material ? (
          <Icon name="check" size={16} color={color} />
        ) : null}
        <Icon
          name={standardTimeIcons.get(category.key) ?? "clock"}
          size={16}
          color={color}
        />
        <HumText
          type="meta"
          text={
            next
              ? nextPhoneType[platform][chosen ? "status" : "rowMeta"]
              : undefined
          }
          color={color}
          style={[
            styles.categoryText,
            next && chosen ? styles.bold : undefined,
          ]}
        >
          {isCurrent
            ? t("mobile.cost.time.currentOption", {
                category: caption(category),
              })
            : caption(category)}
        </HumText>
        {chosen && !segment ? (
          <Icon name="check" size={16} color={color} />
        ) : null}
      </Press>
    );
  };

  return (
    <View style={styles.fieldGroup}>
      <HumText type="meta" color={colors.textSecondary}>
        {label}
      </HumText>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={spokenText(label)}
        style={[
          styles.categoryTrack,
          {
            flexDirection: stacked ? "column" : "row",
            padding: seg.padding,
            borderRadius:
              stacked && seg.material ? radius.md : seg.borderRadius,
            borderWidth: seg.borderWidth,
            borderColor: seg.borderColor,
            backgroundColor: seg.trackColor,
          },
        ]}
      >
        {standard.map((category, index) => option(category, index, true))}
      </View>
      {extra.length ? (
        <>
          <Press
            label={chosenExtra ? `${more}. ${caption(chosenExtra)}` : more}
            state={{ expanded }}
            onPress={() => setExpanded(!expanded)}
            style={[styles.categoryOption, next && styles.nextMore]}
          >
            {chosenExtra ? (
              <Icon name="clock" size={16} color={colors.textPrimary} />
            ) : null}
            <HumText type="body" color={colors.textPrimary} style={styles.flex}>
              {chosenExtra ? caption(chosenExtra) : more}
            </HumText>
            <Icon name="chevron-down" size={16} color={colors.textSecondary} />
          </Press>
          {expanded && next ? (
            <ChoiceCard label={more}>
              {extra.map((category) => {
                const isCurrent = current === category.key;
                return (
                  <ChoiceRow
                    key={category.key}
                    label={
                      isCurrent
                        ? t("mobile.cost.time.currentOption", {
                            category: caption(category),
                          })
                        : caption(category)
                    }
                    chosen={selected === category.key}
                    onPress={
                      isCurrent ? undefined : () => onChoose(category.key)
                    }
                  />
                );
              })}
            </ChoiceCard>
          ) : expanded ? (
            <View
              accessibilityRole="radiogroup"
              accessibilityLabel={spokenText(more)}
              style={styles.fieldGroup}
            >
              {extra.map((category, index) => option(category, index, false))}
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

function TimeEntrySheet({
  title,
  saveLabel,
  categories,
  onSubmit,
  onClose,
  children,
  manual = false,
  disabled = false,
}: {
  title: string;
  saveLabel: string;
  categories: readonly TimeCategory[];
  onSubmit: (category: string) => void;
  onClose: () => void;
  children: ReactNode;
  manual?: boolean;
  disabled?: boolean;
}) {
  const { colors, fontScale, platform, reduceMotion, look } = useShell();
  const next = look === "next";
  const [category, setCategory] = useState(NORMAL_CATEGORY);
  const live = liveTimeCategories(categories);
  const selected = live.some(({ key }) => key === category)
    ? category
    : NORMAL_CATEGORY;

  useBack(onClose);

  return (
    <Modal
      visible
      transparent
      animationType={reduceMotion ? "none" : "slide"}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={platform === "ios" ? "padding" : undefined}
        style={styles.sheetBackdrop}
      >
        <View
          accessibilityViewIsModal
          style={[
            styles.sheetCard,
            {
              backgroundColor: colors.surface,
              height:
                fontScale >= largeTextScale ? "88%" : manual ? "72%" : "52%",
            },
            next && styles.nextSheet,
          ]}
        >
          <SheetHeader
            title={title}
            cancel={t("mobile.work-orders.HoldSection.ManualTimeSheet.label")}
            onClose={onClose}
          />
          <PinnedBarScope
            style={next ? styles.nextTimeBody : styles.timeSheetBody}
            bar={
              <PinnedActionBar background={colors.surface}>
                <PrimaryButton
                  label={saveLabel}
                  disabled={disabled}
                  onPress={() => onSubmit(selected)}
                />
              </PinnedActionBar>
            }
          >
            {(clearance) => (
              <ScrollView
                contentContainerStyle={[
                  styles.sheetContent,
                  next ? styles.nextTimeContent : styles.timeSheetContent,
                  clearance === null ? null : { paddingBottom: clearance },
                ]}
                keyboardShouldPersistTaps="handled"
              >
                {children}
                <TimeCategoryField
                  categories={live}
                  selected={selected}
                  onChoose={setCategory}
                />
              </ScrollView>
            )}
          </PinnedBarScope>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Add-only manual time sheet on phone (works offline). */
export function ManualTimeSheet({
  order,
  categories,
  onSubmit,
  onClose,
}: {
  order: WorkOrder;
  categories: readonly TimeCategory[];
  onSubmit: (
    startedAt: string,
    endedAt: string,
    duration: string,
    category: string,
  ) => void;
  onClose: () => void;
}) {
  const { colors, fontScale, look } = useShell();
  const [hours, setHours] = useState("0");
  const [minutes, setMinutes] = useState("30");
  const [error, setError] = useState<string | null>(null);

  const confirm = (category: string) => {
    const parsed = parsePhoneManualTime(
      hours,
      minutes,
      new Date().toISOString(),
    );
    if (!parsed) {
      setError(t("mobile.work-orders.HoldSection.ManualTimeSheet.confirm"));
      return;
    }
    setError(null);
    onSubmit(parsed.started_at, parsed.ended_at, parsed.duration, category);
  };

  if (look === "next") {
    const total = minutesOf(hours, minutes);
    const tooLong = total === null || total * 60_000 > MAX_TIME_ENTRY_MS;
    const wrong = tooLong || !!error;
    const amount = total === null ? "–" : formatPhoneDuration(total * 60_000);
    return (
      <TimeEntrySheet
        manual
        title={t("mobile.work-orders.HoldSection.ManualTimeSheet", {
          codeOf: codeOf(order),
        })}
        saveLabel={
          tooLong || total === 0
            ? t("mobile.work-orders.HoldSection.ManualTimeSheet.label.2")
            : t("mobile.next.steps.addAmount", { amount })
        }
        categories={categories}
        onSubmit={confirm}
        onClose={onClose}
      >
        <TimeTotal total={amount} wrong={wrong} />
        <View
          style={[
            styles.nextManual,
            fontScale >= largeTextScale && { flexDirection: "column" },
          ]}
        >
          {(
            [
              [
                t("mobile.work-orders.HoldSection.ManualTimeSheet.3"),
                hours,
                setHours,
              ],
              [
                t("mobile.work-orders.HoldSection.ManualTimeSheet.4"),
                minutes,
                setMinutes,
              ],
            ] as const
          ).map(([label, value, set]) => (
            <View key={label} style={fontScale < largeTextScale && styles.flex}>
              <EntryField
                label={label}
                unit={label}
                value={value}
                onChange={(text) => {
                  set(text);
                  setError(null);
                }}
                keyboard="number-pad"
                invalid={wrong}
              />
            </View>
          ))}
        </View>
        {/* Said from the start, so a wrong range turns red without a jump. */}
        <StepNote
          icon={wrong ? "alert" : "info"}
          color={wrong ? colors.redlineText : undefined}
        >
          {t("mobile.work-orders.HoldSection.ManualTimeSheet.confirm")}
        </StepNote>
        <StepNote>
          {t("mobile.work-orders.HoldSection.ManualTimeSheet.2")}
        </StepNote>
      </TimeEntrySheet>
    );
  }

  return (
    <TimeEntrySheet
      manual
      title={t("mobile.work-orders.HoldSection.ManualTimeSheet", {
        codeOf: codeOf(order),
      })}
      saveLabel={t("mobile.work-orders.HoldSection.ManualTimeSheet.label.2")}
      categories={categories}
      onSubmit={confirm}
      onClose={onClose}
    >
      <HumText type="body" color={colors.textSecondary}>
        {t("mobile.work-orders.HoldSection.ManualTimeSheet.2")}
      </HumText>
      <View style={styles.manualRow}>
        <View style={styles.flex}>
          <Input
            label={t("mobile.work-orders.HoldSection.ManualTimeSheet.3")}
            value={hours}
            onChange={(v) => {
              setHours(v);
              if (error) setError(null);
            }}
            keyboard="number-pad"
            invalid={!!error}
          />
        </View>
        <View style={styles.flex}>
          <Input
            label={t("mobile.work-orders.HoldSection.ManualTimeSheet.4")}
            value={minutes}
            onChange={(v) => {
              setMinutes(v);
              if (error) setError(null);
            }}
            keyboard="number-pad"
            invalid={!!error}
          />
        </View>
      </View>
      {/* One error for the pair: it is about the total, not either field. */}
      {error ? (
        <HumText type="body" color={colors.redlineText}>
          {error}
        </HumText>
      ) : null}
    </TimeEntrySheet>
  );
}

export function StopTimerSheet({
  startedAt,
  canStop,
  categories,
  onSubmit,
  onClose,
}: {
  startedAt: string;
  canStop: boolean;
  categories: readonly TimeCategory[];
  onSubmit: (category: string) => void;
  onClose: () => void;
}) {
  const { colors, look } = useShell();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!canStop) return;
    const tick = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(tick);
  }, [canStop]);

  const seconds = Math.max(
    0,
    Math.floor((now - Date.parse(startedAt)) / 1_000),
  );
  const elapsed = [
    Math.floor(seconds / 3600),
    String(Math.floor(seconds / 60) % 60).padStart(2, "0"),
    String(seconds % 60).padStart(2, "0"),
  ].join(":");

  return (
    <TimeEntrySheet
      title={t("mobile.work-orders.time.stopTimer")}
      saveLabel={t("mobile.work-orders.time.stopAndSave")}
      categories={categories}
      disabled={!canStop}
      onSubmit={onSubmit}
      onClose={onClose}
    >
      {canStop && look === "next" ? (
        <TimeTotal total={elapsed} wrong={false} />
      ) : canStop ? (
        <View style={styles.elapsed}>
          <Icon name="timer" size={20} color={colors.textPrimary} />
          <HumText type="title-page" mono color={colors.textPrimary}>
            {elapsed}
          </HumText>
        </View>
      ) : (
        <HumText
          type="body"
          color={colors.textSecondary}
          accessibilityLiveRegion="polite"
        >
          {t("mobile.work-orders.time.timerChanged")}
        </HumText>
      )}
    </TimeEntrySheet>
  );
}

/** 10-second Undo banner shown on phone after putting a work order on hold. */
export function PhoneHoldUndoBar({
  text,
  undoLabel = t("mobile.work-orders.HoldSection.PhoneHoldUndoBar.label"),
  onUndo,
  onDismiss,
}: {
  text: string;
  /** What the button says aloud, when the bar undoes something else. */
  undoLabel?: string;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  const { colors, look } = useShell();
  const target = [styles.undoAction, look === "next" && styles.nextUndoAction];
  return (
    <View
      style={[
        styles.undoBar,
        {
          backgroundColor: colors.inverseBg,
          borderColor: colors.hairline,
        },
      ]}
      accessibilityLiveRegion="polite"
    >
      <HumText type="body" color={colors.textOnFill} style={styles.flex}>
        {text}
      </HumText>
      <Press label={undoLabel} onPress={onUndo} style={target}>
        <HumText type="body" color={colors.textOnFill} style={styles.bold}>
          {t("mobile.work-orders.HoldSection.PhoneHoldUndoBar")}
        </HumText>
      </Press>
      <Press
        label={t("mobile.work-orders.HoldSection.PhoneHoldUndoBar.label.2")}
        onPress={onDismiss}
        style={target}
      >
        <Icon name="close" size={16} color={colors.textOnFill} />
      </Press>
    </View>
  );
}

const styles = StyleSheet.create({
  holdCard: {
    borderRadius: radius.sheet,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.sm,
  },
  holdHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  durationWrap: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
  },
  reasonRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  iconLane: {
    width: 24,
    alignItems: "center",
    paddingTop: 2,
  },
  reasonBody: {
    flex: 1,
    gap: 4,
  },
  noteText: {
    marginTop: 4,
  },
  readinessLine: {
    borderTopWidth: 1,
    paddingTop: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  timeCard: {
    borderRadius: radius.sheet,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.sm,
  },
  timeHeader: {
    gap: 4,
  },
  timeTitleRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  stoppedBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  personList: {
    gap: 0,
  },
  personRow: {
    borderTopWidth: 1,
    paddingVertical: spacing.sm,
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  personLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  timeActions: {
    borderTopWidth: 1,
    paddingTop: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  runningLine: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.unit,
    marginTop: 2,
  },
  actionBtn: {
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  sheetBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0, 0, 0, 0.4)",
  },
  sheetCard: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    maxHeight: "88%",
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  sheetScroll: {
    flexGrow: 0,
  },
  sheetContent: {
    gap: spacing.sm,
    paddingBottom: spacing.md,
  },
  warningBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
  },
  reasonOptions: {
    gap: spacing.sm,
  },
  reasonOption: {
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  fieldGroup: {
    gap: 6,
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
  },
  sheetFooter: {
    paddingTop: spacing.sm,
  },
  timeSheetBody: { marginHorizontal: -spacing.md },
  timeSheetContent: { paddingHorizontal: spacing.md },
  categoryTrack: { overflow: "hidden" },
  categoryOption: {
    minHeight: 48,
    padding: spacing.unit,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
  },
  categoryText: { flexShrink: 1 },
  nextSheet: {
    borderTopLeftRadius: nextPhoneSizes.panel.radius,
    borderTopRightRadius: nextPhoneSizes.panel.radius,
    paddingHorizontal: spacing.lg,
  },
  nextContent: { gap: spacing.md, paddingBottom: spacing.lg },
  nextTimeBody: { marginHorizontal: -spacing.lg },
  nextTimeContent: { paddingHorizontal: spacing.lg, gap: spacing.md },
  nextManual: { flexDirection: "row", gap: spacing.md },
  nextMore: { gap: spacing.sm },
  nextUndoAction: { minHeight: 48, minWidth: 48 },
  elapsed: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  manualRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  undoBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  undoAction: {
    minHeight: 44,
    minWidth: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  bold: {
    fontWeight: "600",
  },
  flex: {
    flex: 1,
  },
});
