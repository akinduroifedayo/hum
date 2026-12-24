import { spokenText } from "@hum/session";
import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { PanelRow } from "../work-orders/blocks";

/** The name of a card on a part's page: never cut. */
export function CardName({ children }: { children: ReactNode }) {
  const { colors, type } = useShell();
  return (
    <HumText
      type="body-large"
      text={type.rowTitle}
      color={colors.textPrimary}
      style={styles.fill}
    >
      {children}
    </HumText>
  );
}

/** Quiet words. `live` says them when they arrive, `alert` at once. */
export function Quiet({
  live = false,
  alert = false,
  children,
}: {
  live?: boolean;
  alert?: boolean;
  children: ReactNode;
}) {
  const { colors, type } = useShell();
  return (
    <HumText
      type="body"
      text={type.rowMeta}
      color={alert ? colors.redlineText : colors.textSecondary}
      accessibilityLiveRegion={live || alert ? "polite" : undefined}
      accessibilityRole={alert ? "alert" : undefined}
    >
      {children}
    </HumText>
  );
}

/** A name and its value. A value too long to stand beside it goes under it. */
export function Fact({ label, value }: { label: string; value: string }) {
  const { colors, type } = useShell();
  return (
    <PanelRow>
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={spokenText(`${label}, ${value}`)}
        style={styles.fact}
      >
        <HumText type="body-large" text={type.fact} color={colors.textPrimary}>
          {label}
        </HumText>
        <HumText
          type="body-large"
          text={type.fact}
          tabular
          color={colors.textSecondary}
        >
          {value}
        </HumText>
      </View>
    </PanelRow>
  );
}

/** A row that opens what belongs to it, under it. */
export function FoldRow({
  title,
  figure,
  lines,
  open,
  onPress,
  children,
}: {
  title: string;
  figure?: string;
  lines: readonly string[];
  open: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  const { colors, platform, type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  return (
    <View>
      <Press
        label={spokenText([title, figure, ...lines].filter(Boolean).join(", "))}
        state={{ expanded: open }}
        onPress={onPress}
        style={[styles.fold, { minHeight: phoneSizes.fact.tappable[platform] }]}
        pressedStyle={{ backgroundColor: colors.surfaceElevated }}
      >
        <View style={styles.fill}>
          <View style={large ? null : styles.titleLine}>
            <HumText
              type="body-large"
              text={type.rowTitle}
              color={colors.textPrimary}
              style={large ? null : styles.fill}
            >
              {title}
            </HumText>
            {figure ? (
              <HumText
                type="body-large"
                text={type.rowTitle}
                tabular
                color={colors.textPrimary}
              >
                {figure}
              </HumText>
            ) : null}
          </View>
          {lines.map((line) => (
            <Quiet key={line}>{line}</Quiet>
          ))}
        </View>
        <Icon
          name={open ? "chevron-down" : "chevron-right"}
          size={iconSize.compact}
          color={colors.textMuted}
        />
      </Press>
      {open ? children : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  fact: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    columnGap: spacing.md,
  },
  fold: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  titleLine: { flexDirection: "row", gap: spacing.md },
});
