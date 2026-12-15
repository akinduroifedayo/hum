import { t } from "@hum/i18n/mobile";
import { spokenText } from "@hum/session";
import { radius, shadows, spacing } from "@hum/tokens";
import { type ReactNode, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  type ModalProps,
  Platform,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { SecondaryAction } from "../asset-types/ui";
import { PrimaryButton, TextButton } from "../auth/ui";
import { AndroidModalFrame, useBottomInset, useTopInset } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { useKeyboardShown } from "../shell/pinned-bar";
import { HumText, Press, useShell } from "../shell/ui";
import { draftCopy, preparingLine } from "./draft-week.ts";
import { type WeekBand, weekCopy } from "./week-lock.ts";

/** The full week tasks draw their own insets inside the Android modal window. */
export function WeekTaskModal({ children, ...props }: ModalProps) {
  const { colors, platform } = useShell();
  const android = platform === "android";
  return (
    <Modal
      {...props}
      statusBarTranslucent={android}
      navigationBarTranslucent={android}
    >
      {android ? (
        <AndroidModalFrame style={{ backgroundColor: colors.canvas }}>
          {children}
        </AndroidModalFrame>
      ) : (
        children
      )}
    </Modal>
  );
}

/** `Break-in` in a list: the redline status pill, 14px icon and word. */
export function BreakInPill() {
  const { colors } = useShell();
  return (
    <View style={[styles.pill, { backgroundColor: colors.redlineBg }]}>
      <Icon name="break-in" size={14} color={colors.redlineText} />
      {/* A status pill keeps its one word at every size. */}
      <HumText
        type="meta"
        color={colors.redlineText}
        lines={{ normal: 1, large: 1 }}
      >
        {weekCopy.breakInWord}
      </HumText>
    </View>
  );
}

/** A planner tile's Break-in line: the 16px icon and word, no pill, no tint. */
export function BreakInMarker({ iconOnly = false }: { iconOnly?: boolean }) {
  const { colors } = useShell();
  return (
    <View style={styles.marker}>
      <Icon name="break-in" size={16} color={colors.redline} />
      {iconOnly ? null : (
        <HumText type="meta" color={colors.redlineText}>
          {weekCopy.breakInWord}
        </HumText>
      )}
    </View>
  );
}

/** A Proposal marker: the AI mark is the label, never a colour. */
export function ProposalMarker() {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.marker,
        styles.proposal,
        { borderColor: colors.hairlineStrong },
      ]}
    >
      {/* The marker is a label chip: it keeps its one word. */}
      <HumText
        type="meta"
        mono
        color={colors.textSecondary}
        lines={{ normal: 1, large: 1 }}
      >
        {draftCopy.marker}
      </HumText>
    </View>
  );
}

/**
 * One band row, one reflow at every size (#800): label left, value at the
 * right edge when both fit on one line. When they don't, or at large text,
 * the value takes its own line under the label, starting at the label's
 * left edge (after the icon) and left-aligned. A label never shrinks below
 * its own width, so no word splits.
 */
