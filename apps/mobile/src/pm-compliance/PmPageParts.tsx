import { spokenText } from "@hum/session";
import { radius, spacing } from "@hum/tokens";
import type { ReactNode, Ref } from "react";
import { type HostInstance, StyleSheet, View } from "react-native";
import { chartCard } from "../charts/plot.ts";
import { usePad } from "../pms/PmPages";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";

// The shapes every card of the PM compliance page is made of (#1709).

/** A quiet line: dates, a split, a sum. */
export function PmQuiet({
  children,
  grow = false,
  whole = false,
}: {
  children: ReactNode;
  grow?: boolean;
  /** A count: it never shrinks, so its digits stay together. */
  whole?: boolean;
}) {
  const { colors, type } = useShell();
  return (
    <HumText
      type="body"
      text={{ ...type.rowMeta, fontSize: 13 }}
      tabular
      color={colors.textSecondary}
      style={whole ? styles.count : grow ? styles.grow : styles.shrink}
    >
      {children}
    </HumText>
  );
}

/**
 * For a view that takes its row's spare width at one text size and not at
 * another. Yoga works out `flex: 1`'s basis once and keeps it, and a new style
 * doesn't clear it (React Native 0.88), so the view would stay as wide as it
 * was. The key gives it a new view. Nothing in it may hold focus or words.
 */
export function pmLayoutKey(large: boolean) {
  return large ? "stacked" : "row";
}

/** A label and its count, the count under it when both don't fit. */
export function PmCounted({
  label,
  count,
}: {
  label: ReactNode;
  count: number | undefined;
}) {
  return (
    <View style={styles.counted}>
      {label}
      {count === undefined ? null : <PmQuiet whole>{count}</PmQuiet>}
    </View>
  );
}

/** One card: its name, what it covers beside it, then its rows. */
export function PmCard({
  title,
  note,
  control,
  line = true,
  raised = false,
  children,
}: {
  title: string;
  note?: string | null;
  /** A picker at the head's end. */
  control?: ReactNode;
  /** A line under the head. */
  line?: boolean;
  /** The head stands on its own ground, over rows that lead away. */
  raised?: boolean;
  children?: ReactNode;
}) {
  const { colors, type } = useShell();
  const pad = usePad();
  return (
    <View style={pad}>
      <View
        style={[
          styles.card,
          { backgroundColor: colors.surface, borderColor: colors.hairline },
        ]}
      >
        <View
          style={[
            styles.head,
            line && {
              borderBottomWidth: 1,
              borderBottomColor: colors.hairline,
            },
            raised && { backgroundColor: colors.surfaceElevated },
          ]}
        >
          <HumText
            type="title-section"
            text={type.status}
            color={colors.textPrimary}
            accessibilityRole="header"
            style={[styles.strong, styles.shrink]}
          >
            {title}
          </HumText>
          {note ? <PmQuiet>{note}</PmQuiet> : null}
          {control}
        </View>
        {children}
      </View>
    </View>
  );
}

/** A card's foot: what its figure is made of, and where to see it. */
export function PmCardFoot({
  text,
  children,
}: {
  text: string;
  children?: ReactNode;
}) {
  const { colors, platform } = useShell();
  return (
    <View
      style={[
        styles.foot,
        {
          minHeight: touchTarget[platform].size + 2,
          backgroundColor: colors.surfaceElevated,
          borderTopColor: colors.hairline,
        },
      ]}
    >
      <View style={styles.footText}>
        <PmQuiet>{text}</PmQuiet>
      </View>
      {children}
    </View>
  );
}

/** A link at the edge of its card, in the card's own size. */
export function PmLink({
  label,
  spoken = label,
  icon,
  onPress,
}: {
  label: string;
  spoken?: string;
  icon?: IconName;
  onPress: () => void;
}) {
  const { colors, platform, type } = useShell();
  return (
    <Press
      label={spoken}
      onPress={onPress}
      style={[styles.link, { minHeight: touchTarget[platform].size }]}
    >
      {icon ? <Icon name={icon} size={15} color={colors.link} /> : null}
      <HumText
        type="body"
        text={icon ? type.rowMeta : type.status}
        tabular
        color={colors.link}
        style={[styles.medium, styles.shrink]}
      >
        {label}
      </HumText>
    </Press>
  );
}

