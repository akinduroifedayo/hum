import { t } from "@hum/i18n/mobile";
import { brandIllustrations, spokenText } from "@hum/session";
import { type HumColors, phoneSizes, radius, spacing } from "@hum/tokens";
import { useState } from "react";
import {
  Pressable,
  type StyleProp,
  StyleSheet,
  type TextStyle,
  View,
  type ViewStyle,
} from "react-native";
import { SvgXml } from "react-native-svg";
import { ActionButton } from "./action-button";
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
  quietLine,
} from "./layout.ts";
import type { SyncPill, Tone } from "./sync.ts";
import { HumText, useShell } from "./ui";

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
  onReview,
}: {
  fit: PillFit;
  onReview?: () => void;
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
      accessibilityRole={onReview ? "button" : undefined}
      accessibilityHint={
        onReview ? t("mobile.shell.sync.openReview") : undefined
      }
      onPress={onReview}
      hitSlop={
        onReview ? { top: 12, bottom: 12, left: 4, right: 4 } : undefined
      }
      accessibilityShowsLargeContentViewer={ios}
      accessibilityLargeContentTitle={ios ? p.label : undefined}
      onLongPress={showFullLabel?.bind(null, p.label)}
      style={({ pressed }) => [
        styles.pill,
        { backgroundColor: c.bg, borderRadius, gap: pill.gap * scale },
        pressed && onReview !== undefined && { opacity: 0.72 },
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

/**
 * Nothing here yet, or nothing to show: a title and a sentence in a grouped
 * card, and one outlined button at most. No tile and no scene; only the
 * phone Inbox draws its tray, which has a file for each theme (#822).
 */
export function EmptyState({
  tray = false,
  title,
  body,
  action,
  style,
}: {
  tray?: boolean;
  title: string;
  body: string;
  action: { label: string; icon?: IconName; onPress: () => void } | null;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, scheme, fontScale } = useShell();
  const box = inboxTrayBox(fontScale);
  return (
    <View
      style={[
        styles.empty,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
        style,
      ]}
    >
      {tray ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.tray}
        >
          <SvgXml
            xml={
              scheme === "dark"
                ? brandIllustrations.inboxTrayDark
                : brandIllustrations.inboxTrayLight
            }
            width={box.width}
            height={box.height}
          />
        </View>
      ) : null}
      <HumText
        type="title-section"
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
        <ActionButton
          tone="secondary"
          size="list"
          label={action.label}
          icon={action.icon}
          onPress={action.onPress}
        />
      ) : null}
    </View>
  );
}

/**
 * A calm screen's one flat line on the wash (DESIGN.md Pass 2 look › Quiet
 * and empty states): the green check and one sentence in Section title type,
 * no card, no button, where the screen's first row would start. The sentence
 * wraps at every text size and the check stays level with its first line.
 * The check is decoration; the sentence is plain text, not a header or a
 * live region. A way onwards is the screen's own list row under it.
 */
export function QuietLine({
  text,
  spaceAbove,
}: {
  text: string;
  /** The padding or gap the screen already leaves above, taken off the 18pt. */
  spaceAbove: number;
}) {
  const { colors } = useShell();
  const [firstLine, setFirstLine] = useState<number | null>(null);
  return (
    <View style={[styles.quiet, { marginTop: quietLine.space - spaceAbove }]}>
      <View
        style={[
          styles.quietIcon,
          firstLine === null ? null : { height: firstLine },
        ]}
      >
        <Icon name="check" size={quietLine.icon} color={colors.clearText} />
      </View>
      <HumText
        type="title-section"
        color={colors.textPrimary}
        style={styles.quietText}
        onTextLayout={({ nativeEvent }) =>
          setFirstLine(nativeEvent.lines[0]?.height ?? null)
        }
      >
        {text}
      </HumText>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: "center" },
  quiet: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: quietLine.gap,
  },
  quietIcon: { justifyContent: "center" },
  quietText: { flexShrink: 1 },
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
    borderRadius: phoneSizes.card.radius,
    borderWidth: 1,
  },
  tray: { marginBottom: spacing.sm },
});
