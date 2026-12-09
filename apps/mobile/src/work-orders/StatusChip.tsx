import { type WorkOrderStatus, workOrderStatusLabels } from "@hum/session";
import { iconSize, radius, spacing, workOrderStatusIcon } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";

export function StatusChip({ status }: { status: WorkOrderStatus }) {
  const { colors } = useShell();
  const amber = status === "on_hold";
  const color = amber
    ? colors.amberText
    : status === "in_progress"
      ? colors.textPrimary
      : status === "cancelled"
        ? colors.textMuted
        : colors.textSecondary;
  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: amber ? colors.amberBg : undefined,
          borderColor: amber ? "transparent" : colors.hairline,
        },
      ]}
    >
      <Icon
        name={workOrderStatusIcon[status]}
        size={iconSize.compact}
        color={color}
      />
      <HumText type="meta" color={color} style={styles.label}>
        {workOrderStatusLabels[status]}
      </HumText>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 22,
    paddingHorizontal: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.status,
  },
  label: { fontWeight: "600" },
});
