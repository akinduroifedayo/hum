import { iconSize, phoneSizes, phoneType, radius, spacing } from "@hum/tokens";
import { StyleSheet } from "react-native";
import { ActionButton } from "./action-button";
import { Icon } from "./icons";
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
  const { colors, platform } = useShell();
  if (!row && !iconOnly)
    return <ActionButton label={label} tone="secondary" onPress={onPress} />;
  return (
    <Press
      label={label}
      onPress={onPress}
      pressedStyle={
        row ? { backgroundColor: colors.surfaceElevated } : undefined
      }
      style={
        row
          ? [
              styles.activityRow,
              { backgroundColor: colors.surface, borderColor: colors.hairline },
              styles.activity,
            ]
          : iconOnly
            ? [
                styles.activitySquare,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.hairlineStrong,
                },
                styles.activity,
              ]
            : styles.activityBar
      }
    >
      {iconOnly ? (
        <Icon name="history" size={20} color={colors.textPrimary} />
      ) : (
        <HumText
          type="body"
          text={phoneType[platform].rowTitle}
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
  return (
    <ActionButton
      label={label}
      spoken={accessibilityLabel}
      tone={tone}
      locked={dimmed}
      capped
      onPress={onPress}
    />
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
  return (
    <ActionButton
      label={label}
      spoken={spoken}
      locked={dimmed}
      onPress={onPress}
    />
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
  activity: {
    minHeight: phoneSizes.barButton.height,
    borderRadius: phoneSizes.barButton.radius,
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
});
