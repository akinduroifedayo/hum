import { type PhoneTextStyle, phoneSizes, spacing } from "@hum/tokens";
import { useLayoutEffect, useRef, useState } from "react";
import { Animated, StyleSheet, View, type ViewInstance } from "react-native";
import { Tag } from "../asset-types/ui";
import { assetCopy } from "../assets/copy.ts";
import { Icon } from "../shell/icons";
import { HumText, Press, useShell } from "../shell/ui";
import { ListRow, StatusLine, toneLook } from "../work-orders/blocks";
import { locations, rowPill } from "./copy.ts";
import type { Pill, Row } from "./view.ts";

/**
 * A row's one state: its icon and word in the state's colour, or quiet words
 * where a slate state brings no icon. With `onPress` it opens its reason.
 */
export function RowPill({
  pill,
  onPress,
}: {
  pill: Pill;
  onPress?: () => void;
}) {
  const { colors, type, platform, fontScale } = useShell();
  const look = toneLook(colors, pill.tone);
  const icon = pill.icon ?? look.icon;
  const line = icon ? (
    <StatusLine size="row" icon={icon} label={pill.label} color={look.color} />
  ) : (
    <Tag label={pill.label} />
  );
  if (!onPress) return line;
  const spare =
    phoneSizes.target[platform] - type.rowMeta.lineHeight * fontScale;
  return (
    <Press
      label={`${pill.label}. ${pill.reason ?? ""}`}
      hint={locations.reasonHint}
      onPress={onPress}
      hitSlop={Math.max(0, Math.ceil(spare / 2))}
      style={styles.reason}
    >
      {line}
    </Press>
  );
}

/** Where something is. A deep place is short until it is pressed. */
export function PlacePath({
  short,
  full,
  text,
}: {
  short: string;
  full: string;
  text: PhoneTextStyle;
}) {
  const { colors, platform, fontScale } = useShell();
  const [open, setOpen] = useState(false);
  const path = open ? full : short;
  const lineHeight = text.lineHeight * fontScale;
  const spare = phoneSizes.target[platform] - lineHeight;
  return (
    <Press
      label={path}
      hint={open ? locations.hidePath : locations.showPath}
      state={{ expanded: open }}
      onPress={() => setOpen(!open)}
      hitSlop={Math.max(0, Math.ceil(spare / 2))}
      style={styles.path}
    >
      <HumText
        type="body"
        text={text}
        color={colors.textSecondary}
        // A deep path is already cut in its middle; pressing it shows it whole.
        lines={open ? undefined : { normal: 2, large: "wrap" }}
        style={styles.pathText}
      >
        {path}
      </HumText>
      <View style={[styles.chevron, { height: lineHeight }]}>
        <Icon
          name={open ? "chevron-down" : "chevron-right"}
          size={14}
          color={colors.textMuted}
        />
      </View>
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
  const { colors, type, motion, reduceMotion } = useShell();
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
      <ListRow
        leading={<Icon name="pin" size={22} color={colors.textSecondary} />}
        title={row.name}
        figure={String(row.assetCount ?? row.inside)}
        under={
          <Animated.View style={{ opacity: codeOpacity }}>
            <HumText
              type="meta"
              text={type.rowMeta}
              mono={code !== null}
              color={code === null ? colors.textMuted : colors.textSecondary}
            >
              {code ?? locations.noCode}
            </HumText>
          </Animated.View>
        }
        state={
          row.pill ? (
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
          ) : null
        }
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
      >
        {path ? (
          <HumText
            type="meta"
            text={type.rowMeta}
            color={colors.textMuted}
            lines={{ normal: 2, large: "wrap" }}
          >
            {path}
          </HumText>
        ) : null}
      </ListRow>
    </View>
  );
}

const styles = StyleSheet.create({
  reason: { flexShrink: 1 },
  path: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  pathText: { flexShrink: 1 },
  chevron: { justifyContent: "center" },
});
