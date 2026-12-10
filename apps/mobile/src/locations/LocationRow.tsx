import { radius, spacing } from "@hum/tokens";
import { useLayoutEffect, useRef, useState } from "react";
import {
  Animated,
  type StyleProp,
  StyleSheet,
  View,
  type ViewInstance,
  type ViewStyle,
} from "react-native";
import { assetCopy } from "../assets/copy.ts";
import { Icon, type IconName } from "../shell/icons";
import { pill as barPill, screenMargin } from "../shell/layout.ts";
import { toneColors } from "../shell/parts";
import { HumText, Press, useShell } from "../shell/ui";
import { locations, rowPill } from "./copy.ts";
import type { Pill, Row } from "./view.ts";

// Amber and focus show the bar pill's dot (DESIGN.md: dot = sync and
// progress); a neutral pill names its own icon.
const rowPillIcons: Partial<Record<Pill["tone"], IconName>> = {
  redline: "alert",
  clear: "check",
};

export function RowPill({
  pill,
  icon,
  onPress,
  style,
  fit,
}: {
  pill: Pill;
  icon?: IconName;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  /** Keep to the width it's given, wrapping its words between words,
   * rather than run past it: for the largest text sizes (#802). */
  fit?: boolean;
}) {
  const { colors } = useShell();
  const c = toneColors(colors, pill.tone);
  const name = icon ?? rowPillIcons[pill.tone];
  const label = (
    <View
      style={[
        styles.rowPill,
        { backgroundColor: c.bg },
        fit && styles.fit,
        style,
      ]}
    >
      {name ? (
        <Icon name={name} size={14} color={c.text} />
      ) : (
        <View style={[styles.rowPillDot, { backgroundColor: c.dot }]} />
      )}
      <HumText
        type="meta"
        color={c.text}
        style={fit ? [styles.strong, styles.shrink] : styles.strong}
      >
        {pill.label}
      </HumText>
    </View>
  );
  if (!onPress) return label;
  return (
    <Press
      label={`${pill.label}. ${pill.reason ?? ""}`}
      hint={locations.reasonHint}
      onPress={onPress}
      hitSlop={spacing.sm}
      style={fit ? styles.fit : undefined}
    >
      {label}
    </Press>
  );
}

/** Shows the location's code in the same slot as its pre-upload placeholder. */
export function LocationRow({
  row,
  path,
  onOpen,
  onMenu,
  onMessage,
}: {
  row: Row;
  /** Search hits: where the location is. */
  path?: string | null;
  onOpen?: () => void;
  /** Long-press opens the row menu; the row's top on screen places it. */
  onMenu?: (top: number | null) => void;
  onMessage?: (text: string) => void;
}) {
  const { colors, platform, motion, reduceMotion } = useShell();
  const ios = platform === "ios";
  const ref = useRef<ViewInstance>(null);
  const previousCode = useRef(row.code);
  const previousPill = useRef(row.pill);
  const [outgoing, setOutgoing] = useState<Pill | null>(null);
  const codeOpacity = useRef(new Animated.Value(1)).current;
  const code = row.code;
  const fadeDuration = motion.fadeDuration;
  useLayoutEffect(() => {
    const justAssigned = previousCode.current === null && code !== null;
    previousCode.current = code;
    if (!justAssigned || reduceMotion) {
      setOutgoing(null);
      codeOpacity.setValue(1);
      return;
    }
    const pill = previousPill.current;
    setOutgoing(pill?.label === rowPill.queued ? pill : null);
    codeOpacity.setValue(0);
    const fade = Animated.timing(codeOpacity, {
      toValue: 1,
      duration: fadeDuration,
      useNativeDriver: true,
    });
    fade.start(({ finished }) => {
      if (finished) setOutgoing(null);
    });
    return () => fade.stop();
  }, [code, codeOpacity, fadeDuration, reduceMotion]);
  useLayoutEffect(() => {
    previousPill.current = row.pill;
  }, [row.pill]);
  const reason = row.pill?.reason;
  const menu = onMenu
    ? () => {
        const node = ref.current;
        if (!node) return onMenu(null);
        node.measureInWindow((_x, y) => onMenu(Number.isFinite(y) ? y : null));
      }
    : undefined;
  return (
    <View ref={ref} collapsable={false}>
      <Press
        label={[
          row.name,
          row.code ?? locations.codeLater,
          row.assetCount === undefined
            ? locations.insideCount(row.inside)
            : assetCopy.assetCount(row.assetCount),
          row.pill?.label,
          path,
        ]
          .filter(Boolean)
          .join(", ")}
        hint={onMenu ? locations.holdForActions : undefined}
        onPress={onOpen}
        onLongPress={menu}
        style={[
          styles.row,
          {
            minHeight: ios ? 56 : 64,
            paddingHorizontal: ios ? spacing.lg : screenMargin,
          },
        ]}
      >
        <Icon name="pin" size={22} color={colors.textSecondary} />
        <View style={styles.rowText}>
          <View style={styles.nameLine}>
            <HumText
              type="body-large"
              color={colors.textPrimary}
              lines={{ normal: 2, large: "wrap" }}
              style={styles.shrink}
            >
              {row.name}
            </HumText>
            {row.pill ? (
              <RowPill
                pill={row.pill}
                onPress={
                  reason && onMessage ? () => onMessage(reason) : undefined
                }
              />
            ) : outgoing && !reduceMotion ? (
              <Animated.View
                aria-hidden
                style={{ opacity: Animated.subtract(1, codeOpacity) }}
              >
                <RowPill pill={outgoing} />
              </Animated.View>
            ) : null}
          </View>
          <Animated.View style={{ opacity: codeOpacity }}>
            <HumText
              type="meta"
              mono={code !== null}
              color={code === null ? colors.textMuted : colors.textSecondary}
            >
              {code ?? locations.noCode}
            </HumText>
          </Animated.View>
          {path ? (
            <HumText
              type="meta"
              color={colors.textMuted}
              lines={{ normal: 2, large: "wrap" }}
            >
              {path}
            </HumText>
          ) : null}
        </View>
        <HumText type="meta" mono color={colors.textSecondary}>
          {row.assetCount ?? row.inside}
        </HumText>
        {ios && onOpen ? (
          <Icon name="chevron-right" size={14} color={colors.textMuted} />
        ) : null}
      </Press>
    </View>
  );
}

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
  strong: { fontWeight: "600" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  rowText: { flex: 1, gap: 2 },
  nameLine: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.sm,
    rowGap: spacing.unit,
  },
  fit: { maxWidth: "100%" },
  rowPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.unit,
    minHeight: 22,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.status,
  },
  rowPillDot: {
    width: barPill.dot,
    height: barPill.dot,
    borderRadius: radius.pill,
  },
});
