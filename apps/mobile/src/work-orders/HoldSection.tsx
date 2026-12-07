import {
  type HoldReason,
  holdNoteProblem,
  type WorkOrder,
  workOrderStatusLabels,
} from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { PrimaryButton, TextButton } from "../auth/ui";
import { useBack } from "../shell/back-handler.ts";
import { useBottomInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";
import {
  type PhoneHoldPanelView,
  type PhoneTimeStripView,
  parsePhoneManualTime,
  phoneHoldReasonIcon,
} from "./hold-model.ts";
import { codeOf } from "./model.ts";

/**
 * Approved phone Hold panel (PHONE STANDARD · WO-1039).
 * Inset group showing On hold pill + hold icon, right-aligned mono duration,
 * reason icon + reason + who/when, optional inset note, and unmet readiness.
 */
export function PhoneHoldPanel({ panel }: { panel: PhoneHoldPanelView }) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.holdCard,
        {
          backgroundColor: colors.surfaceElevated,
          borderColor: colors.hairline,
        },
      ]}
      accessibilityRole="summary"
      accessibilityLabel={`On hold: ${panel.reason}, ${panel.duration}, ${panel.heldByAt}`}
    >
      <View style={styles.holdHead}>
        <View style={[styles.amberPill, { backgroundColor: colors.amberBg }]}>
          <Icon name="hold" size={14} color={colors.amberText} />
          <HumText
            type="meta"
            color={colors.amberText}
            lines={{ normal: 1, large: "wrap" }}
          >
            On hold
          </HumText>
        </View>
        <View style={styles.durationWrap}>
          <HumText
            type="meta"
            color={colors.textSecondary}
            lines={{ normal: 1, large: "wrap" }}
          >
            Time on hold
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
            {panel.pending ? " · Saved on device" : ""}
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
  onStartTimer,
  onStopTimer,
  onAddTime,
}: {
  strip: PhoneTimeStripView;
  startGuarded: boolean;
  onStartTimer: () => void;
  onStopTimer: () => void;
  onAddTime: () => void;
}) {
  const { colors } = useShell();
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
            Time worked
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
              Timers stopped
            </HumText>
          ) : null}
        </View>
        {strip.heldText ? (
          <HumText type="meta" color={colors.textSecondary}>
            On hold{" "}
            <HumText type="meta" mono color={colors.textSecondary}>
              {strip.heldText}
            </HumText>{" "}
            · counted separately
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
          No time logged yet.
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
                    {person.isViewer ? " (you)" : ""}
                  </HumText>
                  <HumText
                    type="meta"
                    color={
                      person.running
                        ? colors.focus
                        : person.whileOnHold
                          ? colors.amberText
                          : colors.textSecondary
                    }
                  >
                    {person.running ? "Running" : "Stopped"}
                    {person.whileOnHold ? " · Logged while on hold" : ""}
                  </HumText>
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
            <Press
              label="Start timer"
              onPress={startGuarded ? undefined : onStartTimer}
              style={[
                styles.actionBtn,
                {
                  backgroundColor: colors.ctaPrimaryBg,
                  opacity: startGuarded ? 0.5 : 1,
                },
              ]}
            >
              <Icon name="timer" size={16} color={colors.ctaPrimaryFg} />
              <HumText
                type="body"
                color={colors.ctaPrimaryFg}
                style={styles.bold}
              >
                Start timer
              </HumText>
            </Press>
          ) : strip.myTimer.canStop ? (
            <Press
              label="Stop timer"
              onPress={onStopTimer}
              style={[
                styles.actionBtn,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.hairlineStrong,
                  borderWidth: 1,
                },
              ]}
            >
              <Icon name="pause" size={16} color={colors.textPrimary} />
              <HumText
                type="body"
                color={colors.textPrimary}
                style={styles.bold}
              >
                Stop timer
              </HumText>
            </Press>
          ) : null}
          <Press
            label="Add time"
            onPress={onAddTime}
            style={[
              styles.actionBtn,
              {
                backgroundColor: colors.surface,
                borderColor: colors.hairlineStrong,
                borderWidth: 1,
              },
            ]}
          >
            <HumText type="body" color={colors.textPrimary}>
              Add time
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
  const { colors } = useShell();
  const bottomInset = useBottomInset();
  const [reasonKey, setReasonKey] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);

  useBack(onClose);

  const chosen = reasons.find((r) => r.key === reasonKey) ?? null;

  const confirm = () => {
    if (!reasonKey) {
      setReasonError("Choose a reason before putting this work order on hold.");
      return;
    }
    if (holdNoteProblem(note)) {
      setNoteError("Keep the note under 1,000 characters.");
      return;
    }
    setReasonError(null);
    setNoteError(null);
    onSubmit(reasonKey, note.trim() ? note.trim() : null);
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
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
          ]}
        >
          <View style={styles.sheetHeader}>
            <HumText type="title-section" color={colors.textPrimary}>
              {`Put ${codeOf(order)} on hold`}
            </HumText>
            <TextButton label="Cancel" onPress={onClose} />
          </View>

          <ScrollView
            style={styles.sheetScroll}
            contentContainerStyle={styles.sheetContent}
            keyboardShouldPersistTaps="handled"
          >
            <HumText type="body" color={colors.textSecondary}>
              {`Time on hold is counted separately. When you take this work order off hold, it returns to ${workOrderStatusLabels[order.status]}.`}
            </HumText>

            {timersWarning ? (
              <View
                style={[styles.warningBox, { backgroundColor: colors.amberBg }]}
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
              Why is the work stopping?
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
                    onPress={() => {
                      setReasonKey(r.key);
                      setReasonError(null);
                    }}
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
                      name={phoneHoldReasonIcon(r.key)}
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
                      <Icon name="check" size={16} color={colors.textPrimary} />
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
              {`An admin can change this list for ${siteName}.`}
            </HumText>

            <View style={styles.fieldGroup}>
              <HumText type="meta" color={colors.textSecondary}>
                Note (optional)
              </HumText>
              <TextInput
                value={note}
                onChangeText={(v) => {
                  setNote(v);
                  if (noteError) setNoteError(null);
                }}
                multiline
                placeholder="Supplier ETA, permit number, or context"
                placeholderTextColor={colors.textMuted}
                style={[
                  styles.noteInput,
                  {
                    color: colors.textPrimary,
                    borderColor: colors.controlLine,
                    backgroundColor: colors.surfaceElevated,
                  },
                ]}
              />
              {noteError ? (
                <HumText type="meta" color={colors.redlineText}>
                  {noteError}
                </HumText>
              ) : null}
            </View>

            {error ? (
              <View
                style={[styles.errorBox, { backgroundColor: colors.redlineBg }]}
              >
                <HumText
                  type="body"
                  color={colors.redlineText}
                  style={styles.flex}
                >
                  {error}
                </HumText>
                {reasonKey ? (
                  <TextButton label="Retry" onPress={confirm} />
                ) : null}
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.sheetFooter}>
            <PrimaryButton
              label={chosen ? `Put on hold · ${chosen.name}` : "Put on hold"}
              onPress={confirm}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Add-only manual time sheet on phone (works offline). */
export function ManualTimeSheet({
  order,
  onSubmit,
  onClose,
}: {
  order: WorkOrder;
  onSubmit: (startedAt: string, endedAt: string, duration: string) => void;
  onClose: () => void;
}) {
  const { colors } = useShell();
  const bottomInset = useBottomInset();
  const [hours, setHours] = useState("0");
  const [minutes, setMinutes] = useState("30");
  const [error, setError] = useState<string | null>(null);

  useBack(onClose);

  const confirm = () => {
    const parsed = parsePhoneManualTime(
      hours,
      minutes,
      new Date().toISOString(),
    );
    if (!parsed) {
      setError("Enter a duration between 1 minute and 24 hours.");
      return;
    }
    setError(null);
    onSubmit(parsed.started_at, parsed.ended_at, parsed.duration);
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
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
          ]}
        >
          <View style={styles.sheetHeader}>
            <HumText type="title-section" color={colors.textPrimary}>
              {`Add time to ${codeOf(order)}`}
            </HumText>
            <TextButton label="Cancel" onPress={onClose} />
          </View>

          <View style={styles.sheetContent}>
            <HumText type="body" color={colors.textSecondary}>
              Add a stretch of your own time worked. Saved on this phone first,
              then synced.
            </HumText>
            <View style={styles.manualRow}>
              <View style={styles.flex}>
                <HumText type="meta" color={colors.textSecondary}>
                  Hours
                </HumText>
                <TextInput
                  value={hours}
                  onChangeText={(v) => {
                    setHours(v);
                    if (error) setError(null);
                  }}
                  keyboardType="number-pad"
                  style={[
                    styles.numInput,
                    {
                      color: colors.textPrimary,
                      borderColor: colors.controlLine,
                      backgroundColor: colors.surfaceElevated,
                    },
                  ]}
                />
              </View>
              <View style={styles.flex}>
                <HumText type="meta" color={colors.textSecondary}>
                  Minutes
                </HumText>
                <TextInput
                  value={minutes}
                  onChangeText={(v) => {
                    setMinutes(v);
                    if (error) setError(null);
                  }}
                  keyboardType="number-pad"
                  style={[
                    styles.numInput,
                    {
                      color: colors.textPrimary,
                      borderColor: colors.controlLine,
                      backgroundColor: colors.surfaceElevated,
                    },
                  ]}
                />
              </View>
            </View>
            {error ? (
              <HumText type="meta" color={colors.redlineText}>
                {error}
              </HumText>
            ) : null}
          </View>

          <View style={styles.sheetFooter}>
            <PrimaryButton label="Add time" onPress={confirm} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** 10-second Undo banner shown on phone after putting a work order on hold. */
export function PhoneHoldUndoBar({
  text,
  onUndo,
  onDismiss,
}: {
  text: string;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.undoBar,
        {
          backgroundColor: colors.dock,
          borderColor: colors.hairline,
        },
      ]}
      accessibilityLiveRegion="polite"
    >
      <HumText type="body" color={colors.textOnHero} style={styles.flex}>
        {text}
      </HumText>
      <Press label="Undo hold" onPress={onUndo} style={styles.undoAction}>
        <HumText type="body" color={colors.ctaPrimaryBg} style={styles.bold}>
          Undo
        </HumText>
      </Press>
      <Press label="Dismiss" onPress={onDismiss} style={styles.undoAction}>
        <Icon name="close" size={16} color={colors.textOnHero} />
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
  amberPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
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
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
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
  noteInput: {
    minHeight: 76,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.sm,
    textAlignVertical: "top",
    fontSize: 15,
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
  manualRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  numInput: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    fontSize: 16,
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
