import { t } from "@hum/i18n/mobile";
import { spokenText } from "@hum/session";
import { phoneSizes, radius, spacing } from "@hum/tokens";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { TextButton } from "../auth/ui";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, useShell } from "../shell/ui";
import { Panel, PanelRow } from "../work-orders/blocks";
import type { FirstWeekActions } from "./FirstWeekParts";
import type { Waiting } from "./model.ts";

/** A line of words to come, as tall as the words. */
function Bone({ height, width }: { height: number; width: `${number}%` }) {
  const { colors } = useShell();
  return (
    <View style={[styles.line, { height }]}>
      <View
        style={[styles.bone, { width, backgroundColor: colors.skeleton }]}
      />
    </View>
  );
}

/** A step to come: its mark, its title and its fact. */
function StepBones({ width }: { width: `${number}%` }) {
  const { colors, type, fontScale } = useShell();
  const title = type.rowTitle.lineHeight * fontScale;
  return (
    <View testID="first-week-bone" style={styles.step}>
      <View style={[styles.line, { height: title }]}>
        <View style={[styles.mark, { backgroundColor: colors.skeleton }]} />
      </View>
      <View style={styles.words}>
        <Bone height={title} width={width} />
        <Bone height={type.rowMeta.lineHeight * fontScale} width="80%" />
      </View>
    </View>
  );
}

/** What a screen reader meets as one thing. */
function Loading({ children }: { children: ReactNode }) {
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={spokenText(t("mobile.firstWeek.loading"))}
      accessibilityState={{ busy: true }}
    >
      {children}
    </View>
  );
}

function Failed({
  retrying,
  onRetry,
}: { retrying: boolean } & Pick<FirstWeekActions, "onRetry">) {
  const { colors } = useShell();
  return (
    <>
      <HumText
        type="body-large"
        color={colors.textPrimary}
        accessibilityLiveRegion="polite"
      >
        {t("mobile.firstWeek.failed")}
      </HumText>
      <TextButton
        label={t("mobile.firstWeek.tryAgain")}
        align="start"
        busy={retrying}
        onPress={onRetry}
      />
    </>
  );
}

/** Today's card for a list this phone knows of and hasn't got. */
export function WaitingCard({
  waiting,
  retrying,
  onSeeAll,
  onRetry,
}: {
  waiting: Exclude<Waiting, "offline">;
  retrying: boolean;
  onSeeAll: () => void;
} & Pick<FirstWeekActions, "onRetry">) {
  const { colors, type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const title = (
    <HumText
      type="body-large"
      text={{ ...type.rowTitle, fontWeight: "600" }}
      color={colors.textPrimary}
      accessibilityRole="header"
      style={large ? null : styles.fill}
    >
      {t("mobile.firstWeek.title")}
    </HumText>
  );
  if (waiting === "failed")
    return (
      <Panel>
        <View style={styles.head}>{title}</View>
        <View style={styles.body}>
          <Failed retrying={retrying} onRetry={onRetry} />
        </View>
      </Panel>
    );
  return (
    <Panel>
      <View style={[styles.head, large && styles.stacked]}>
        {title}
        <View style={large ? null : styles.count}>
          <Bone height={type.rowMeta.lineHeight * fontScale} width="100%" />
        </View>
      </View>
      <Loading>
        <View style={styles.body}>
          <StepBones width="55%" />
          <View style={[styles.button, { backgroundColor: colors.skeleton }]} />
        </View>
      </Loading>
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

/** The page of all six before it has them. */
export function WaitingSteps({
  waiting,
  retrying,
  onRetry,
}: {
  waiting: Waiting;
  retrying: boolean;
} & Pick<FirstWeekActions, "onRetry">) {
  const { colors } = useShell();
  if (waiting === "failed")
    return <Failed retrying={retrying} onRetry={onRetry} />;
  if (waiting === "offline")
    return (
      <HumText type="body-large" color={colors.textPrimary}>
        {t("mobile.firstWeek.failed")}
      </HumText>
    );
  return (
    <Loading>
      <Panel>
        {(["45%", "38%", "42%", "60%", "64%", "50%"] as const).map((width) => (
          <View key={width} style={styles.row}>
            <StepBones width={width} />
          </View>
        ))}
      </Panel>
    </Loading>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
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
  count: { width: 72 },
  body: { padding: phoneSizes.panel.padding, gap: spacing.md },
  row: { minHeight: 56, padding: phoneSizes.panel.padding },
  step: { flexDirection: "row", gap: spacing.md },
  words: { flex: 1, gap: 2 },
  line: { justifyContent: "center" },
  mark: { width: 20, height: 20, borderRadius: radius.pill },
  bone: { height: 12, borderRadius: radius.sm },
  button: {
    height: phoneSizes.check.buttonHeight,
    borderRadius: phoneSizes.check.buttonRadius,
  },
});