/** An outlined control that opens its choices in a sheet. */
export function PmPicker({
  ref,
  label,
  spoken = label,
  count,
  icon,
  menu = true,
  grow = false,
  onPress,
}: {
  /** For moving screen reader focus back to it. */
  ref?: Ref<HostInstance>;
  label: string;
  spoken?: string;
  count?: number;
  icon?: IconName;
  menu?: boolean;
  /** Shares its row with another of the same width. */
  grow?: boolean;
  onPress: () => void;
}) {
  const { colors, platform, type, fontScale } = useShell();
  return (
    <Press
      ref={ref}
      label={spoken}
      onPress={onPress}
      style={[
        styles.picker,
        grow && (fontScale >= largeTextScale ? styles.whole : styles.half),
        {
          minHeight: touchTarget[platform].size,
          borderColor: colors.hairlineStrong,
          backgroundColor: colors.surface,
        },
      ]}
    >
      {icon ? <Icon name={icon} size={16} color={colors.textPrimary} /> : null}
      <PmCounted
        label={
          <HumText
            type="body"
            text={type.rowMeta}
            tabular
            color={colors.textPrimary}
            style={[styles.strong, styles.shrink]}
          >
            {label}
          </HumText>
        }
        count={count}
      />
      {menu ? (
        <Icon name="chevron-down" size={14} color={colors.textSecondary} />
      ) : null}
    </Press>
  );
}

/** A row that opens something, or plain words when it can't. */
export function PmOpenRow({
  ref,
  spoken,
  marked = false,
  first = false,
  onPress,
  children,
}: {
  ref?: Ref<HostInstance> | undefined;
  spoken: string;
  /** `Show the N` has just landed on it. */
  marked?: boolean;
  /** No line above it. */
  first?: boolean;
  onPress: (() => void) | null;
  children: ReactNode;
}) {
  const { colors } = useShell();
  const look = [
    styles.row,
    first ? null : { borderTopWidth: 1, borderTopColor: colors.hairline },
    marked && { backgroundColor: colors.focusBg },
  ];
  return onPress ? (
    <Press
      ref={ref}
      label={spoken}
      onPress={onPress}
      style={look}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      {children}
      <Icon name="chevron-right" size={18} color={colors.textSecondary} />
    </Press>
  ) : (
    <View
      ref={ref}
      accessible
      accessibilityLabel={spokenText(spoken)}
      style={look}
    >
      {children}
    </View>
  );
}

/** A machine's name and its code, the code under it when both don't fit. */
export function PmMachineName({
  name,
  code,
}: {
  name: string;
  code: string | null;
}) {
  const { colors, type } = useShell();
  return (
    <View style={styles.name}>
      <HumText
        type="row-title"
        text={{ ...type.rowTitle, lineHeight: 21 }}
        color={colors.textPrimary}
        style={styles.shrink}
      >
        {name}
      </HumText>
      {code ? (
        <HumText
          type="meta"
          text={{ ...type.rowMeta, fontSize: 13 }}
          mono
          tabular
          color={colors.textSecondary}
        >
          {code}
        </HumText>
      ) : null}
    </View>
  );
}

/** An icon and the words it goes with. */
export function PmIconLine({
  icon,
  color,
  strong = false,
  children,
}: {
  icon: IconName;
  color: string;
  strong?: boolean;
  children: ReactNode;
}) {
  const { type, fontScale } = useShell();
  return (
    <View style={styles.iconLine}>
      <View
        style={{
          height: type.rowMeta.lineHeight * fontScale,
          justifyContent: "center",
        }}
      >
        <Icon name={icon} size={14} color={color} strokeWidth={1.9} />
      </View>
      <HumText
        type="body"
        text={type.rowMeta}
        tabular
        color={color}
        style={[styles.shrink, strong && styles.strong]}
      >
        {children}
      </HumText>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  shrink: { flexShrink: 1 },
  count: { flexShrink: 0 },
  counted: {
    flexShrink: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 6,
  },
  strong: { fontWeight: "600" },
  medium: { fontWeight: "500" },
  link: { flexDirection: "row", alignItems: "center", gap: 5 },
  card: { ...chartCard, overflow: "hidden" },
  head: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  foot: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderTopWidth: 1,
  },
  picker: {
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.unit,
    borderWidth: 1,
    borderRadius: radius.action,
  },
  footText: { flexShrink: 1, paddingVertical: spacing.sm },
  whole: { width: "100%" },
  // `width`, not `flexBasis`: Yoga keeps a basis when the text size changes
  // (`pmLayoutKey`), and a new button would lose a screen reader's focus.
  half: { width: 0, flexGrow: 1, justifyContent: "center" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 64,
    paddingLeft: spacing.lg,
    paddingRight: 14,
    paddingVertical: 10,
  },
  name: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: spacing.sm,
  },
  iconLine: { flexDirection: "row", gap: 6 },
});
