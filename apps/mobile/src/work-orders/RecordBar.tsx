import { t } from "@hum/i18n/mobile";
import { spokenText } from "@hum/session";
import { phoneSizes, phoneType, spacing } from "@hum/tokens";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeWidth, useTopInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { BarPill } from "../shell/parts";
import { shellSyncPill } from "../shell/sync.ts";
import { HumText, Press, useShell, useShellStatus } from "../shell/ui";
import { BackControl, MoreControl } from "../sites/ui";
import { recordBarControls, recordBarFit } from "./record-view.ts";

/** Where this record's ID goes, and how much of the sync pill shows. */
export function useRecordBarFit({
  code,
  ask,
  sections,
  more,
}: {
  code: string | null;
  ask: boolean;
  sections?: boolean;
  more: boolean;
}) {
  const { platform, fontScale } = useShell();
  const { sync } = useShellStatus();
  const width = useSafeWidth();
  return recordBarFit({
    platform,
    fontScale,
    width,
    code,
    pill: shellSyncPill(sync),
    ask,
    sections,
    more,
  });
}

/** The ID, in the bar or on the line above the title. */
export function RecordCode({
  code,
  given = true,
}: {
  code: string;
  /** False while the words stand in for an ID Hum hasn't given yet. */
  given?: boolean;
}) {
  const { colors, platform } = useShell();
  return (
    <HumText
      type="body"
      text={phoneType[platform].status}
      mono={given}
      color={given ? colors.textSecondary : colors.textMuted}
      accessibilityLabel={spokenText(code)}
    >
      {code}
    </HumText>
  );
}

/** The record's top bar: Back, the ID when it fits whole, then its controls. */
export function RecordBar({
  code,
  fit,
  back,
  ask,
  onSections,
  onMore,
  moreLabel = t("mobile.work-orders.WorkOrdersScreen.more"),
}: {
  code: string;
  fit: ReturnType<typeof recordBarFit>;
  back: { label: string; onPress: () => void };
  ask: ReactNode;
  /** Null where the page has no sections to go to. */
  onSections: (() => void) | null;
  onMore: (() => void) | null;
  moreLabel?: string;
}) {
  const { colors, platform } = useShell();
  const { sync } = useShellStatus();
  const topInset = useTopInset();
  const ios = platform === "ios";
  const pill = shellSyncPill(sync);
  const at = recordBarControls[platform];
  const id = fit.id === "bar" ? <RecordCode code={code} /> : null;
  return (
    <View
      style={[
        styles.bar,
        {
          gap: recordBarControls.gap,
          paddingTop: topInset,
          minHeight: topInset + phoneSizes.recordBar[platform],
          paddingLeft: at.padX,
          paddingRight: at.padX + at.endPad,
        },
      ]}
    >
      {ios && id ? (
        <View pointerEvents="none" style={[styles.centre, { top: topInset }]}>
          {id}
        </View>
      ) : null}
      <View style={styles.start}>
        <BackControl {...back} step="chevron" />
        {ios ? null : id}
      </View>
      {pill ? <BarPill fit={fit.pill} pill={pill} /> : null}
      <View style={styles.controls}>
        {ask}
        {onSections ? (
          <Press
            label={t("mobile.assetSections.go")}
            onPress={onSections}
            style={[
              styles.sections,
              {
                width: recordBarControls.sections,
                height: recordBarControls.sections,
              },
            ]}
          >
            <Icon name="contents" color={colors.textPrimary} size={22} />
          </Press>
        ) : null}
        {onMore ? <MoreControl label={moreLabel} onPress={onMore} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
  },
  centre: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  start: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  controls: { flexDirection: "row", alignItems: "center" },
  sections: {
    alignItems: "center",
    justifyContent: "center",
  },
});
