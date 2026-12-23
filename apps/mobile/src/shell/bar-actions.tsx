import {
  disabledOpacity,
  iconSize,
  nextPhoneSizes,
  nextPhoneType,
  radius,
  spacing,
} from "@hum/tokens";
import { StyleSheet } from "react-native";
import { buttonLook } from "../primitives";
import { Icon } from "./icons";
import { pinnedAction } from "./layout.ts";
import { NextButton } from "./next-button";
import { HumText, Press, useShell } from "./ui";

// The actions a record's pinned bar holds, on a work order and a route.

/**
 * Activity in ink: beside the primary in the pinned bar, or at large text
 * sizes a full-width `row` with a chevron after the status block.
 */
export function ActivityLink({
  label,
  row = false,
  iconOnly = false,
  onPress,
}: {
  label: string;
  row?: boolean;
  iconOnly?: boolean;
  onPress: () => void;
}) {
  const { colors, look, platform } = useShell();
  const next = look === "next";
  if (next && !row && !iconOnly)
    return <NextButton label={label} tone="secondary" onPress={onPress} />;
  return (
    <Press
      label={label}
      onPress={onPress}
      pressedStyle={
        next && row ? { backgroundColor: colors.surfaceElevated } : undefined
      }
      style={
        row
          ? [
              styles.activityRow,
              { backgroundColor: colors.surface, borderColor: colors.hairline },
              next && styles.nextActivity,
            ]
          : iconOnly
            ? [
                styles.activitySquare,
                {
                  backgroundColor: colors.surface,
                  borderColor: next ? colors.hairlineStrong : colors.hairline,
                },
                next && styles.nextActivity,
              ]
            : styles.activityBar
      }
    >
      {iconOnly ? (
        <Icon name="history" size={20} color={colors.textPrimary} />
      ) : (
        <HumText
          type="body"
          text={next ? nextPhoneType[platform].rowTitle : undefined}
          color={colors.textPrimary}
          style={[styles.strong, row && styles.shrink]}
        >
          {label}
        </HumText>
      )}
      {row ? (
        <Icon
          name="chevron-right"
          size={iconSize.compact}
          color={colors.textSecondary}
        />
      ) : null}
    </Press>
  );
}

/** The pinned bar's one action at large text sizes. */
export function PinnedAction({
  label,
  accessibilityLabel,
  tone = "primary",
  dimmed = false,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  tone?: "primary" | "secondary";
  /** A held Start work: drawn disabled but still opens why. */
  dimmed?: boolean;
  onPress: (() => void) | undefined;
}) {
  const { colors, platform, scheme, motion, look: drawn } = useShell();
  if (drawn === "next")
    return (
      <NextButton
        label={label}
        spoken={accessibilityLabel}
        tone={tone}
        locked={dimmed}
        capped
        onPress={onPress}
      />
    );
  const secondary = buttonLook(colors, scheme, "secondary", "default", motion);
  const look =
    tone === "secondary"
      ? {
          backgroundColor: secondary.backgroundColor,
          borderColor: secondary.borderColor,
          borderWidth: secondary.borderWidth,
        }
      : { backgroundColor: colors.ctaPrimaryBg };
  return (
    <Press
      label={accessibilityLabel ?? label}
      largeContentTitle={label}
      state={dimmed || !onPress ? { disabled: true } : undefined}
      onPress={onPress}
      style={[
        styles.pinnedAction,
        look,
        {
          borderRadius: platform === "ios" ? radius.lg : radius.pill,
          opacity: dimmed || !onPress ? disabledOpacity : 1,
        },
      ]}
    >
      {/* A bar action keeps one line at its 1.6× cap; a long press shows it whole. */}
      <HumText
        type="body-large"
        color={tone === "secondary" ? secondary.color : colors.ctaPrimaryFg}
        maxScale={pinnedAction.maxScale}
        lines={{ normal: 1, large: 1 }}
        style={styles.pinnedLabel}
      >
        {label}
      </HumText>
    </Press>
  );
}

export function BarPrimary({
  label,
  spoken,
  dimmed = false,
  onPress,
}: {
  label: string;
  spoken: string;
  dimmed?: boolean;
  onPress: (() => void) | undefined;
}) {
  const { colors, look } = useShell();
  if (look === "next")
    return (
      <NextButton
        label={label}
        spoken={spoken}
        locked={dimmed}
        onPress={onPress}
      />
    );
  const off = dimmed || !onPress;
  return (
    <Press
      label={spoken}
      state={off ? { disabled: true } : undefined}
      onPress={onPress}
      style={[
        styles.barPrimary,
        {
          backgroundColor: colors.ctaPrimaryBg,
          opacity: off ? disabledOpacity : 1,
        },
      ]}
    >
      <HumText
        type="body-large"
        color={colors.ctaPrimaryFg}
        style={styles.strong}
      >
        {label}
      </HumText>
    </Press>
  );
}

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
  strong: { fontWeight: "600" },
  activityRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  nextActivity: {
    minHeight: nextPhoneSizes.barButton.height,
    borderRadius: nextPhoneSizes.barButton.radius,
    borderWidth: 1,
  },
  activityBar: { justifyContent: "center", minHeight: 48 },
  activitySquare: {
    width: 56,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  pinnedAction: {
    minHeight: pinnedAction.height,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.md,
  },
  pinnedLabel: { fontWeight: "600", textAlign: "center" },
  barPrimary: {
    minHeight: pinnedAction.height,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.md,
  },
});