function BandRow({
  label,
  value,
  qualifier,
  icon,
  first,
}: {
  label: string;
  value: { words: string; mono: boolean };
  qualifier: string | null;
  icon: ReactNode;
  first: boolean;
}) {
  const { colors, fontScale } = useShell();
  // The window's width changes with rotation or split view in the same
  // render that lays the row out anew, before the row reports its width.
  const { width: window } = useWindowDimensions();
  const large = fontScale >= largeTextScale;
  // Where the label's words start (past the icon), and whether the value
  // wrapped for these words, this text size, this window and this row
  // width. Measured, so the value lines up with the label whatever the
  // text size.
  const [indent, setIndent] = useState<number>();
  const [labelEnd, setLabelEnd] = useState(0);
  const [measured, setMeasured] = useState<{ key: string; x: number }>();
  const [rowWidth, setRowWidth] = useState(0);
  const key = `${label}|${value.words}|${qualifier ?? ""}|${fontScale}|${window}|${rowWidth}`;
  // Any change to the key remounts the value, so it lays out beside the
  // label again and reports a fresh onLayout even when its box is the same
  // (#806 verdict). Until then it stays hidden, never flashing at the right.
  // The label's inset is measured too, so a stacked value never shows at
  // the row's edge before it moves past the icon (#806 verdict).
  const ready = indent !== undefined && (large || measured?.key === key);
  // Beside the label, the value starts past the label's end; a value that
  // starts before it has wrapped onto its own line.
  const below =
    large || (measured?.key === key && labelEnd > 0 && measured.x < labelEnd);
  const align = below ? undefined : styles.end;
  return (
    <View
      // A new row width (rotation, split view) is a new key: measured afresh.
      onLayout={(e) => setRowWidth(e.nativeEvent.layout.width)}
      style={[
        styles.bandRow,
        !first && {
          borderTopColor: colors.hairline,
          borderTopWidth: StyleSheet.hairlineWidth,
        },
      ]}
    >
      <View
        style={styles.bandLabel}
        onLayout={(e) =>
          setLabelEnd(e.nativeEvent.layout.x + e.nativeEvent.layout.width)
        }
      >
        {icon}
        <HumText
          type="body"
          color={colors.textSecondary}
          style={styles.bandLabelText}
          onLayout={(e) => setIndent(e.nativeEvent.layout.x)}
        >
          {label}
        </HumText>
      </View>
      <View
        key={key}
        style={[
          below
            ? [styles.bandValueBelow, { paddingLeft: indent ?? 0 }]
            : styles.bandValue,
          !ready && styles.unmeasured,
        ]}
        onLayout={(e) => {
          if (!below) setMeasured({ key, x: e.nativeEvent.layout.x });
        }}
      >
        <HumText
          type={value.mono ? "title-section" : "body"}
          mono={value.mono}
          color={colors.textPrimary}
          style={align}
        >
          {value.words}
        </HumText>
        {qualifier ? (
          <HumText type="meta" color={colors.textSecondary} style={align}>
            {qualifier}
          </HumText>
        ) : null}
      </View>
    </View>
  );
}

/**
 * The locked band as one inset group at the top of the agenda: three
 * BandRows. Break-in work and Baseline open Schedule changes. A filter never
 * changes it, and it never animates.
 */
export function WeekBandGroup({
  band,
  onOpenChanges,
}: {
  /** Null while the baseline is still on its way to the phone. */
  band: WeekBand | null;
  onOpenChanges: () => void;
}) {
  const { colors } = useShell();
  const group = [
    styles.group,
    { backgroundColor: colors.surface, borderColor: colors.hairline },
  ];
  if (!band)
    return (
      <View
        style={group}
        accessibilityLabel={spokenText(
          t("mobile.work-orders.WeekParts.WeekBandGroup.accessibilityLabel"),
        )}
      >
        {[0, 1, 2].map((i) => (
          <View
            key={i}
            style={[
              styles.bandRow,
              i > 0 && {
                borderTopColor: colors.hairline,
                borderTopWidth: StyleSheet.hairlineWidth,
              },
            ]}
          >
            <View
              style={[
                styles.skeleton,
                { backgroundColor: colors.surfaceSubtle, width: "40%" },
              ]}
            />
            <View
              style={[
                styles.skeleton,
                { backgroundColor: colors.surfaceSubtle, width: "25%" },
              ]}
            />
          </View>
        ))}
      </View>
    );

  const { compliance, breakIn } = band;
  return (
    <View style={group}>
      <View
        accessible
        accessibilityLabel={spokenText(
          compliance.kind === "ratio"
            ? `${weekCopy.compliance}, ${compliance.value}, ${compliance.qualifier}`
            : `${weekCopy.compliance}, ${compliance.value}`,
        )}
      >
        <BandRow
          label={weekCopy.compliance}
          value={{
            words: compliance.value,
            mono: compliance.kind === "ratio",
          }}
          qualifier={compliance.kind === "ratio" ? compliance.qualifier : null}
          icon={null}
          first
        />
      </View>
      <Press
        label={`${weekCopy.breakIn}, ${breakIn.value}, ${breakIn.qualifier}`}
        hint={t("mobile.work-orders.WeekParts.WeekBandGroup.hint", {
          changes: weekCopy.changes,
        })}
        onPress={onOpenChanges}
      >
        <BandRow
          label={weekCopy.breakIn}
          value={{ words: breakIn.value, mono: true }}
          qualifier={breakIn.qualifier}
          icon={
            <Icon
              name="break-in"
              size={20}
              color={breakIn.zero ? colors.textSecondary : colors.redline}
            />
          }
          first={false}
        />
      </Press>
      <Press
        label={`${weekCopy.baseline}, ${band.baseline}`}
        hint={t("mobile.work-orders.WeekParts.WeekBandGroup.hint", {
          changes: weekCopy.changes,
        })}
        onPress={onOpenChanges}
      >
        <BandRow
          label={weekCopy.baseline}
          value={{ words: band.baseline, mono: false }}
          qualifier={null}
          icon={null}
          first={false}
        />
      </Press>
    </View>
  );
}

