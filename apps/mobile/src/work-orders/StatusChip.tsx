import { t } from "@hum/i18n/mobile";
import {
  readinessCheckLabels,
  type StartReadiness,
  type WorkOrderStatus,
  workOrderStatusLabels,
} from "@hum/session";
import { iconSize, radius, spacing, workOrderStatusIcon } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { Icon, type IconName } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import { workOrderCopy } from "./copy.ts";
import { StatusLine } from "./next/kit";
import { statusColor } from "./next/status.ts";

/**
 * The status chip's shape: a 14px icon before the word, 6pt radius. The new
 * look has no pill and no fill, only the icon and the word.
 */
function Chip({
  icon,
  label,
  color,
  amber = false,
}: {
  icon: IconName;
  label: string;
  color: string;
  amber?: boolean;
}) {
  const { colors, look } = useShell();
  if (look === "next")
    return <StatusLine size="row" icon={icon} label={label} color={color} />;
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
      <Icon name={icon} size={iconSize.compact} color={color} />
      <HumText type="meta" color={color} style={styles.label}>
        {label}
      </HumText>
    </View>
  );
}

export function StatusChip({ status }: { status: WorkOrderStatus }) {
  const { colors, look } = useShell();
  const amber = status === "on_hold";
  const color =
    look === "next"
      ? statusColor(colors, status)
      : amber
        ? colors.amberText
        : status === "in_progress"
          ? colors.textPrimary
          : status === "cancelled"
            ? colors.textMuted
            : colors.textSecondary;
  return (
    <Chip
      icon={workOrderStatusIcon[status]}
      label={workOrderStatusLabels[status]}
      color={color}
      amber={amber}
    />
  );
}

/** An unmet readiness check, beside the status (DESIGN.md *Readiness (#159)* › Pill). */
export function NotReadyChip() {
  const { colors } = useShell();
  return (
    <Chip
      icon="warning"
      label={workOrderCopy.notReady}
      color={colors.amberText}
      amber
    />
  );
}

/** A row names the check that can stop Start first. Its spoken label lists every check. */
export function ReadinessPreview({ start }: { start: StartReadiness }) {
  const { colors } = useShell();
  if (start.kind === "ready") return null;
  const blocked = start.kind === "blocked";
  const first = blocked ? "permit_or_lockout" : start.unmet[0];
  if (!first) return null;
  const more = start.unmet.length - 1;
  return (
    <View
      style={{ flexDirection: "row", gap: spacing.unit, alignItems: "center" }}
    >
      <Icon
        name={blocked ? "lock" : "warning"}
        size={15}
        color={colors.amberText}
      />
      <HumText type="meta" color={colors.amberText} style={{ flexShrink: 1 }}>
        {t("mobile.work-orders.TodayScreen.TodayCard.unmet", {
          readinessCheckLabels: readinessCheckLabels[first],
        })}
        {more ? t("mobile.workQueue.otherChecks", { count: more }) : null}
      </HumText>
    </View>
  );
}

/** A running timer: the `timer` icon marks it (DESIGN.md Icons, Time). */
export function TimerRunningChip() {
  const { colors } = useShell();
  return (
    <Chip
      icon="timer"
      label={t("mobile.work-orders.HoldSection.PhoneTimeStrip.7")}
      color={colors.textPrimary}
    />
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
