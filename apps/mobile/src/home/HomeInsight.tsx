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
import { ActionButton } from "../shell/action-button";
import { HumText, useShell } from "../shell/ui";
import { HomeCard } from "./HomeParts";
import { Line } from "./HomeWidgets";
import { homeInsightView } from "./insight.ts";
import type { PhoneHome } from "./phone-home.ts";

interface HomeInsightActions {
  /** Opens the jobs behind the change, on the dates observed. */
  onOpenJobs: (dates: BacklogRange) => void;
  /** Opens Backlog in Reports on the dates observed. */
  onOpenReport?: ((dates: BacklogRange) => void) | undefined;
  /** Null asks about now, while the change is out of date. */
  onAsk?: ((dates: BacklogRange | null) => void) | undefined;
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
  const { colors, type } = useShell();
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
  const quiet = (words: string) => (
    <HumText
      key={words}
      type="body"
      text={type.rowMeta}
      color={colors.textSecondary}
    >
      {words}
    </HumText>
  );
  const action = (
    label: string,
    onPress: () => void,
    more: { disabled?: boolean; expanded?: boolean } = {},
  ) => (
    <ActionButton
      key={label}
      label={label}
      tone="secondary"
      size="list"
      style={styles.action}
      onPress={onPress}
      {...more}
    />
  );
  return (
    <HomeCard title={t("mobile.home.m5.insight.title")}>
      <HumText type="body" text={type.fact} color={colors.textPrimary}>
        {backlogChangeText(change, timeZone)}
      </HumText>
      {facts.map(quiet)}
      {failed}
      {staleSince === null
        ? null
        : quiet(
            t("mobile.home.m5.couldNotRefresh", {
              time: siteClock(staleSince, timeZone),
            }),
          )}
      <View style={styles.actions}>
        {action(
          explained
            ? backlogChangeCopy.closeExplain
            : backlogChangeCopy.explain,
          () => setExplained(!explained),
          { expanded: explained },
        )}
        {action(backlogChangeCopy.viewJobs, () => onOpenJobs(dates))}
        {onOpenReport
          ? action(t("mobile.home.m5.insight.report"), () =>
              onOpenReport(dates),
            )
          : null}
        {onAsk
          ? action(backlogChangeCopy.askHum, () =>
              onAsk(staleSince === null ? dates : null),
            )
          : null}
        {action(
          backlogChangeCopy.dismiss,
          () => void insight.dismiss(change.after.as_of),
          { disabled: locked },
        )}
        {action(backlogChangeCopy.hide, () => void insight.setHidden(true), {
          disabled: locked,
        })}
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
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  action: { flexGrow: 1 },
});