export type ProposalRowState = "preparing" | "nothing" | "failed";

/** The hairline Proposal row under the week header (D1, nothing to draft, D5). */
export function ProposalRow({
  state,
  weekStart,
  onStop,
  onRetry,
  onDismiss,
}: {
  state: ProposalRowState;
  weekStart: string;
  onStop: () => void;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  const { colors } = useShell();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.proposalRow, { borderColor: colors.hairline }]}
    >
      {state === "preparing" ? (
        <>
          <View style={styles.marker}>
            <Icon name="sync" size={16} color={colors.textSecondary} />
            <HumText type="body" color={colors.textPrimary} style={styles.fill}>
              {preparingLine(weekStart)}
            </HumText>
          </View>
          <HumText type="meta" color={colors.textSecondary}>
            {draftCopy.keepPlanning}
          </HumText>
          <View style={styles.actions}>
            <TextButton label={draftCopy.stop} onPress={onStop} align="start" />
          </View>
        </>
      ) : state === "nothing" ? (
        <>
          <HumText type="body" color={colors.textPrimary}>
            {draftCopy.nothing}
          </HumText>
          <View style={styles.actions}>
            {/* The result panel's close, the standard secondary (#822). */}
            <SecondaryAction label={draftCopy.dismiss} onPress={onDismiss} />
          </View>
        </>
      ) : (
        <>
          <View style={[styles.pill, { backgroundColor: colors.redlineBg }]}>
            <Icon name="alert" size={14} color={colors.redlineText} />
            {/* A status pill keeps its words on one line. */}
            <HumText
              type="meta"
              color={colors.redlineText}
              lines={{ normal: 1, large: 1 }}
            >
              {draftCopy.failedPill}
            </HumText>
          </View>
          <HumText type="body" color={colors.textPrimary}>
            {draftCopy.failedBody}
          </HumText>
          <View style={styles.actions}>
            <TextButton
              label={draftCopy.tryAgain}
              onPress={onRetry}
              align="start"
            />
            <TextButton
              label={draftCopy.dismiss}
              onPress={onDismiss}
              align="start"
            />
          </View>
        </>
      )}
    </View>
  );
}

/**
 * The lock and unlock dialogs' container: a sheet from the bottom (the
 * medium detent on iOS, a modal bottom sheet on Android) that the keyboard
 * pushes up with its actions pinned above it. It scrolls at large text.
 */
export function WeekDialog({
  title,
  primary,
  secondary,
  busy,
  onClose,
  children,
}: {
  title: string;
  primary: { label: string; busyLabel: string; onPress: () => void };
  secondary: string;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { colors, scheme, reduceMotion } = useShell();
  const bottomInset = useBottomInset();
  const topInset = useTopInset();
  // The keyboard takes the sheet to the large detent, with the actions
  // pinned above it (DESIGN.md › Unlock with a reason, #175).
  const keyboard = useKeyboardShown();
  return (
    <Modal
      visible
      transparent
      animationType={reduceMotion ? "fade" : "slide"}
      onRequestClose={busy ? () => {} : onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={[styles.backdrop, { backgroundColor: shadows[scheme].scrim }]}
      >
        <View
          accessibilityViewIsModal
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              paddingBottom: keyboard ? spacing.md : bottomInset + spacing.md,
            },
            keyboard && [
              styles.cardLarge,
              { marginTop: topInset + spacing.sm },
            ],
          ]}
        >
          <HumText
            type="title-section"
            color={colors.textPrimary}
            accessibilityRole="header"
          >
            {title}
          </HumText>
          <ScrollView
            style={keyboard ? styles.cardScrollLarge : styles.cardScroll}
            contentContainerStyle={styles.cardContent}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          <View style={styles.cardActions}>
            <PrimaryButton
              label={primary.label}
              loadingLabel={primary.busyLabel}
              loading={busy}
              onPress={primary.onPress}
            />
            {busy ? null : <TextButton label={secondary} onPress={onClose} />}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** A failed lock or unlock: nothing changed, with Try again. */
export function DialogFailure({
  text,
  onRetry,
}: {
  text: string;
  onRetry: () => void;
}) {
  const { colors } = useShell();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.failure, { backgroundColor: colors.redlineBg }]}
    >
      <Icon name="alert" size={16} color={colors.redlineText} />
      <HumText type="body" color={colors.redlineText} style={styles.fill}>
        {text}
      </HumText>
      <TextButton label={weekCopy.tryAgain} onPress={onRetry} />
    </View>
  );
}

