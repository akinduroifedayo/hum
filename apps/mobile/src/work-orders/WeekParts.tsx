import { t } from "@hum/i18n/mobile";
import { allRejectedText, spokenText } from "@hum/session";
import { iconSize, phoneSizes, radius, spacing } from "@hum/tokens";
import { type ReactNode, useState } from "react";
import {
  type ModalProps,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { SecondaryAction, Tag } from "../asset-types/ui";
import { PrimaryButton, TextButton } from "../auth/ui";
import { choiceLook } from "../primitives.ts";
import { AndroidModalFrame, useBottomInset, useTopInset } from "../shell/frame";
import { Icon, type IconName } from "../shell/icons";
import { KeyboardRoom } from "../shell/keyboard-room";
import { largeTextScale } from "../shell/layout.ts";
import { useKeyboardShown } from "../shell/pinned-bar";
import { SheetCard, SheetScrim, useSheetMotion } from "../shell/sheet-motion";
import { HumText, Press, useShell } from "../shell/ui";
import { Modal } from "../shell/window";
import { SheetHeader } from "../sites/ui";
import { StatusLine } from "./blocks";
import { type DraftState, draftCopy, preparingLine } from "./draft-week.ts";
import { StepNote } from "./step-blocks";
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

/** The head of the Backlog and of a placement: the title, whole, then the way out. */
export function WeekSheetHead({
  title,
  close,
  onClose,
}: {
  title: string;
  close: string;
  onClose: () => void;
}) {
  const { colors } = useShell();
  return (
    <SheetHeader
      title={title}
      cancel={close}
      onClose={onClose}
      style={[
        styles.sheetHead,
        {
          borderBottomColor: colors.hairline,
          backgroundColor: colors.surface,
        },
      ]}
    />
  );
}

/**
 * A crew's hours before and after a placement. Over its shift they are amber
 * with the warning icon: it warns and never blocks.
 */
export function PlacedHours({ words, over }: { words: string; over: boolean }) {
  const { colors, type } = useShell();
  const ink = over ? colors.amberText : colors.textPrimary;
  return (
    <View style={styles.placedHours}>
      {over ? (
        <View style={styles.placedIcon}>
          <Icon name="warning" size={phoneSizes.statusIcon} color={ink} />
        </View>
      ) : null}
      <HumText
        type="body"
        text={type.rowTitle}
        tabular
        color={ink}
        style={styles.shrink}
      >
        {words}
      </HumText>
    </View>
  );
}

/** `Break-in` in Schedule changes: quiet, with its mark (DESIGN.md › Planner's week). */
export function BreakInTag() {
  return <Tag icon="break-in" label={weekCopy.breakInWord} />;
}

/** A row's Break-in line on the week: the mark and its word in redline. */
export function BreakInMarker() {
  const { colors } = useShell();
  return (
    <StatusLine
      icon="break-in"
      label={weekCopy.breakInWord}
      color={colors.redlineText}
      size="row"
    />
  );
}

/** A Proposal marker: the AI mark is the label, never a colour. */
export function ProposalMarker() {
  return <Tag label={draftCopy.marker} />;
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
  value: { words: string; figures: boolean };
  qualifier: string | null;
  icon: ReactNode;
  first: boolean;
}) {
  const { colors, type, fontScale } = useShell();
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
        !first && { borderTopColor: colors.hairline, borderTopWidth: 1 },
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
          text={type.fact}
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
          type="body"
          text={value.figures ? type.rowTitle : type.fact}
          tabular
          color={colors.textPrimary}
          style={align}
        >
          {value.words}
        </HumText>
        {qualifier ? (
          <HumText
            type="meta"
            text={type.rowMeta}
            tabular
            color={colors.textSecondary}
            style={align}
          >
            {qualifier}
          </HumText>
        ) : null}
      </View>
    </View>
  );
}

