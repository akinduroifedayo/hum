import { t } from "@hum/i18n/mobile";
import {
  type BacklogChange,
  backlogChangeCopy,
  backlogChangeFacts,
  backlogChangeText,
  backlogPlaceText,
  siteClock,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState, useSyncExternalStore } from "react";
import { StyleSheet, View } from "react-native";
import { TextButton } from "../auth/ui";
import type { BacklogRange } from "../backlog/api.ts";
import { HumText, useShell } from "../shell/ui";
import { HomeCard, HomeLink } from "./HomeCards";
import { Line } from "./HomeWidgets";
import { homeInsightView } from "./insight.ts";
import type { PhoneHome } from "./phone-home.ts";

export interface HomeInsightActions {
  /** Opens the jobs behind the change, on the dates observed. */
  onOpenJobs: (dates: BacklogRange) => void;
  /** Opens Backlog in Reports on the dates observed. */
  onOpenReport?: ((dates: BacklogRange) => void) | undefined;
  /** Null asks without a date, while the change is out of date. */
  onAsk?: ((from: string | null) => void) | undefined;
}

/** A recorded Backlog change worth a look. The site's warnings never depend on it. */
export function HomeInsight({
  home: { monitor, insight },
  timeZone,
  online,
  onOpenJobs,
  onOpenReport,
  onAsk,
}: {
  home: Pick<PhoneHome, "monitor" | "insight">;
  timeZone: string;
  online: boolean;
} & HomeInsightActions) {
  const { colors } = useShell();
  const [explained, setExplained] = useState(false);
  const shown = useSyncExternalStore(monitor.subscribe, monitor.current);
  const state = useSyncExternalStore(insight.subscribe, insight.state);
  const { change, hidden, staleSince } = homeInsightView(shown, state);
  const locked = !online || state.work === "busy";
  const failed =
    state.work === "failed" ? (
      <View accessibilityLiveRegion="assertive">
        <Line tone="amber" text={backlogChangeCopy.requestFailed} />
      </View>
    ) : null;
  if (!change)
    return hidden ? (
      <View style={styles.tight}>
        <TextButton
          label={backlogChangeCopy.show}
          align="start"
          disabled={locked}
          onPress={() => void insight.setHidden(false)}
        />
        {failed}
      </View>
    ) : null;
  const dates = { from: change.before.as_of, to: change.after.as_of };
  const where = placeOfChange(change);
  const facts = explained
    ? backlogChangeFacts(change, timeZone).slice(1)
    : where
      ? [where]
      : [];
  return (
    <HomeCard title={t("mobile.home.m5.insight.title")}>
      <HumText type="body" color={colors.textPrimary}>
        {backlogChangeText(change, timeZone)}
      </HumText>
      {facts.map((fact) => (
        <HumText key={fact} type="body" color={colors.textSecondary}>
          {fact}
        </HumText>
      ))}
      <View>
        <HomeLink
          label={
            explained
              ? backlogChangeCopy.closeExplain
              : backlogChangeCopy.explain
          }
          expanded={explained}
          onPress={() => setExplained(!explained)}
        />
        <HomeLink
          label={backlogChangeCopy.viewJobs}
          onPress={() => onOpenJobs(dates)}
        />
        {onOpenReport ? (
          <HomeLink
            label={t("mobile.home.m5.insight.report")}
            onPress={() => onOpenReport(dates)}
          />
        ) : null}
        {onAsk ? (
          <HomeLink
            icon="comment"
            label={backlogChangeCopy.askHum}
            onPress={() => onAsk(staleSince === null ? dates.from : null)}
          />
        ) : null}
      </View>
      {failed}
      {staleSince === null ? null : (
        <HumText type="meta" color={colors.textSecondary}>
          {t("mobile.home.m5.couldNotRefresh", {
            time: siteClock(staleSince, timeZone),
          })}
        </HumText>
      )}
      <View style={styles.actions}>
        <TextButton
          label={backlogChangeCopy.dismiss}
          disabled={locked}
          onPress={() => void insight.dismiss(change.after.as_of)}
        />
        <TextButton
          label={backlogChangeCopy.hide}
          disabled={locked}
          onPress={() => void insight.setHidden(true)}
        />
      </View>
    </HomeCard>
  );
}

function placeOfChange({ attribution }: BacklogChange): string | null {
  if (attribution.state === "withheld") return backlogChangeCopy.withheld;
  const [largest] = attribution.places;
  return largest ? backlogPlaceText(largest) : null;
}

const styles = StyleSheet.create({
  tight: { gap: spacing.sm },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.lg,
  },
});
