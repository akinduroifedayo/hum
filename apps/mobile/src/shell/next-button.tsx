import { iconSize, nextPhoneSizes, nextPhoneType, spacing } from "@hum/tokens";
import type { ReactNode } from "react";
import {
  ActivityIndicator,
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
 * The new look's button. The shared buttons draw it when the look is on, so a
 * screen can keep the button it has.
 */
export function NextButton({
  label,
  spoken = label,
  tone = "primary",
  size = "bar",
  icon,
  leading,
  locked = false,
  disabled = false,
  busy = false,
  capped = false,
  style,
  onPress,
}: {
  label: string;
  spoken?: string;
  tone?: "primary" | "secondary" | "destructive";
  /** `bar` is 56 high for a screen's main action, `list` 48 for one inside it. */
  size?: "bar" | "list";
  icon?: IconName;
  /** Drawn in place of `icon`. */
  leading?: ReactNode;
  /** Something holds it: grey with a lock. It still opens why when `onPress` is set. */
  locked?: boolean;
  /** Grey without a lock, and it does nothing. */
  disabled?: boolean;
  busy?: boolean;
  /** One line up to the bar's text cap; a long press shows the words whole. */
  capped?: boolean;
  style?: StyleProp<ViewStyle>;
  onPress: (() => void) | undefined;
}) {
  const { colors, platform, scheme, motion } = useShell();
  const off = locked || disabled || (!onPress && !busy);
  const look = buttonLook(
    colors,
    scheme,
    tone === "primary" ? "primary" : "secondary",
    "default",
    motion,
    "next",
  );
  const paint = off
    ? lockedButton(colors)
    : tone === "destructive"
      ? {
          backgroundColor: colors.redline,
          borderColor: colors.redline,
          color: scheme === "dark" ? colors.inverseBg : colors.textOnFill,
        }
      : look;
  const bar = size === "bar";
  const { barButton, check } = nextPhoneSizes;
  const mark = locked ? "lock" : icon;
  return (
    <Press
      label={spoken}
      largeContentTitle={capped ? label : undefined}
      state={off || busy ? { disabled: true, busy } : undefined}
      onPress={disabled || busy ? undefined : onPress}
      style={[
        styles.button,
        {
          minHeight: bar ? barButton.height : check.buttonHeight,
          borderRadius: bar ? barButton.radius : check.buttonRadius,
          backgroundColor: paint.backgroundColor,
          borderColor: paint.borderColor,
        },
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
      {/* A capped bar button keeps one line; a long press shows it whole. */}
      <HumText
        type="body-large"
        text={nextPhoneType[platform][bar ? "barButton" : "rowTitle"]}
        color={paint.color}
        maxScale={capped ? pinnedAction.maxScale : undefined}
        lines={capped ? { normal: 1, large: 1 } : undefined}
        style={styles.label}
      >
        {label}
      </HumText>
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
