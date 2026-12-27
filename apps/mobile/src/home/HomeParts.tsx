import { backlogCopy, type WordsBy as Program, spokenText } from "@hum/session";
import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import { type ReactNode, useState } from "react";
import { StyleSheet, View } from "react-native";
import { WordsBy } from "../agents/WordsBy";
import { Icon, type IconName } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { Panel, PanelRow } from "../work-orders/blocks";
import type { ThirdItem } from "../work-orders/list.ts";
import { unbroken } from "../work-orders/model.ts";
import { ThirdItems } from "../work-orders/WorkOrderRow";

// The pieces every Home card shares (DESIGN.md, Home).

/** A quiet heading on the ground, its count in words, over what it names. */
export function HomeSection({
  title,
  count,
  children,
}: {
  title: string;
  count?: number | undefined;
  children?: ReactNode;
}) {
  const { colors, type } = useShell();
  return (
    <View style={styles.section}>
      <HumText
        type="body"
        text={{ ...type.status, fontWeight: "600" }}
        color={colors.textSecondary}
        accessibilityRole="header"
        accessibilityLabel={spokenText(
          count === undefined ? undefined : `${title}, ${count}`,
        )}
        style={styles.heading}
      >
        {count === undefined ? title : `${title} · ${count}`}
      </HumText>
      {children}
    </View>
  );
}

/** A section whose card holds words and figures of its own, not only rows. */
export function HomeCard({
  title,
  count,
  children,
}: {
  title: string;
  count?: number | undefined;
  children?: ReactNode;
}) {
  return (
    <HomeSection title={title} count={count}>
      <Panel>
        <CardBody>{children}</CardBody>
      </Panel>
    </HomeSection>
  );
}

/** A `Panel`'s own words and figures, above or below its rows. */
export function CardBody({ children }: { children?: ReactNode }) {
  return <View style={styles.body}>{children}</View>;
}

export function HomeLink({
  label,
  spoken = label,
  icon,
  expanded,
  onPress,
}: {
  label: string;
  /** The accessible name, where the words shown need their row's. */
  spoken?: string;
  icon?: IconName | undefined;
  expanded?: boolean;
  onPress: () => void;
}) {
  const { colors, platform } = useShell();
  return (
    <Press
      label={spoken}
      state={expanded === undefined ? undefined : { expanded }}
      onPress={onPress}
      style={[styles.link, { minHeight: touchTarget[platform].size }]}
    >
      {icon ? (
        <Icon name={icon} size={iconSize.small} color={colors.focus} />
      ) : null}
      <HumText
        type="body"
        color={colors.focus}
        style={[styles.strong, styles.shrink]}
      >
        {label}
      </HumText>
      {icon || expanded !== undefined ? null : (
        <Icon
          name="chevron-right"
          size={iconSize.compact}
          color={colors.focus}
        />
      )}
    </Press>
  );
}

/** How a figure is counted, folded under it. */
export function Definition({
  measure,
  text,
}: {
  measure: string;
  text: string;
}) {
  const { colors } = useShell();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <HomeLink
        label={backlogCopy.howCounted}
        spoken={`${measure}, ${backlogCopy.howCounted}`}
        expanded={open}
        onPress={() => setOpen(!open)}
      />
      {open ? (
        <HumText type="body" color={colors.textSecondary}>
          {text}
        </HumText>
      ) : null}
    </View>
  );
}

/** One figure and the words that say what it counts. */
export function Figure({ value, text }: { value: string; text: string }) {
  const { colors, type } = useShell();
  return (
    <View
      accessible
      accessibilityLabel={spokenText(`${value} ${text}`)}
      style={styles.figure}
    >
      <HumText
        type="title-section"
        text={{ ...type.rowTitle, fontSize: 24, lineHeight: 30 }}
        tabular
        color={colors.textPrimary}
      >
        {value}
      </HumText>
      <HumText
        type="body"
        text={type.rowMeta}
        color={colors.textSecondary}
        style={styles.shrink}
      >
        {text}
      </HumText>
    </View>
  );
}

/**
 * A row that opens a record: its title, a day, age or count at the top right,
 * the quiet facts under it, then what stands in its way. At the largest text
 * the day goes above the title.
 */
export function HomeRow({
  label,
  title,
  by,
  aside,
  strong = false,
  where,
  third = [],
  onPress,
  children,
}: {
  /** What a screen reader says for the whole row. */
  label: string;
  title: string;
  /** The program whose words the title is. */
  by?: Program | undefined;
  aside?: string | null | undefined;
  /** Something new: the aside is said as strongly as the title. */
  strong?: boolean;
  where?: string | null | undefined;
  third?: readonly ThirdItem[];
  /** Null where this person can't open the record. */
  onPress: (() => void) | null;
  children?: ReactNode;
}) {
  const { colors, type, fontScale } = useShell();
  const large = fontScale >= largeTextScale;
  const beside = aside ? (
    <HumText
      type="body"
      text={type.rowMeta}
      tabular
      color={strong ? colors.textPrimary : colors.textSecondary}
      style={[
        styles.aside,
        strong && styles.strong,
        !large && { lineHeight: type.rowTitle.lineHeight },
      ]}
    >
      {aside}
    </HumText>
  ) : null;
  return (
    <PanelRow {...(onPress ? { label, onPress } : {})}>
      <View
        accessible={!onPress}
        accessibilityLabel={spokenText(onPress ? undefined : label)}
        style={styles.words}
      >
        <View style={large ? styles.stack : styles.titleLine}>
          {large ? beside : null}
          <HumText
            type="body-large"
            text={type.rowTitle}
            color={colors.textPrimary}
            lines={{ normal: 2, large: "wrap" }}
            style={large ? undefined : styles.fill}
          >
            {unbroken(title)}
          </HumText>
          {large ? null : beside}
        </View>
        <WordsBy by={by} />
        {where ? (
          <HumText
            type="body"
            text={type.rowMeta}
            color={colors.textSecondary}
            lines={{ normal: 2, large: "wrap" }}
          >
            {where}
          </HumText>
        ) : null}
        {third.length > 0 ? <ThirdItems items={third} /> : null}
        {children}
      </View>
    </PanelRow>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  heading: { paddingHorizontal: spacing.unit },
  body: { padding: phoneSizes.panel.padding, gap: spacing.md },
  link: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: spacing.sm,
  },
  figure: {
    flexDirection: "row",
    alignItems: "baseline",
    flexWrap: "wrap",
    columnGap: spacing.sm,
  },
  words: { flex: 1, gap: 2 },
  titleLine: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  stack: { gap: spacing.unit },
  aside: { flexShrink: 0 },
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  strong: { fontWeight: "600" },
});
