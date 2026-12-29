import { t } from "@hum/i18n/mobile";
import { spokenText } from "@hum/session";
import { phoneSizes, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { TextButton } from "../auth/ui";
import { ActionButton } from "../shell/action-button";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import { Panel, PanelRow } from "../work-orders/blocks";
import {
  type FirstWeekActions,
  ImportRow,
  StepWords,
  useArriving,
} from "./FirstWeekParts";
import { StepSuggestion, type Suggested } from "./FirstWeekSuggestion";
import type { FirstWeekView } from "./model.ts";

/** The list on Today: the count, the next step and its button (#1517). */
export function FirstWeekCard({
  view: { rows, count, next, end },
  server,
  filled,
  arriving,
  suggested,
  onSeeAll,
  onOpen,
  onHide,
  onRetry,
}: {
  view: FirstWeekView;
  server: string;
  /** Home has no filled button before this one. */
  filled: boolean;
  /** The person comes back from the tab its button opened. */
  arriving: boolean;
  suggested: Suggested;
  onSeeAll: () => void;
} & Omit<FirstWeekActions, "onSkip">) {
  const { colors, type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const at = useArriving(arriving);
  // An unknown step may be the next one, so the card says it didn't load.
  const shown = next ?? rows.find((row) => row.state === "unknown") ?? null;
  return (
    <Panel>
      <View style={[styles.head, large && styles.stacked]}>
        <HumText
          type="body-large"
          text={{ ...type.rowTitle, fontWeight: "600" }}
          color={colors.textPrimary}
          accessibilityRole="header"
          ref={shown?.next ? undefined : at}
          style={large ? null : styles.fill}
        >
          {t("mobile.firstWeek.title")}
        </HumText>
        {count ? (
          <HumText
            type="body"
            text={type.rowMeta}
            tabular
            color={colors.textSecondary}
            style={large ? null : styles.count}
          >
            {count}
          </HumText>
        ) : null}
      </View>
      {end === "finished" ? (
        <View style={styles.body}>
          {rows.map((row) => (
            <View
              key={row.step}
              accessible
              accessibilityLabel={spokenText(row.spoken)}
              style={styles.step}
            >
              <StepWords row={row} />
            </View>
          ))}
          <HumText type="body-large" color={colors.textPrimary}>
            {t("mobile.firstWeek.finished")}
          </HumText>
        </View>
      ) : end === "only-skipped" ? (
        <View style={styles.body}>
          <HumText type="body-large" color={colors.textPrimary}>
            {t("mobile.firstWeek.onlySkipped")}
          </HumText>
          <ActionButton
            label={t("mobile.firstWeek.hide")}
            tone="secondary"
            size="list"
            onPress={() => onHide(true)}
          />
        </View>
      ) : shown ? (
        <View
          style={[
            styles.body,
            shown.next ? { backgroundColor: colors.focusBg } : null,
          ]}
        >
          <View
            accessible
            accessibilityLabel={spokenText(shown.spoken)}
            style={styles.step}
          >
            <StepWords row={shown} />
          </View>
          {shown.next ? <StepSuggestion suggested={suggested} /> : null}
          {shown.next ? (
            <ActionButton
              ref={at}
              label={shown.button}
              tone={filled ? "primary" : "secondary"}
              size="list"
              onPress={() => onOpen(shown.step)}
            />
          ) : (
            <TextButton
              label={t("mobile.firstWeek.tryAgain")}
              align="start"
              onPress={onRetry}
            />
          )}
        </View>
      ) : null}
      {next?.step === "data" ? <ImportRow server={server} /> : null}
      <PanelRow label={t("mobile.firstWeek.seeAll")} onPress={onSeeAll}>
        <HumText
          type="body-large"
          color={colors.textPrimary}
          style={styles.fill}
        >
          {t("mobile.firstWeek.seeAll")}
        </HumText>
        <Icon name="chevron-right" size={16} color={colors.textMuted} />
      </PanelRow>
    </Panel>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: spacing.md,
    padding: phoneSizes.panel.padding,
  },
  stacked: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: spacing.unit,
  },
  count: { flexShrink: 1, textAlign: "right" },
  body: { padding: phoneSizes.panel.padding, gap: spacing.md },
  step: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  fill: { flex: 1 },
});
