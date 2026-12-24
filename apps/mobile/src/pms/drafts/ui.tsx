import { disabledOpacity, spacing } from "@hum/tokens";
import type { ReactNode, Ref } from "react";
import type { HostInstance } from "react-native";
import { StyleSheet, View } from "react-native";
import { fieldBox } from "../../auth/look.ts";
import { buttonLook } from "../../primitives.ts";
import { Icon } from "../../shell/icons";
import { touchTarget } from "../../shell/layout.ts";
import { HumText, Press, useShell } from "../../shell/ui";
import { Panel, StatusLine } from "../../work-orders/blocks";

// The parts of Hum's draft review (#525): the AI mark, a value and its
// field, a row's buttons and its source link.

/** `AI` or `AI · 10`: spoken as part of the field's name, never alone. */
export function AiMark({ label }: { label: string }) {
  const { colors } = useShell();
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <StatusLine
        size="row"
        icon="sparkles"
        label={label}
        color={colors.focus}
      />
    </View>
  );
}

/** One field of the draft, or one thing Hum says about it, in its own card. */
export function DraftCard({ children }: { children: ReactNode }) {
  return (
    <Panel>
      <View style={styles.card}>{children}</View>
    </Panel>
  );
}

/**
 * A field's value. `struck` is a cleared value with no field around it,
 * `empty` the field of `No support found`. With `onPress` the value opens
 * its editor.
 */
export function DraftValue({
  text,
  look,
  spoken,
  onPress,
}: {
  text: string;
  look: "plain" | "struck" | "empty";
  spoken?: string;
  onPress?: () => void;
}) {
  const { colors, platform } = useShell();
  const body = (
    <>
      <HumText
        type="body-large"
        color={look === "plain" ? colors.textPrimary : colors.textSecondary}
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
    look !== "struck" && [fieldBox(colors, platform, {}), styles.field],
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
          borderRadius: look.borderRadius,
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
  card: { padding: spacing.lg, gap: spacing.sm },
  field: { paddingHorizontal: spacing.md },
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
