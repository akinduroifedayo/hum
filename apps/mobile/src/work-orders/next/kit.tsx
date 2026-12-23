import { iconSize, nextPhoneSizes, spacing } from "@hum/tokens";
import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";
import { Segments } from "../../asset-types/ui";
import { AssetPicture } from "../../assets/picture";
import { Icon, type IconName } from "../../shell/icons";
import { HumText, Press, useNextShell } from "../../shell/ui";

// The new look's pieces for the work list, the record and its steps. Use them
// only inside NextLook.

/** An icon and a word in the state's colour: no pill, no fill. */
export function StatusLine({
  icon,
  label,
  color,
  note,
  size = "line",
}: {
  icon: IconName;
  label: string;
  color: string;
  /** Quiet words after the state, as its reason or since when. */
  note?: string;
  /** `line` under a record's title, `row` inside a list row. */
  size?: "line" | "row";
}) {
  const { colors, type, fontScale } = useNextShell();
  const line = size === "line";
  const text = line ? type.status : type.rowMeta;
  return (
    <View style={styles.status}>
      <View style={[styles.lineIcon, { height: text.lineHeight * fontScale }]}>
        <Icon
          name={icon}
          size={line ? nextPhoneSizes.statusIcon : iconSize.compact}
          color={color}
        />
      </View>
      <HumText type="body" text={text} color={color} style={styles.statusText}>
        <HumText type="body" text={text} color={color} style={styles.strong}>
          {label}
        </HumText>
        {note ? (
          <HumText type="body" text={text} color={colors.textSecondary}>
            {` ${note}`}
          </HumText>
        ) : null}
      </HumText>
    </View>
  );
}

/**
 * A card with a 1px line and no shadow. `card` holds `PanelRow`s and draws a
 * line between them; `lead` is the machine panel or the active step, with its
 * own padding.
 */
export function Panel({
  kind = "card",
  fill = "surface",
  style,
  children,
}: {
  kind?: "card" | "lead";
  /** `focus` is the machine panel's. Never put a field on it. */
  fill?: "surface" | "focus";
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const { colors } = useNextShell();
  const lead = kind === "lead";
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View
      style={[
        lead ? styles.lead : styles.card,
        {
          backgroundColor: fill === "focus" ? colors.focusBg : colors.surface,
          borderColor: colors.hairline,
        },
        style,
      ]}
    >
      {lead
        ? children
        : rows.map((row, i) => (
            <Fragment key={row.key ?? i}>
              {i > 0 ? (
                <View
                  style={[styles.line, { backgroundColor: colors.hairline }]}
                />
              ) : null}
              {row}
            </Fragment>
          ))}
    </View>
  );
}

/** One row of a `Panel`. With `onPress` it is a button that tints. */
export function PanelRow({
  label,
  hint,
  onPress,
  style,
  children,
}: {
  /** What a screen reader says for the whole row. Needed with `onPress`. */
  label?: string;
  hint?: string;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const { colors, platform } = useNextShell();
  const { minHeight, tappable } = nextPhoneSizes.fact;
  if (!onPress || label === undefined)
    return <View style={[styles.row, { minHeight }, style]}>{children}</View>;
  return (
    <Press
      label={label}
      hint={hint}
      onPress={onPress}
      style={[styles.row, { minHeight: tappable[platform] }, style]}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      {children}
    </Press>
  );
}

/**
 * A machine's photo, cropped square from the centre, or its type's icon while
 * the photo is missing, broken or not downloaded. Draws nothing with neither,
 * so the row beside it closes up.
 */
export function MachineTile({
  assetId,
  name,
  mainPhoto,
  type,
  openable,
}: Pick<
  React.ComponentProps<typeof AssetPicture>,
  "assetId" | "name" | "mainPhoto" | "type" | "openable"
>) {
  return (
    <AssetPicture
      slot="header"
      assetId={assetId}
      name={name}
      mainPhoto={mainPhoto}
      type={type}
      openable={openable}
    />
  );
}

/** A tray of tabs with the selected one raised, each with its count. */
export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  /** What a screen reader says for the set. */
  label?: string;
  tabs: readonly { value: T; label: string; count?: number }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <Segments
      tablist
      label={label}
      choices={tabs}
      value={value}
      onChange={onChange}
    />
  );
}

/**
 * The running job's navy card. Text inside uses `colors.railText` and
 * `colors.railTextQuiet`.
 */
export function RailCard({
  label,
  onPress,
  style,
  children,
}: {
  /** What a screen reader says for the whole card. Needed with `onPress`. */
  label?: string;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const { colors, scheme } = useNextShell();
  const look = [
    styles.rail,
    {
      backgroundColor: colors.railBg,
      borderColor: scheme === "dark" ? colors.railOutline : colors.railBg,
    },
    style,
  ];
  if (!onPress || label === undefined)
    return <View style={look}>{children}</View>;
  return (
    <Press label={label} onPress={onPress} style={look}>
      {children}
    </Press>
  );
}

const styles = StyleSheet.create({
  status: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm - 2,
    flexShrink: 1,
  },
  /** Beside the first line, also when the words wrap. */
  lineIcon: { justifyContent: "center" },
  statusText: { flexShrink: 1 },
  strong: { fontWeight: "600" },
  card: {
    borderRadius: nextPhoneSizes.card.radius,
    borderWidth: 1,
    overflow: "hidden",
  },
  lead: {
    borderRadius: nextPhoneSizes.panel.radius,
    borderWidth: 1,
    padding: nextPhoneSizes.panel.padding,
    gap: spacing.md,
  },
  line: { height: 1 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: nextPhoneSizes.panel.padding,
    paddingVertical: nextPhoneSizes.row.paddingVertical,
  },
  rail: {
    borderRadius: nextPhoneSizes.card.radius,
    borderWidth: 1,
    padding: nextPhoneSizes.panel.padding,
    gap: spacing.sm,
  },
});
