import { t } from "@hum/i18n/mobile";
import { formatHours } from "@hum/session";
import { iconSize, radius, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { PrimaryButton } from "../auth/ui";
import { Icon } from "../shell/icons";
import { HumText, useShell } from "../shell/ui";
import { readingLook } from "./week-pm-phone.ts";

// The lines a PM adds to a phone row or sheet (#533): its kind, its
// on-time reading and its reason. Rows and sheets use 16px icons.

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
        <View style={styles.line}>
          <Icon
            name={look.icon}
            size={iconSize.small}
            color={colors[look.iconTone]}
          />
          <HumText
            type="meta"
            color={colors[look.textTone]}
            style={styles.fill}
          >
            {status}
          </HumText>
        </View>
      ) : null}
      {reason ? (
        <View style={styles.line}>
          {noForecast ? (
            <Icon
              name="no-forecast"
              size={iconSize.small}
              color={colors.textSecondary}
            />
          ) : null}
          <HumText type="meta" color={colors.textSecondary} style={styles.fill}>
            {reason}
          </HumText>
        </View>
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
  const { colors } = useShell();
  return (
    <View style={styles.head}>
      <View style={[styles.line, styles.fill]}>
        {pm ? (
          <Icon
            name="pm-schedule"
            size={iconSize.small}
            color={colors.textSecondary}
          />
        ) : null}
        <HumText type="meta" color={colors.textSecondary} style={styles.fill}>
          {kind}
        </HumText>
      </View>
      {/* The estimate stays whole beside the kind. */}
      <HumText
        type="meta"
        mono
        color={colors.textSecondary}
        lines={{ normal: 1, large: 1 }}
      >
        {t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.3", {
          formatHours: formatHours(hours),
        })}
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
    <View style={styles.line}>
      <Icon name="warning" size={iconSize.compact} color={colors.amberText} />
      <HumText type="meta" color={colors.amberText}>
        {t("mobile.work-orders.PlannerWeekScreen.PlannerWeekScreen.5", {
          join: labels.join(", "),
        })}
      </HumText>
    </View>
  );
}

/**
 * The week couldn't load and nothing is held: the redline `Load failed`
 * pill, what happened, and `Try again` with the `sync` icon.
 */
export function WeekLoadFailed({ onRetry }: { onRetry: () => void }) {
  const { colors } = useShell();
  return (
    <View style={styles.failed}>
      <View style={[styles.pill, { backgroundColor: colors.redlineBg }]}>
        {/* The pill stays one short word. */}
        <HumText
          type="meta"
          color={colors.redlineText}
          lines={{ normal: 1, large: 1 }}
        >
          {t("mobile.week-pm.loadFailedPill")}
        </HumText>
      </View>
      <HumText
        type="title-section"
        accessibilityRole="header"
        color={colors.textPrimary}
      >
        {t("mobile.week-pm.loadFailedTitle")}
      </HumText>
      <HumText type="body" color={colors.textSecondary}>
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
    </View>
  );
}

const styles = StyleSheet.create({
  failed: { gap: spacing.sm, paddingVertical: spacing.md },
  pill: {
    alignSelf: "flex-start",
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  fill: { flex: 1 },
  line: { flexDirection: "row", alignItems: "flex-start", gap: spacing.unit },
  head: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
});
