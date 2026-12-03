import { radius, spacing } from "@hum/tokens";
import { useRef } from "react";
import { StyleSheet, View, type ViewInstance } from "react-native";
import { Icon } from "../shell/icons";
import { largeTextScale, screenMargin } from "../shell/layout.ts";
import { toneColors } from "../shell/parts";
import { HumText, Press, useShell } from "../shell/ui";
import { locations } from "./copy.ts";
import type { Pill, Row } from "./view.ts";

export function RowPill({
  pill,
  onPress,
}: {
  pill: Pill;
  onPress?: () => void;
}) {
  const { colors, platform } = useShell();
  const c = toneColors(colors, pill.tone);
  const label = (
    <View
      style={[
        styles.rowPill,
        {
          backgroundColor: c.bg,
          borderRadius: platform === "ios" ? radius.sm : radius.pill,
        },
      ]}
    >
      <HumText type="meta" color={c.text} style={styles.strong}>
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
    >
      {label}
    </Press>
  );
}

/** A browse row shows the code only in search, or a placeholder before upload. */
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
  const { colors, platform, fontScale } = useShell();
  const ios = platform === "ios";
  const large = fontScale >= largeTextScale;
  const ref = useRef<ViewInstance>(null);
  const reason = row.pill?.reason;
  const detail = row.code === null ? locations.noCode : path ? row.code : null;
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
          locations.insideCount(row.inside),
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
            minHeight: ios || detail === null ? 56 : 64,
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
              numberOfLines={large ? undefined : 2}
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
            ) : null}
          </View>
          {detail ? (
            <HumText
              type="meta"
              mono={row.code !== null}
              color={
                row.code === null ? colors.textMuted : colors.textSecondary
              }
            >
              {detail}
            </HumText>
          ) : null}
          {path ? (
            <HumText
              type="meta"
              color={colors.textMuted}
              numberOfLines={large ? undefined : 2}
            >
              {path}
            </HumText>
          ) : null}
        </View>
        <HumText type="meta" mono color={colors.textSecondary}>
          {row.inside}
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
  rowPill: { paddingHorizontal: spacing.sm, paddingVertical: 2 },
});
