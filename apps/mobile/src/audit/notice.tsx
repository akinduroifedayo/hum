import { humTheme, radius, shadows, spacing } from "@hum/tokens";
import { StyleSheet, View } from "react-native";
import { useBottomInset, useTopInset } from "../shell/frame";
import { Icon } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import type { AwayNotice } from "./away.ts";
import { exporting } from "./copy.ts";

/**
 * A background export finished while the person was away from the Audit
 * trail (DESIGN.md #56, `56-23` C and D): a Snackbar on Android, a banner at
 * the top on iOS. Ready offers `Download`; both stay until dismissed.
 */
export function ExportNotice({
  notice,
  androidBottom,
  onDownload,
  onDismiss,
}: {
  notice: AwayNotice;
  androidBottom: number;
  onDownload: () => void;
  onDismiss: () => void;
}) {
  const { colors, scheme, platform } = useShell();
  const topInset = useTopInset();
  const bottomInset = useBottomInset();
  const ios = platform === "ios";
  const dark = scheme === "dark";
  // Android's Snackbar is the inverse surface; iOS's banner is a raised card.
  const snack = dark ? humTheme.light : humTheme.dark;
  const ink = ios ? colors : snack;
  const text =
    notice.kind === "ready"
      ? exporting.readyBanner
      : `${exporting.failedTitle}. ${exporting.failedBody}`;
  const size = touchTarget[platform].size;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.notice,
        ios
          ? {
              top: topInset + spacing.sm,
              backgroundColor: dark ? colors.surface : colors.surfaceElevated,
              borderColor: colors.hairline,
              borderWidth: StyleSheet.hairlineWidth,
              boxShadow: dark ? undefined : shadows.light.float,
            }
          : {
              bottom: Math.max(androidBottom, bottomInset + spacing.lg),
              backgroundColor: dark
                ? snack.surfaceSubtle
                : snack.surfaceElevated,
              boxShadow: dark ? undefined : shadows.light.float,
            },
      ]}
    >
      <HumText type="body" color={ink.textPrimary} style={styles.fill}>
        {text}
      </HumText>
      {notice.kind === "ready" ? (
        <Press
          label={exporting.readyAction}
          onPress={onDownload}
          style={[styles.action, { minHeight: size }]}
        >
          <HumText type="body" color={ink.textPrimary} style={styles.strong}>
            {exporting.readyAction}
          </HumText>
        </Press>
      ) : null}
      <Press
        label={exporting.dismiss}
        onPress={onDismiss}
        style={[styles.close, { width: size, height: size }]}
      >
        <Icon name="close" size={20} color={ink.textSecondary} />
      </Press>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strong: { fontWeight: "600" },
  notice: {
    position: "absolute",
    left: spacing.lg,
    right: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    paddingLeft: spacing.lg,
    paddingVertical: spacing.unit,
    borderRadius: radius.md,
  },
  action: { justifyContent: "center", paddingHorizontal: spacing.unit },
  close: { alignItems: "center", justifyContent: "center" },
});