/**
 * The locked band at the top of the agenda: three BandRows on the ground with
 * a line between them. Break-in work and Baseline open Schedule changes. A filter never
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
  if (!band)
    return (
      <View
        accessibilityLabel={spokenText(
          t("mobile.work-orders.WeekParts.WeekBandGroup.accessibilityLabel"),
        )}
      >
        {[0, 1, 2].map((i) => (
          <View
            key={i}
            style={[
              styles.bandRow,
              i > 0 && { borderTopColor: colors.hairline, borderTopWidth: 1 },
            ]}
          >
            <View
              style={[
                styles.skeleton,
                { backgroundColor: colors.skeleton, width: "40%" },
              ]}
            />
            <View
              style={[
                styles.skeleton,
                { backgroundColor: colors.skeleton, width: "25%" },
              ]}
            />
          </View>
        ))}
      </View>
    );

  const { compliance, breakIn } = band;
  return (
    <View>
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
            figures: compliance.kind === "ratio",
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
          value={{ words: breakIn.value, figures: true }}
          qualifier={breakIn.qualifier}
          icon={
            <Icon
              name="break-in"
              size={phoneSizes.statusIcon}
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
          value={{ words: band.baseline, figures: false }}
          qualifier={null}
          icon={null}
          first={false}
        />
      </Press>
    </View>
  );
}

/**
 * The choices for one field of a placement, all in view: the days, or the
 * crews or people by name. A name wraps in full however long it is.
 */
export function WeekChoices({
  label,
  options,
}: {
  label: string;
  options: readonly {
    id: string;
    /** What a screen reader says, and what is drawn unless `shown` is set. */
    label: string;
    shown?: string;
    chosen: boolean;
    onPress: () => void;
  }[];
}) {
  const { colors, type, platform } = useShell();
  return (
    <View style={styles.choices}>
      <HumText
        type="meta"
        text={type.rowMeta}
        color={colors.textPrimary}
        style={styles.strong}
      >
        {label}
      </HumText>
      <View style={styles.choiceWrap}>
        {options.map((o) => (
          <Press
            key={o.id}
            label={o.label}
            state={{ selected: o.chosen }}
            onPress={o.onPress}
            style={[
              styles.choice,
              choiceLook(colors, o.chosen, { x: spacing.md, y: spacing.sm }),
              { minHeight: phoneSizes.target[platform] },
            ]}
          >
            <HumText
              type="body"
              text={type.status}
              tabular
              color={o.chosen ? colors.link : colors.textPrimary}
              style={o.chosen && styles.strong}
            >
              {o.shown ?? o.label}
            </HumText>
          </Press>
        ))}
      </View>
    </View>
  );
}

