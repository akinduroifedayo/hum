import { t } from "@hum/i18n/mobile";
import { spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { TextAction } from "../asset-types/ui";
import { HumText, useShell } from "../shell/ui";
import type { ShownInsight } from "./chart-insight-model.ts";

/** One optional observation under a chart, with its records and a way to drop it. */
export function ChartInsight({
  insight,
  chart,
  onRetry,
  onRecords,
  onDismiss,
}: {
  insight: ShownInsight;
  /** The chart's name, for a screen reader. */
  chart: string;
  onRetry: () => void;
  onRecords: (group: { key: string | null }) => void;
  onDismiss: () => void;
}) {
  const { colors } = useShell();
  if (insight.kind === "failed")
    return (
      <View style={styles.insight}>
        <View style={styles.words} accessibilityLiveRegion="polite">
          <HumText type="body" color={colors.textSecondary}>
            {t("mobile.customReport.insight.failed")}
          </HumText>
        </View>
        <View style={styles.actions}>
          <TextAction
            label={t("mobile.customReport.tryAgain")}
            onPress={onRetry}
          />
        </View>
      </View>
    );
  const { text, about, dismissal } = insight;
  return (
    <View style={styles.insight}>
      <View style={styles.words}>
        <HumText type="meta" color={colors.textSecondary}>
          {t("mobile.customReport.insight.title")}
        </HumText>
        <HumText type="body" color={colors.textPrimary}>
          {text}
        </HumText>
        {dismissal === "failed" ? (
          <View accessibilityLiveRegion="polite">
            <HumText type="body" color={colors.textSecondary}>
              {t("mobile.customReport.insight.dismissFailed")}
            </HumText>
          </View>
        ) : null}
      </View>
      <View style={styles.actions}>
        {about ? (
          <TextAction
            label={t("mobile.customReport.insight.records")}
            spoken={t("mobile.customReport.insight.recordsFor", {
              group: about.label,
            })}
            onPress={() => onRecords(about.group)}
          />
        ) : null}
        {dismissal === "saving" ? null : (
          <TextAction
            label={t("mobile.customReport.insight.dismiss")}
            spoken={t("mobile.customReport.insight.dismissFor", { chart })}
            onPress={onDismiss}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  insight: { paddingTop: spacing.sm },
  words: { gap: spacing.unit, paddingHorizontal: spacing.lg },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: spacing.sm,
  },
});
