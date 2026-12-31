import { iconSize, phoneSizes, phoneType, spacing } from "@hum/tokens";
import type { ReactNode, Ref } from "react";
import {
  ActivityIndicator,
  type HostInstance,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import { buttonLook, lockedButton } from "../primitives";
import { Icon, type IconName } from "./icons";
import { pinnedAction } from "./layout.ts";
import { HumText, Press, useShell } from "./ui";

/**
 * The phone button (DESIGN.md *Phones*). The shared buttons draw it, so a
 * screen can keep the button it has.
 */
export function ActionButton({
  label,
  spoken = label,
  tone = "primary",
  size = "bar",
  icon,
  iconOnly = false,
  leading,
  locked = false,
  disabled = false,
  busy = false,
  expanded,
  capped = false,
  style,
  ref,
  onPress,
  onPressIn,
  onPressOut,
}: {
  label: string;
  spoken?: string;
  /**
   * `danger` is outlined, with its words in red. `rail` is the outlined button
   * on the running job's navy card.
   */
  tone?: "primary" | "secondary" | "danger" | "destructive" | "rail";
  /** `bar` is 56 high for a screen's main action, `list` 48 for one inside it. */
  size?: "bar" | "list";
  icon?: IconName;
  /** A square with its icon. The label is only spoken. */
  iconOnly?: boolean;
  /** Drawn in place of `icon`. */
  leading?: ReactNode;
  /** Something holds it: grey with a lock. It still opens why when `onPress` is set. */
  locked?: boolean;
  /** Grey without a lock, and it does nothing. */
  disabled?: boolean;
  busy?: boolean;
  /** Whether what it folds is open. */
  expanded?: boolean | undefined;
  /**
   * Stops at the pinned bar's text size. On iPhone it keeps one line, and a
   * long press shows the words whole; on Android a long label wraps.
   */
  capped?: boolean;
  style?: StyleProp<ViewStyle>;
  /** For moving screen reader focus to the button. */
  ref?: Ref<HostInstance>;
  onPress: (() => void) | undefined;
  /** The finger's part of a press. A screen reader or key has neither. */
  onPressIn?: (() => void) | undefined;
  onPressOut?: (() => void) | undefined;
}) {
  const { colors, platform, scheme, motion } = useShell();
  const off = locked || disabled || (!onPress && !busy);
  const paint = off
    ? lockedButton(colors)
    : tone === "rail"
      ? {
          backgroundColor: "transparent",
          borderColor: colors.railTextQuiet,
          color: colors.railText,
        }
      : buttonLook(colors, scheme, tone, "default", motion);
  const bar = size === "bar";
  const { barButton, check } = phoneSizes;
  const minHeight = bar ? barButton.height : check.buttonHeight;
  const mark = locked ? "lock" : icon;
  const oneLine = capped && platform === "ios";
  const fold = expanded === undefined ? undefined : { expanded };
  return (
    <Press
      ref={ref}
      label={spoken}
      largeContentTitle={oneLine ? label : undefined}
      // Android says the last `busy` it was given until it is given another.
      state={{ disabled: off || busy, busy, ...fold }}
      onPress={disabled || busy ? undefined : onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      style={[
        styles.button,
        {
          minHeight,
          borderRadius: bar ? barButton.radius : check.buttonRadius,
          backgroundColor: paint.backgroundColor,
          borderColor: paint.borderColor,
        },
        iconOnly && { width: minHeight, paddingHorizontal: 0 },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={paint.color} />
      ) : leading && !locked ? (
        <View>{leading}</View>
      ) : mark ? (
        <Icon name={mark} size={iconSize.standard} color={paint.color} />
      ) : null}
      {iconOnly ? null : (
        <HumText
          type="body-large"
          text={phoneType[platform][bar ? "barButton" : "rowTitle"]}
          color={paint.color}
          maxScale={capped ? pinnedAction.maxScale : undefined}
          // iPhone shows a cut label whole on a long press. Android has none.
          lines={oneLine ? { normal: 1, large: 1 } : undefined}
          style={styles.label}
        >
          {label}
        </HumText>
      )}
    </Press>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    // Two lines of the label still fit the bar button's 56.
    paddingVertical: spacing.unit,
    borderWidth: 1,
  },
  label: { flexShrink: 1, textAlign: "center" },
});
