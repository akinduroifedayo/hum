import { type HumColors, radius, shadows, spacing } from "@hum/tokens";
import { useState } from "react";
import {
  Pressable,
  type StyleProp,
  StyleSheet,
  type TextStyle,
  View,
} from "react-native";
import Svg, { Rect } from "react-native-svg";
import { header } from "./copy.ts";
import { showFullLabel } from "./full-label";
import { Icon, type IconName } from "./icons";
import {
  type BarLabel,
  barLabelLines,
  barLabels,
  barMaxScale,
  barScale,
  chipEdgeWidth,
  type PillFit,
  pill,
  touchTarget,
} from "./layout.ts";
import { syncPill, type Tone } from "./sync.ts";
import { HumText, Press, useShell, useShellStatus } from "./ui";

/**
 * A pill's fill (and edge) drawn in SVG behind its content, not as a View
 * background: a live light/dark switch redrew a mounted native rounded
 * background square on Android (#62).
 */
export function PillFill({ fill, edge }: { fill: string; edge?: string }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(
    null,
  );
  const strokeWidth = edge ? chipEdgeWidth : 0;
  const inset = strokeWidth / 2;
  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
      onLayout={(e) => setSize(e.nativeEvent.layout)}
    >
      {size ? (
        <Svg width={size.width} height={size.height}>
          <Rect
            x={inset}
            y={inset}
            width={size.width - 2 * inset}
            height={size.height - 2 * inset}
            rx={size.height / 2 - inset}
            ry={size.height / 2 - inset}
            fill={fill}
            stroke={edge}
            strokeWidth={strokeWidth}
          />
        </Svg>
      ) : null}
    </View>
  );
}

export function toneColors(colors: HumColors, tone: Tone) {
  switch (tone) {
    case "amber":
      return { dot: colors.amber, text: colors.amberText, bg: colors.amberBg };
    case "focus":
      return { dot: colors.focus, text: colors.focus, bg: colors.focusBg };
    case "clear":
      return { dot: colors.clear, text: colors.clearText, bg: colors.clearBg };
    case "redline":
      return {
        dot: colors.redline,
        text: colors.redlineText,
        bg: colors.redlineBg,
      };
    case "slate":
      return {
        dot: colors.textSecondary,
        text: colors.textSecondary,
        bg: colors.surfaceSubtle,
      };
  }
}

/** A bar or toolbar label: one line, grown to its cap and then held (#263). */
export function BarText({
  label,
  color,
  style,
  children,
}: {
  label: BarLabel;
  color: string;
  style?: StyleProp<TextStyle>;
  children: string;
}) {
  const { platform } = useShell();
  const { type, mono } = barLabels[label];
  return (
    <HumText
      type={type}
      mono={mono}
      color={color}
      lines={{ normal: barLabelLines, large: barLabelLines }}
      maxScale={barMaxScale(platform, label)}
      style={style}
    >
      {children}
    </HumText>
  );
}

/**
 * The sync pill in a full-screen bar, showing the shell's status. Only bars
 * place it: `<ScreenBar kind="screen">` in `sites/ui.tsx`, the shell header,
 * the inbox item bar, the record bar and the scan bar. `fit` comes from the
 * bar's layout rule in `layout.ts`. A long press shows the full label: the
 * Large Content Viewer on iOS, a toast on Android.
 */
export function BarPill({ fit }: { fit: PillFit }) {
  const { colors, platform, fontScale } = useShell();
  const status = useShellStatus();
  const ios = platform === "ios";
  const p = syncPill(status.sync);
  const c = toneColors(colors, p.tone);
  const borderRadius = ios ? radius.pill : radius.md;
  const scale = barScale(platform, "pill", fontScale);
  return (
    <Pressable
      accessible
      accessibilityLabel={p.spokenLabel}
      accessibilityShowsLargeContentViewer={ios}
      accessibilityLargeContentTitle={ios ? p.label : undefined}
      onLongPress={showFullLabel?.bind(null, p.label)}
      style={[
        styles.pill,
        { backgroundColor: c.bg, borderRadius, gap: pill.gap * scale },
      ]}
    >
      <View
        style={[
          StyleSheet.absoluteFill,
          styles.pillBorder,
          { borderColor: c.dot, borderRadius },
        ]}
      />
      <View style={[styles.pillDot, { backgroundColor: c.dot }]} />
      <BarText label="pill" color={c.text}>
        {fit === "full" ? p.label : p.word}
      </BarText>
    </Pressable>
  );
}

/** The neutral `No connection` mark beside the header's second line. */
export function NoConnection() {
  const { colors } = useShell();
  return (
    <View accessible style={styles.offline}>
      <Icon name="no-connection" size={18} color={colors.textMuted} />
      <HumText type="body" color={colors.textSecondary}>
        {header.noConnection}
      </HumText>
    </View>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: IconName;
  title: string;
  body: string;
  action: { label: string; icon?: IconName; onPress: () => void } | null;
}) {
  const { colors, scheme, platform } = useShell();
  const dark = scheme === "dark";
  const ios = platform === "ios";
  return (
    <View
      style={[
        styles.empty,
        {
          backgroundColor: colors.surface,
          borderColor: dark || !ios ? colors.hairline : "transparent",
          boxShadow: dark ? undefined : shadows.light.sheet,
        },
      ]}
    >
      <View
        style={[
          styles.emptyTile,
          {
            backgroundColor: dark
              ? colors.surfaceElevated
              : colors.surfaceSubtle,
            borderColor: ios ? colors.hairline : "transparent",
            borderRadius: ios ? radius.sheet : 16,
          },
        ]}
      >
        <Icon
          name={icon}
          size={30}
          color={colors.textPrimary}
          mutedColor={colors.textMuted}
        />
      </View>
      <HumText
        type={ios ? "title-section" : "title-page"}
        color={colors.textPrimary}
        accessibilityRole="header"
        style={styles.center}
      >
        {title}
      </HumText>
      <HumText type="body" color={colors.textSecondary} style={styles.center}>
        {body}
      </HumText>
      {action ? (
        <Press
          label={action.label}
          onPress={action.onPress}
          style={[
            styles.tonal,
            {
              minHeight: touchTarget[platform].size,
              borderRadius: ios ? radius.lg : radius.pill,
              backgroundColor: dark
                ? colors.surfaceElevated
                : colors.surfaceSubtle,
            },
          ]}
        >
          {action.icon ? (
            <Icon name={action.icon} size={20} color={colors.textPrimary} />
          ) : null}
          <HumText
            type="body"
            color={colors.textPrimary}
            style={styles.tonalText}
          >
            {action.label}
          </HumText>
        </Press>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: "center" },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: pill.shrink,
    minHeight: pill.height,
    paddingHorizontal: pill.padX,
    paddingVertical: spacing.unit,
  },
  pillBorder: { borderWidth: 1, opacity: 0.35 },
  pillDot: { width: pill.dot, height: pill.dot, borderRadius: radius.pill },
  offline: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit + 2,
  },
  empty: {
    alignItems: "center",
    gap: spacing.md,
    padding: spacing["2xl"],
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
  },
  emptyTile: {
    width: 60,
    height: 60,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    marginBottom: spacing.sm,
  },
  tonal: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    marginTop: spacing.sm,
  },
  tonalText: { fontWeight: "600", textAlign: "center" },
});
