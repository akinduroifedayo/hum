import { radius, spacing } from "@hum/tokens";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { HumText, useShell } from "../shell/ui";

export function VendorValue({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  const { colors } = useShell();
  return (
    <View>
      <HumText type="meta" color={colors.textSecondary}>
        {label}
      </HumText>
      <HumText type="row-title" mono color={colors.textPrimary}>
        {value}
      </HumText>
    </View>
  );
}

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
  pick: { minHeight: 48, justifyContent: "center" },
  button: {
    borderWidth: 1,
    borderRadius: radius.sm,
    minHeight: 48,
    justifyContent: "center",
    padding: spacing.sm,
    flexShrink: 1,
  },
  loading: { minHeight: 96 },
});