/** The Proposal row under the week header, between its two lines (D1, nothing to draft, D5, and a draft that couldn't be used). */
export function ProposalRow({
  state,
  weekStart,
  onStop,
  onRetry,
  onDismiss,
}: {
  state: Exclude<DraftState, { kind: "idle" | "open" }>;
  weekStart: string;
  onStop: () => void;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  const { colors, type } = useShell();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.proposalRow, { borderColor: colors.hairline }]}
    >
      {state.kind === "preparing" ? (
        <>
          <StepNote icon="sync" color={colors.textPrimary} polite={false}>
            {preparingLine(weekStart)}
          </StepNote>
          <HumText type="meta" text={type.rowMeta} color={colors.textSecondary}>
            {draftCopy.keepPlanning}
          </HumText>
          <View style={styles.actions}>
            <TextButton label={draftCopy.stop} onPress={onStop} align="start" />
          </View>
        </>
      ) : state.kind === "nothing" ? (
        <>
          <HumText type="body" text={type.status} color={colors.textPrimary}>
            {draftCopy.nothing}
          </HumText>
          <View style={styles.actions}>
            {/* The result panel's close, the standard secondary (#822). */}
            <SecondaryAction label={draftCopy.dismiss} onPress={onDismiss} />
          </View>
        </>
      ) : (
        <>
          <StatusLine
            icon="alert"
            label={
              state.kind === "failed"
                ? draftCopy.failedPill
                : draftCopy.rejectedPill
            }
            color={colors.redlineText}
            size="row"
          />
          <HumText type="body" text={type.status} color={colors.textPrimary}>
            {state.kind === "failed"
              ? draftCopy.failedBody
              : allRejectedText(state.rejected)}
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
  titleScrolls = false,
  primary,
  secondary,
  busy,
  ask = (leave) => leave(),
  onClose,
  children,
}: {
  title: string;
  /** For a title that holds a name: a long one would leave the rest no room. */
  titleScrolls?: boolean;
  primary: { label: string; busyLabel: string; onPress: () => void };
  secondary: string;
  busy: boolean;
  /** From `useLeaveForm`: asks before the sheet starts to leave. */
  ask?: (leave: () => void) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const { colors } = useShell();
  const motion = useSheetMotion();
  const close = () => ask(() => motion.leave(onClose));
  const bottomInset = useBottomInset();
  const topInset = useTopInset();
  // The keyboard takes the sheet to the large detent, with the actions
  // pinned above it (DESIGN.md › Unlock with a reason, #175).
  const keyboard = useKeyboardShown();
  const heading = (
    <HumText
      type="title-section"
      color={colors.textPrimary}
      accessibilityRole="header"
    >
      {title}
    </HumText>
  );
  return (
    <Modal
      visible
      transparent
      {...motion.modal}
      onRequestClose={busy ? () => {} : close}
    >
      <KeyboardRoom style={styles.backdrop}>
        <SheetScrim motion={motion} />
        <SheetCard
          motion={motion}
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
          {titleScrolls ? null : heading}
          <ScrollView
            style={keyboard ? styles.cardScrollLarge : styles.cardScroll}
            contentContainerStyle={
              titleScrolls ? styles.cardTitled : styles.cardContent
            }
            keyboardShouldPersistTaps="handled"
          >
            {titleScrolls ? (
              <>
                {heading}
                <View style={styles.cardBody}>{children}</View>
              </>
            ) : (
              children
            )}
          </ScrollView>
          <View style={styles.cardActions}>
            <PrimaryButton
              label={primary.label}
              loadingLabel={primary.busyLabel}
              loading={busy}
              onPress={primary.onPress}
            />
            {busy ? null : <TextButton label={secondary} onPress={close} />}
          </View>
        </SheetCard>
      </KeyboardRoom>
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
    <View>
      <StepNote icon="alert" color={colors.redlineText}>
        {text}
      </StepNote>
      <TextButton label={weekCopy.tryAgain} onPress={onRetry} align="start" />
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
  const { colors, type } = useShell();
  const motion = useSheetMotion();
  const close = () => motion.leave(onClose);
  const bottomInset = useBottomInset();
  return (
    <Modal visible transparent {...motion.modal} onRequestClose={close}>
      <View style={styles.backdrop}>
        <SheetScrim
          motion={motion}
          label={t("mobile.work-orders.WeekParts.WeekOptionsSheet.label")}
          onPress={close}
        />
        <SheetCard
          motion={motion}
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
              pressedStyle={{ backgroundColor: colors.surfaceElevated }}
              style={styles.option}
            >
              <Icon
                name={o.icon}
                size={iconSize.prominent}
                color={o.disabled ? colors.textMuted : colors.textPrimary}
              />
              <HumText
                type="body"
                text={type.fact}
                color={o.disabled ? colors.textMuted : colors.textPrimary}
                style={styles.fill}
              >
                {o.label}
              </HumText>
            </Press>
          ))}
          {note ? (
            <HumText
              type="meta"
              text={type.rowMeta}
              color={colors.textSecondary}
            >
              {note}
            </HumText>
          ) : null}
        </SheetCard>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  end: { textAlign: "right" },
  unmeasured: { opacity: 0 },
  // The label keeps its own width (#800: never split mid-word); a value
  // that doesn't fit beside it wraps to its own line below.
  bandRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: spacing.md,
    rowGap: spacing.unit,
    paddingVertical: spacing.sm,
    minHeight: phoneSizes.target.android,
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
    borderTopWidth: 1,
    borderBottomWidth: 1,
    paddingVertical: spacing.md,
    gap: spacing.unit,
  },
  strong: { fontWeight: "600" },
  shrink: { flexShrink: 1 },
  sheetHead: {
    marginBottom: 0,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
  },
  placedHours: { flexDirection: "row", gap: spacing.sm },
  placedIcon: { height: 22, justifyContent: "center" },
  choices: { gap: spacing.sm },
  choiceWrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  choice: { maxWidth: "100%", justifyContent: "center" },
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
  cardTitled: { gap: spacing.sm, paddingBottom: spacing.sm },
  cardBody: { gap: spacing.md },
  cardActions: { gap: spacing.unit },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: phoneSizes.target.android,
  },
});
