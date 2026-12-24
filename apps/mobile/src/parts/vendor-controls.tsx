import { radius, spacing } from "@hum/tokens";
import type { ReactNode } from "react";
import { Pressable, StyleSheet } from "react-native";
import { HumText, useShell } from "../shell/ui";

export function VendorButton({
  children,
  onPress,
  disabled = false,
}: {
  children: ReactNode;
  onPress: () => void;
  disabled?: boolean;
}) {
  const { colors } = useShell();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        vendorStyles.button,
        { borderColor: colors.hairlineStrong, opacity: disabled ? 0.5 : 1 },
      ]}
    >
      <HumText type="row-title" color={colors.textPrimary}>
        {children}
      </HumText>
    </Pressable>
  );
}

export function VendorNote({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  const { colors } = useShell();
  return (
    <HumText
      accessibilityLiveRegion="polite"
      accessibilityRole={error ? "alert" : undefined}
      type="meta"
      color={colors.textSecondary}
    >
      {children}
    </HumText>
  );
}

export const vendorStyles = StyleSheet.create({
  body: { gap: spacing.sm },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.sm,
  },
  card: {
    borderWidth: 1,
    borderRadius: radius.sm,
    padding: spacing.md,
    gap: spacing.sm,
  },
  button: {
    borderWidth: 1,
    borderRadius: radius.sm,
    minHeight: 48,
    justifyContent: "center",
    padding: spacing.sm,
    flexShrink: 1,
  },
});
