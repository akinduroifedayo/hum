import { t } from "@hum/i18n/mobile";
import {
  readinessCheckLabels,
  type StartReadiness,
  type WorkOrderStatus,
  workOrderStatusLabels,
} from "@hum/session";
import { spacing, workOrderStatusIcon } from "@hum/tokens";
import { View } from "react-native";
import { Icon, type IconName } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import { StatusLine } from "./blocks";
import { workOrderCopy } from "./copy.ts";
import { listStatusLook, statusLook } from "./status-color.ts";

/**
 * The status chip's shape: a 14px icon before the word, 6pt radius. No pill
 * and no fill: only the icon and the word.
 */
function Chip({
  icon,
  label,
  color,
  iconColor,
}: {
  icon: IconName;
  label: string;
  color: string;
  iconColor?: string;
}) {
  return (
    <StatusLine
      size="row"
      icon={icon}
      label={label}
      color={color}
      iconColor={iconColor}
    />
  );
}

export function StatusChip({
  status,
  list = false,
}: {
  status: WorkOrderStatus;
  /** On a work list row. */
  list?: boolean;
}) {
  const { colors } = useShell();
  const look = (list ? listStatusLook : statusLook)(colors, status);
  return (
    <Chip
      icon={workOrderStatusIcon[status]}
      label={workOrderStatusLabels[status]}
      {...look}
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