export interface WeekOption {
  id: "draft" | "lock" | "unlock" | "changes";
  label: string;
  icon: IconName;
  disabled?: boolean;
}

/** The week options as a menu on its trigger: iOS's pull-down (#175, #433). */
export interface WeekOptionsMenuProps {
  label: string;
  options: readonly WeekOption[];
  note: string | null;
  onPick: (id: WeekOption["id"]) => void;
}

/** Android's week options: a Material bottom sheet (iOS shows its pull-down). */
export function WeekOptionsSheet({
  options,
  note,
  onPick,
  onClose,
}: {
  options: readonly WeekOption[];
  note: string | null;
  onPick: (id: WeekOption["id"]) => void;
  onClose: () => void;
}) {
  const { colors, scheme, reduceMotion } = useShell();
  const bottomInset = useBottomInset();
  return (
    <Modal
      visible
      transparent
      animationType={reduceMotion ? "fade" : "slide"}
      onRequestClose={onClose}
    >
      <View
        style={[styles.backdrop, { backgroundColor: shadows[scheme].scrim }]}
      >
        <Press
          label={t("mobile.work-orders.WeekParts.WeekOptionsSheet.label")}
          onPress={onClose}
          style={styles.fill}
        >
          <View />
        </Press>
        <View
          accessibilityViewIsModal
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              paddingBottom: bottomInset + spacing.md,
            },
          ]}
        >
          <HumText
            type="title-section"
            color={colors.textPrimary}
            accessibilityRole="header"
          >
            {weekCopy.options}
          </HumText>
          {options.map((o) => (
            <Press
              key={o.id}
              label={o.label}
              state={{ disabled: o.disabled }}
              onPress={o.disabled ? undefined : () => onPick(o.id)}
              style={styles.option}
            >
              <Icon
                name={o.icon}
                size={20}
                color={o.disabled ? colors.textMuted : colors.textPrimary}
              />
              <HumText
                type="body"
                color={o.disabled ? colors.textMuted : colors.textPrimary}
                style={styles.fill}
              >
                {o.label}
              </HumText>
            </Press>
          ))}
          {note ? (
            <HumText type="meta" color={colors.textMuted}>
              {note}
            </HumText>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  end: { textAlign: "right" },
  unmeasured: { opacity: 0 },
  pill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.status,
  },
  marker: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
  proposal: {
    alignSelf: "flex-start",
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.xs,
    paddingHorizontal: 6,
  },
  group: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    overflow: "hidden",
  },
  // The label keeps its own width (#800: never split mid-word); a value
  // that doesn't fit beside it wraps to its own line below.
  bandRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: spacing.md,
    rowGap: spacing.unit,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 48,
  },
  bandLabel: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flexShrink: 0,
    maxWidth: "100%",
  },
  bandLabelText: { flexShrink: 1 },
  bandValue: { alignItems: "flex-end", flexShrink: 0, maxWidth: "100%" },
  bandValueBelow: { alignItems: "flex-start", width: "100%" },
  skeleton: { height: 14, borderRadius: radius.xs },
  proposalRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: spacing.sm,
    gap: spacing.unit,
  },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.lg },
  backdrop: { flex: 1, justifyContent: "flex-end" },
  card: {
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    maxHeight: "92%",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    gap: spacing.sm,
  },
  cardScroll: { flexGrow: 0 },
  cardLarge: { flex: 1, maxHeight: "100%" },
  cardScrollLarge: { flex: 1 },
  cardContent: { gap: spacing.md, paddingBottom: spacing.sm },
  cardActions: { gap: spacing.unit },
  failure: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.md,
  },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 48,
  },
});
