import { brandIllustrations, plateScenes, spokenText } from "@hum/session";
import { type HumColors, radius, shadows, spacing } from "@hum/tokens";
import type { ReactNode } from "react";
import {
  Pressable,
  type StyleProp,
  StyleSheet,
  type TextStyle,
  View,
} from "react-native";
import { SvgXml } from "react-native-svg";
import { buttonLook } from "../primitives.ts";
import { showFullLabel } from "./full-label";
import { Icon, type IconName } from "./icons";
import {
  type BarLabel,
  barLabelLines,
  barLabels,
  barMaxScale,
  barScale,
  inboxTrayBox,
  type PillFit,
  pill,
  touchTarget,
} from "./layout.ts";
import type { SyncPill, Tone } from "./sync.ts";
import { HumText, Press, useShell } from "./ui";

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
 * The sync pill in a full-screen bar. Only bars place it:
 * `<ScreenBar kind="screen">` in `sites/ui.tsx`, the shell header, the inbox
 * item bar, the record bar and the scan bar. Each resolves `pill` once
 * (`shellSyncPill`, or a screen's own state) and draws this only when it is
 * not null (#821); `fit` comes from the bar's layout rule in `layout.ts` for
 * that same pill. A long press shows the full label: the Large Content
 * Viewer on iOS, a toast on Android.
 */
export function BarPill({
  fit,
  pill: p,
}: {
  fit: PillFit;
  /** The shell's pill, or a screen's own state in its place, such as `Fetching · WO-1042` (#409 rule 9). */
  pill: SyncPill;
}) {
  const { colors, platform, fontScale } = useShell();
  const ios = platform === "ios";
  const c = toneColors(colors, p.tone);
  const borderRadius = ios ? radius.pill : radius.md;
  const scale = barScale(platform, "pill", fontScale);
  return (
    <Pressable
      accessible
      accessibilityLabel={spokenText(p.spokenLabel)}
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
      {/* i18n-ignore: "pill" names a bar label style, not words */}
      <BarText label="pill" color={c.text}>
        {fit === "full" ? p.label : p.word}
      </BarText>
    </Pressable>
  );
}

/** The Plate scene's drawn width on a phone; its height keeps the 3:2 frame. */
const plateWidth = 170;

export function EmptyState({
  icon,
  art,
  title,
  body,
  action,
}: {
  /** The icon tile. Leave it out for `art`, or for a text-only empty. */
  icon?: IconName;
  /**
   * A whole-view empty draws the Plate scene, light only: the scene's white
   * seam only matches the light sheet, so dark is text only. The phone Inbox
   * draws its tray, which has a file for each sheet (#822).
   */
  art?: "plate" | "inbox-tray";
  title: string;
  body: string;
  /**
   * One action, the standard secondary (#822). `tonal` keeps the Inbox
   * feed's own button, a named exception.
   */
  action: {
    label: string;
    icon?: IconName;
    onPress: () => void;
    look?: "secondary" | "tonal";
  } | null;
}) {
  const { colors, scheme, platform, fontScale, motion } = useShell();
  const dark = scheme === "dark";
  const ios = platform === "ios";
  const tray = inboxTrayBox(fontScale);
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
      {art === "plate" && !dark ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <SvgXml
            xml={plateScenes.emptyLight}
            width={plateWidth}
            height={(plateWidth * 2) / 3}
          />
        </View>
      ) : null}
      {art === "inbox-tray" ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.tray}
        >
          <SvgXml
            xml={
              dark
                ? brandIllustrations.inboxTrayDark
                : brandIllustrations.inboxTrayLight
            }
            width={tray.width}
            height={tray.height}
          />
        </View>
      ) : null}
      {icon ? (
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
      ) : null}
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
      {action && action.look !== "tonal" ? (
        <Press
          label={action.label}
          onPress={action.onPress}
          style={[
            styles.secondary,
            {
              minHeight: touchTarget[platform].size,
              ...secondaryFill(
                buttonLook(colors, scheme, "secondary", "default", motion),
              ),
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
      ) : action ? (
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

/**
 * A calm screen's one flat line on the wash (DESIGN.md Pass 2 look › Quiet
 * and empty states): the green check and one sentence, no card, no button.
 */
export function QuietLine({ text, next }: { text: string; next?: ReactNode }) {
  const { colors } = useShell();
  const line = (
    <View style={styles.quiet}>
      <Icon name="check" size={18} color={colors.clearText} />
      <HumText type="body" color={colors.textPrimary} style={styles.quietText}>
        {text}
      </HumText>
    </View>
  );
  if (!next) return line;
  return (
    <View style={styles.quietGroup}>
      {line}
      {next}
    </View>
  );
}

/**
 * The next place from an empty state (#822): a plain list row,
 * `Decided today · 11 ›`, never a link or a button look.
 */
export function NextPlaceRow({
  label,
  count,
  onPress,
}: {
  label: string;
  /** Shown after the label only where the screen already holds it. */
  count?: number;
  onPress: () => void;
}) {
  const { colors, platform } = useShell();
  const text = count === undefined ? label : `${label} · ${count}`;
  return (
    <Press
      label={text}
      onPress={onPress}
      style={[
        styles.nextRow,
        {
          minHeight: touchTarget[platform].size,
          borderColor: colors.hairline,
        },
      ]}
    >
      <HumText
        type="body-large"
        color={colors.textPrimary}
        style={styles.quietText}
      >
        {text}
      </HumText>
      <Icon name="chevron-right" size={14} color={colors.textSecondary} />
    </Press>
  );
}

/** The standard secondary's fill and edge from its button look. */
function secondaryFill(look: ReturnType<typeof buttonLook>) {
  return {
    backgroundColor: look.backgroundColor,
    borderColor: look.borderColor,
    borderWidth: look.borderWidth,
    borderRadius: look.borderRadius,
  };
}

const styles = StyleSheet.create({
  center: { textAlign: "center" },
  quiet: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  quietText: { flexShrink: 1 },
  quietGroup: { gap: spacing.md },
  nextRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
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
  empty: {
    alignItems: "center",
    gap: spacing.md,
    padding: spacing["2xl"],
    borderRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tray: { marginBottom: spacing.sm },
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
  secondary: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    marginTop: spacing.sm,
  },
});
