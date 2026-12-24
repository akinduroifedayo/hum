import { t } from "@hum/i18n/mobile";
import { iconSize, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { Tag } from "../asset-types/ui";
import { PrimaryButton } from "../auth/ui";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import { Panel, StatusLine } from "./blocks";
import { estimateText } from "./week-hours.ts";
import { readingLook } from "./week-pm-phone.ts";

// The lines a PM adds to a phone row or sheet (#533): its kind, its
// on-time reading and its reason.

/**
 * `On time` / `Early here` / `Late here` with its icon, then the reason
 * line. With no forecast, one muted line with the `no-forecast` icon,
 * never amber. A reading is never colour alone.
 */
export function PmReading({
  reading,
  status,
  reason,
  noForecast,
}: {
  reading: "on_time" | "early" | "late" | null;
  status: string | null;
  reason: string | null;
  noForecast: boolean;
}) {
  const { colors } = useShell();
  const look = readingLook({ reading, noForecast });
  return (
    <>
      {status && look && !noForecast ? (
        <StatusLine
          icon={look.icon}
          label={status}
          color={colors[look.textTone]}
          size="row"
        />
      ) : null}
      {reason ? (
        <Tag icon={noForecast ? "no-forecast" : undefined} label={reason} />
      ) : null}
    </>
  );
}

/**
 * A row's head: the kind (`PM`, `Meter PM`, `2 PMs on one asset`, with the
 * `pm-schedule` icon; other work its type, no icon) and the estimate.
 */
export function KindLine({
  kind,
  pm,
  hours,
}: {
  kind: string;
  pm: boolean;
  hours: number;
}) {
  const { colors, type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  return (
    <View style={[styles.head, large && styles.stacked]}>
      <View style={large ? undefined : styles.fill}>
        <Tag icon={pm ? "pm-schedule" : undefined} label={kind} />
      </View>
      {/* The estimate stays whole: beside the kind, under it at large text. */}
      <HumText
        type="meta"
        text={type.rowMeta}
        tabular
        color={colors.textSecondary}
      >
        {estimateText(hours)}
      </HumText>
    </View>
  );
}

/**
 * The amber not-ready line: the Hum warning icon, then the unmet checks.
 * DESIGN.md › Icons for every status and reason: never a text glyph.
 */
export function NotReadyLine({ labels }: { labels: readonly string[] }) {
  const { colors } = useShell();
  return (
    <StatusLine
      icon="warning"
      label={t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.5", {
        join: labels.join(", "),
      })}
      color={colors.amberText}
      size="row"
    />
  );
}

/**
 * The week couldn't load and nothing is held: `Load failed`, what happened,
 * and `Try again` with the `sync` icon.
 */
export function WeekLoadFailed({ onRetry }: { onRetry: () => void }) {
  const { colors, type } = useShell();
  return (
    <Panel kind="lead">
      <StatusLine
        icon="alert"
        label={t("mobile.week-pm.loadFailedPill")}
        color={colors.redlineText}
      />
      <HumText
        type="title-section"
        accessibilityRole="header"
        color={colors.textPrimary}
      >
        {t("mobile.week-pm.loadFailedTitle")}
      </HumText>
      <HumText type="body" text={type.fact} color={colors.textSecondary}>
        {t("mobile.week-pm.loadFailedBody")}
      </HumText>
      <PrimaryButton
        tone="secondary"
        label={t("mobile.week-pm.tryAgain")}
        leading={
          <Icon name="sync" size={iconSize.small} color={colors.textPrimary} />
        }
        onPress={onRetry}
      />
    </Panel>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  head: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  stacked: { flexDirection: "column", gap: 0 },
});
