import { t } from "@hum/i18n/mobile";
import {
  type HoldReason,
  holdNoteProblem,
  liveTimeCategories,
  MAX_TIME_ENTRY_MS,
  NORMAL_CATEGORY,
  spokenText,
  type TimeCategory,
  type WorkOrder,
  workOrderStatusLabels,
} from "@hum/session";
import { phoneSizes, phoneType, radius, spacing } from "@hum/tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from "react-native";
import { PrimaryButton } from "../auth/ui";
import { segmentedLook } from "../primitives";
import { useBack } from "../shell/back-handler.ts";
import { SheetScrollView } from "../shell/DetentSheet";
import { useSafeWidth } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { PinnedActionBar, PinnedBarScope } from "../shell/pinned-bar";
import { SheetCard, SheetScrim, useSheetMotion } from "../shell/sheet-motion";
import { HumText, Press, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { useLeaveForm } from "../sites/leave-form.ts";
import { SheetHeader } from "../sites/ui";
import { HoldFields, HoldFooter, HoldPanel, TimeTotal } from "./HoldPanel";
import {
  formatPhoneDuration,
  type PhoneHoldPanelView,
  parsePhoneManualTime,
} from "./hold-model.ts";
import { codeOf } from "./model.ts";
import {
  ChoiceCard,
  ChoiceRow,
  EntryField,
  FieldLabel,
  StepInput,
  StepNote,
} from "./step-blocks";
import { minutesOf } from "./step-model.ts";

/**
 * Approved phone Hold panel (PHONE STANDARD · WO-1039).
 * Inset group showing On hold pill + hold icon, right-aligned mono duration,
 * reason icon + reason + who/when, optional inset note, and unmet readiness.
 */
export function PhoneHoldPanel({ panel }: { panel: PhoneHoldPanelView }) {
  const label = t(
    "mobile.work-orders.HoldSection.PhoneHoldPanel.accessibilityLabel",
    {
      reason: panel.reason,
      duration: panel.duration,
      heldByAt: panel.heldByAt,
    },
  );
  return <HoldPanel panel={panel} label={spokenText(label)} />;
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
  const { colors, reduceMotion } = useShell();
  const motion = useSheetMotion();
  const scroll = useRef<ScrollViewInstance>(null);
  const [reasonKey, setReasonKey] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);

  const leaveForm = useLeaveForm(reasonKey !== null || note !== "", null);
  const close = () => leaveForm(() => motion.leave(onClose));
  useBack(close);

  const confirm = () => {
    if (!reasonKey) {
      setReasonError(
        t("mobile.work-orders.HoldSection.PutOnHoldSheet.confirm"),
      );
      // The error is above the reasons, which may have scrolled away.
      scroll.current?.scrollTo({ y: 0, animated: !reduceMotion });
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
    <Modal visible transparent {...motion.modal} onRequestClose={close}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.sheetBackdrop}
      >
        <SheetScrim motion={motion} />
        <SheetCard
          motion={motion}
          style={[styles.sheetCard, { backgroundColor: colors.canvas }]}
        >
          <SheetHeader
            title={t("mobile.work-orders.HoldSection.PutOnHoldSheet", {
              codeOf: codeOf(order),
            })}
            cancel={t("mobile.work-orders.HoldSection.PutOnHoldSheet.label")}
            onClose={close}
          />

          <SheetScrollView
            ref={scroll}
            style={styles.sheetScroll}
            contentContainerStyle={[styles.sheetContent, styles.content]}
            keyboardShouldPersistTaps="handled"
          >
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
          </SheetScrollView>

          <HoldFooter
            timers={timersWarning}
            error={error}
            onRetry={reasonKey ? confirm : undefined}
          >
            {save}
          </HoldFooter>
        </SheetCard>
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
  const { colors, fontScale, platform } = useShell();
  const width = useSafeWidth();
  const [expanded, setExpanded] = useState(false);
  const label = t("mobile.work-orders.time.category");
  const more = t("mobile.work-orders.time.moreCategories");
  const seg = segmentedLook(colors, platform);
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

  const option = (category: TimeCategory, segment: boolean) => {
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
                borderWidth: seg.borderWidth,
                borderColor: chosen ? seg.chosenLine : "transparent",
                borderRadius: seg.segmentRadius,
                backgroundColor: chosen ? seg.chosenColor : undefined,
              }
            : {
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: colors.controlLine,
                backgroundColor: chosen
                  ? colors.surfaceSubtle
                  : colors.surfaceElevated,
              },
        ]}
      >
        <Icon
          name={standardTimeIcons.get(category.key) ?? "clock"}
          size={16}
          color={color}
        />
        <HumText
          type="meta"
          text={phoneType[platform][chosen ? "status" : "rowMeta"]}
          color={color}
          style={[styles.categoryText, chosen ? styles.bold : undefined]}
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
      <FieldLabel>{label}</FieldLabel>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={spokenText(label)}
        style={[
          styles.categoryTrack,
          {
            flexDirection: stacked ? "column" : "row",
            padding: seg.padding,
            borderWidth: seg.borderWidth,
            borderColor: seg.trackLine,
            borderRadius: seg.borderRadius,
            backgroundColor: seg.trackColor,
          },
        ]}
      >
        {standard.map((category) => option(category, true))}
      </View>
      {extra.length ? (
        <>
          <Press
            label={chosenExtra ? `${more}. ${caption(chosenExtra)}` : more}
            state={{ expanded }}
            onPress={() => setExpanded(!expanded)}
            style={[styles.categoryOption, styles.more]}
          >
            {chosenExtra ? (
              <Icon name="clock" size={16} color={colors.textPrimary} />
            ) : null}
            <HumText type="body" color={colors.textPrimary} style={styles.flex}>
              {chosenExtra ? caption(chosenExtra) : more}
            </HumText>
            <Icon name="chevron-down" size={16} color={colors.textSecondary} />
          </Press>
          {expanded ? (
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
  changed = false,
  disabled = false,
}: {
  title: string;
  saveLabel: string;
  categories: readonly TimeCategory[];
  onSubmit: (category: string) => void;
  onClose: () => void;
  children: ReactNode;
  manual?: boolean;
  /** Something was typed in `children`. */
  changed?: boolean;
  disabled?: boolean;
}) {
  const { colors, fontScale, platform } = useShell();
  const motion = useSheetMotion();
  const [category, setCategory] = useState(NORMAL_CATEGORY);
  const live = liveTimeCategories(categories);
  const selected = live.some(({ key }) => key === category)
    ? category
    : NORMAL_CATEGORY;

  const leaveForm = useLeaveForm(changed || selected !== NORMAL_CATEGORY, null);
  const close = () => leaveForm(() => motion.leave(onClose));
  useBack(close);

  return (
    <Modal visible transparent {...motion.modal} onRequestClose={close}>
      <KeyboardAvoidingView
        behavior={platform === "ios" ? "padding" : undefined}
        style={styles.sheetBackdrop}
      >
        <SheetScrim motion={motion} />
        <SheetCard
          motion={motion}
          style={[
            styles.sheetCard,
            {
              backgroundColor: colors.canvas,
              height:
                fontScale >= largeTextScale ? "88%" : manual ? "72%" : "52%",
            },
          ]}
        >
          <SheetHeader
            title={title}
            cancel={t("mobile.work-orders.HoldSection.ManualTimeSheet.label")}
            onClose={close}
          />
          <PinnedBarScope
            style={styles.timeBody}
            bar={
              <PinnedActionBar>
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
                  styles.timeContent,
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
        </SheetCard>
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
  const { colors, fontScale } = useShell();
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
          : t("mobile.work-orders.steps.addAmount", { amount })
      }
      categories={categories}
      onSubmit={confirm}
      onClose={onClose}
      changed={hours !== "0" || minutes !== "30"}
    >
      <TimeTotal total={amount} wrong={wrong} />
      <View
        style={[
          styles.manual,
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
  const { colors } = useShell();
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
      {canStop ? (
        <TimeTotal total={elapsed} wrong={false} />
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
  const { colors } = useShell();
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
      <Press label={undoLabel} onPress={onUndo} style={styles.undoAction}>
        <HumText type="body" color={colors.textOnFill} style={styles.bold}>
          {t("mobile.work-orders.HoldSection.PhoneHoldUndoBar")}
        </HumText>
      </Press>
      <Press
        label={t("mobile.work-orders.HoldSection.PhoneHoldUndoBar.label.2")}
        onPress={onDismiss}
        style={styles.undoAction}
      >
        <Icon name="close" size={16} color={colors.textOnFill} />
      </Press>
    </View>
  );
}

const styles = StyleSheet.create({
  sheetBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
  },
  sheetCard: {
    maxHeight: "88%",
    paddingTop: spacing.md,
    borderTopLeftRadius: phoneSizes.panel.radius,
    borderTopRightRadius: phoneSizes.panel.radius,
    paddingHorizontal: spacing.lg,
  },
  sheetScroll: {
    flexGrow: 0,
  },
  sheetContent: {
    gap: spacing.sm,
    paddingBottom: spacing.md,
  },
  fieldGroup: {
    gap: 6,
  },
  categoryTrack: { overflow: "hidden" },
  categoryOption: {
    minHeight: 48,
    padding: spacing.unit,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
  },
  categoryText: { flexShrink: 1 },
  content: { gap: spacing.md, paddingBottom: spacing.lg },
  timeBody: { marginHorizontal: -spacing.lg },
  timeContent: { paddingHorizontal: spacing.lg, gap: spacing.md },
  manual: { flexDirection: "row", gap: spacing.md },
  more: { gap: spacing.sm },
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
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
    minHeight: 48,
    minWidth: 48,
  },
  bold: {
    fontWeight: "600",
  },
  flex: {
    flex: 1,
  },
});
