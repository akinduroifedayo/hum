import { disabledOpacity, radius, spacing } from "@hum/tokens";
import type { ReactNode, Ref } from "react";
import type { HostInstance } from "react-native";
import { StyleSheet, View } from "react-native";
import { buttonLook } from "../../primitives.ts";
import { Icon } from "../../shell/icons";
import { touchTarget } from "../../shell/layout.ts";
import { HumText, Press, useShell } from "../../shell/ui";

// The parts of Hum's draft review (#525): the AI chip and tinted value of
// #154, the dashed empty field, a row's buttons and its source link.

/** `#2563EB` at `alpha`, for the AI chip's border and field outline. */
export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = [1, 3, 5].map((i) =>
    Number.parseInt(hex.slice(i, i + 2), 16),
  );
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** `AI` or `AI · 10`: spoken as part of the field's name, never alone. */
export function AiChip({ label }: { label: string }) {
  const { colors, platform } = useShell();
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.chip,
        {
          minHeight: platform === "ios" ? 18 : 22,
          backgroundColor: colors.focusBg,
          borderColor: withAlpha(colors.focus, 0.3),
        },
      ]}
    >
      {/* A chip is one short code: it keeps one line at every text size. */}
      <HumText
        type="meta"
        mono
        color={colors.focus}
        lines={{ normal: 1, large: 1 }}
      >
        {label}
      </HumText>
    </View>
  );
}

/** One field of the draft: an inset card on iPhone, an outlined card on Android. */
export function DraftCard({
  tinted = false,
  children,
}: {
  tinted?: boolean;
  children: ReactNode;
}) {
  const { colors, platform, scheme } = useShell();
  const ios = platform === "ios";
  return (
    <View
      style={[
        styles.card,
        {
          borderRadius: ios ? radius.lg : radius.md,
          backgroundColor:
            ios && scheme === "dark" ? colors.surfaceElevated : colors.surface,
          borderColor: tinted ? withAlpha(colors.focus, 0.4) : colors.hairline,
          borderWidth: ios && !tinted ? 0 : 1,
        },
      ]}
    >
      {children}
    </View>
  );
}

/**
 * A field's value. `ai` is the tinted field of #154, `struck` a cleared
 * value with no field around it, `empty` the dashed input of `No support
 * found`. With `onPress` the value opens its editor.
 */
export function DraftValue({
  text,
  look,
  spoken,
  onPress,
}: {
  text: string;
  look: "ai" | "plain" | "struck" | "empty";
  spoken?: string;
  onPress?: () => void;
}) {
  const { colors, platform } = useShell();
  const box = look !== "struck";
  const body = (
    <>
      <HumText
        type="body-large"
        color={
          look === "empty"
            ? colors.textMuted
            : look === "struck"
              ? colors.textSecondary
              : colors.textPrimary
        }
        style={[styles.fill, look === "struck" && styles.struck]}
      >
        {text}
      </HumText>
      {onPress ? (
        <Icon name="pencil" size={18} color={colors.textSecondary} />
      ) : null}
    </>
  );
  const style = [
    styles.value,
    box && {
      minHeight: touchTarget[platform].size,
      borderRadius: radius.md,
      borderWidth: 1,
      paddingHorizontal: spacing.md,
    },
    look === "ai" && {
      backgroundColor: colors.focusBg,
      borderColor: withAlpha(colors.focus, 0.4),
    },
    look === "plain" && {
      backgroundColor: colors.surface,
      borderColor: colors.hairlineStrong,
    },
    look === "empty" && {
      borderColor: colors.hairlineStrong,
      borderStyle: "dashed" as const,
    },
  ];
  return onPress ? (
    <Press label={spoken ?? text} onPress={onPress} style={style}>
      {body}
    </Press>
  ) : (
    <View style={style}>{body}</View>
  );
}

/**
 * A row's button: the outlined secondary, its visible word alone (`Confirm`)
 * and its spoken name with the field (`Confirm Interval`).
 */
export function RowButton({
  label,
  spoken,
  disabled = false,
  filled = false,
  leading,
  ref,
  onPress,
}: {
  label: string;
  spoken?: string;
  disabled?: boolean;
  /** The page's one filled button. */
  filled?: boolean;
  leading?: ReactNode;
  /** For moving screen reader focus to the button. */
  ref?: Ref<HostInstance>;
  onPress: () => void;
}) {
  const { colors, platform, scheme, motion } = useShell();
  const look = buttonLook(
    colors,
    scheme,
    filled ? "primary" : "secondary",
    "default",
    motion,
  );
  return (
    <Press
      ref={ref}
      label={spoken ?? label}
      state={{ disabled }}
      onPress={disabled ? undefined : onPress}
      style={[
        styles.button,
        {
          minHeight: touchTarget[platform].size,
          borderRadius: platform === "ios" ? look.borderRadius : radius.pill,
          backgroundColor: look.backgroundColor,
          borderColor: look.borderColor,
          borderWidth: look.borderWidth,
          opacity: disabled ? disabledOpacity : 1,
        },
      ]}
    >
      {leading}
      <HumText type="body" color={look.color} style={styles.strong}>
        {label}
      </HumText>
    </Press>
  );
}

/** `Page 42 · Maintenance schedule`: ink and underlined, a full target tall. */
export function SourceLink({
  text,
  onPress,
}: {
  text: string;
  onPress?: () => void;
}) {
  const { colors, platform } = useShell();
  if (!onPress)
    return (
      <HumText type="body" color={colors.textSecondary}>
        {text}
      </HumText>
    );
  return (
    <Press
      label={text}
      role="link"
      onPress={onPress}
      style={[styles.link, { minHeight: touchTarget[platform].size }]}
    >
      <HumText type="body" color={colors.textPrimary} style={styles.underline}>
        {text}
      </HumText>
    </Press>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  chip: {
    alignSelf: "flex-start",
    justifyContent: "center",
    paddingHorizontal: spacing.unit + 2,
    borderRadius: radius.xs,
    borderWidth: 1,
  },
  card: { padding: spacing.md, gap: spacing.sm },
  value: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  struck: { textDecorationLine: "line-through" },
  button: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  strong: { fontWeight: "600" },
  link: { justifyContent: "center", alignSelf: "flex-start" },
  underline: { textDecorationLine: "underline" },
});
