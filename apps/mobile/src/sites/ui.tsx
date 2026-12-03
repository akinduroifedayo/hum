import { disabledOpacity, spacing } from "@hum/tokens";
import { useEffect } from "react";
import { BackHandler, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, type IconName } from "../shell/icons";
import { touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { noConnection } from "./copy.ts";

/** Android's back button runs `onBack` while the screen is open. */
export function useBack(onBack: () => void) {
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);
}

/** A cobalt header button: `Back`, `Cancel`, `Save`, `New site`. 45% when it takes no press. */
export function BarButton({
  label,
  icon,
  strong = false,
  disabled = false,
  align = "start",
  onPress,
}: {
  label: string;
  icon?: IconName;
  strong?: boolean;
  disabled?: boolean;
  align?: "start" | "end";
  onPress: () => void;
}) {
  const { colors, platform } = useShell();
  return (
    <Press
      label={label}
      state={{ disabled }}
      onPress={disabled ? undefined : onPress}
      style={[
        styles.barButton,
        align === "end" ? styles.toEnd : styles.toStart,
        {
          minHeight: touchTarget[platform].size,
          opacity: disabled ? disabledOpacity : 1,
        },
      ]}
    >
      {icon ? <Icon name={icon} size={22} color={colors.focus} /> : null}
      <HumText
        type="body-large"
        color={colors.focus}
        maxScale={platform === "ios" ? 1 : undefined}
        style={strong && styles.strong}
      >
        {label}
      </HumText>
    </Press>
  );
}

/** Android's top app bar icon button: back arrow or close. */
export function BarIcon({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: IconName;
  onPress: () => void;
}) {
  const { colors } = useShell();
  return (
    <Press label={label} onPress={onPress} style={styles.barIcon}>
      <Icon name={icon} color={colors.textPrimary} />
    </Press>
  );
}

/**
 * iOS navigation bar (side buttons, centred title) or Android top app bar
 * (icon, title, action), below the status bar.
 */
export function ScreenBar({
  title,
  leading,
  trailing,
}: {
  /** Shown in the bar; null when the screen has its own large title. */
  title: string | null;
  leading: React.ReactNode;
  trailing?: React.ReactNode;
}) {
  const { colors, platform } = useShell();
  const insets = useSafeAreaInsets();
  const ios = platform === "ios";
  return (
    <View
      style={[
        ios ? styles.iosBar : styles.androidBar,
        { paddingTop: insets.top + (ios ? 0 : spacing.sm) },
      ]}
    >
      <View style={ios ? styles.iosSide : null}>{leading}</View>
      {title ? (
        <HumText
          type={ios ? "title-section" : "title-page"}
          color={colors.textPrimary}
          accessibilityRole="header"
          numberOfLines={1}
          maxScale={ios ? 1 : undefined}
          style={[styles.fill, ios ? styles.centre : styles.androidTitle]}
        >
          {title}
        </HumText>
      ) : (
        <View style={styles.fill} />
      )}
      <View style={ios ? [styles.iosSide, styles.end] : styles.androidEnd}>
        {trailing}
      </View>
    </View>
  );
}

/** 50-14: a full-width strip under the header, `No connection.` in bold then the rule. */
export function NoConnectionBanner() {
  const { colors, scheme } = useShell();
  const lead = `${noConnection.title} `;
  return (
    <View
      accessible
      accessibilityLiveRegion="polite"
      style={[
        styles.banner,
        {
          backgroundColor:
            scheme === "dark" ? colors.surface : colors.surfaceSubtle,
          borderBottomColor: colors.hairline,
        },
      ]}
    >
      <Icon name="no-connection" size={18} color={colors.textSecondary} />
      <HumText type="body" color={colors.textSecondary} style={styles.fill}>
        <HumText type="body" color={colors.textPrimary} style={styles.strong}>
          {lead}
        </HumText>
        {noConnection.body}
      </HumText>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  centre: { textAlign: "center" },
  strong: { fontWeight: "600" },
  toStart: { alignSelf: "flex-start" },
  toEnd: { alignSelf: "flex-end" },
  end: { alignItems: "flex-end" },
  androidEnd: { paddingRight: spacing.md },
  barButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: spacing.sm,
    marginHorizontal: -spacing.sm,
  },
  barIcon: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  iosBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  iosSide: { minWidth: 72 },
  androidBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    paddingHorizontal: spacing.unit,
    paddingBottom: spacing.sm,
    minHeight: 64,
  },
  /** Material 3 title large: regular weight. */
  androidTitle: { paddingHorizontal: spacing.sm, fontWeight: "400" },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
