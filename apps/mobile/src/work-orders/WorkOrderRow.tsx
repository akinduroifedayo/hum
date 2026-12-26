import { iconSize, phoneSizes, spacing } from "@hum/tokens";
import { Animated, StyleSheet, useWindowDimensions, View } from "react-native";
import { WordsBy } from "../agents/WordsBy";
import { Icon } from "../shell/icons";
import {
  largeTextScale,
  rootTitleMaxScale,
  screenMargin,
  wholeWordScale,
} from "../shell/layout.ts";
import { toneColors } from "../shell/parts";
import { HumText, Press, useShell } from "../shell/ui";
import { useDisclosure } from "../shell/useDisclosure";
import { StatusLine } from "./blocks";
import type { ThirdItem, WorkRow } from "./list.ts";
import { ReadinessPreview } from "./StatusChip";

// One work order in a list. It takes what it draws and knows
// nothing of the list around it, so any screen can show one.

/** Wide enough for most states, so their icons share one left edge. */
const stateWidth = 100;

function useToneColor() {
  const { colors } = useShell();
  return (tone: ThirdItem["tone"]): string =>
    tone === "strong"
      ? colors.textPrimary
      : tone === "quiet"
        ? colors.textSecondary
        : toneColors(colors, tone).text;
}

function PriorityBars({ priority }: { priority: WorkRow["priority"] }) {
  const { colors, type, fontScale } = useShell();
  // The title's first line, so a row is as high with bars as without.
  const height = type.rowTitle.lineHeight * fontScale;
  if (priority === null) return <View style={[styles.lane, { height }]} />;
  const scale = Math.min(fontScale, rootTitleMaxScale);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.lane,
        styles.bars,
        // Stand on the title's first baseline. Yoga misjudges the baseline of
        // bars aligned at the bottom, and the row would grow by a few points.
        { height, paddingBottom: 5 * fontScale },
      ]}
    >
      {[1, 2, 3].map((level) => (
        <View
          key={level}
          style={{
            height: (level * 4 + 1) * scale,
            width: 3 * scale,
            borderRadius: 1,
            opacity: level <= 4 - priority ? 1 : 0.24,
            backgroundColor:
              priority === 1
                ? colors.redline
                : priority === 2
                  ? colors.amberText
                  : colors.textMuted,
          }}
        />
      ))}
    </View>
  );
}

function Lead({ initials }: { initials: string | null }) {
  const { colors, type, fontScale } = useShell();
  const size = spacing["2xl"] * Math.min(fontScale, rootTitleMaxScale);
  return (
    <View
      style={[
        styles.lead,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: initials ? colors.focusBg : undefined,
        },
      ]}
    >
      {initials ? (
        <HumText
          type="meta"
          text={type.rowMeta}
          color={colors.textPrimary}
          maxScale={rootTitleMaxScale}
          // Two letters in a circle that grows with them.
          lines={{ normal: 1, large: 1 }}
          style={styles.initials}
        >
          {initials}
        </HumText>
      ) : null}
    </View>
  );
}

/** A row's third line: icons and words that wrap, no pills. */
export function ThirdItems({ items }: { items: readonly ThirdItem[] }) {
  const { type } = useShell();
  const toneColor = useToneColor();
  return (
    <View style={styles.third}>
      {items.map(({ key, icon, label, tone }) =>
        icon ? (
          <StatusLine
            key={key}
            size="row"
            icon={icon}
            label={label}
            color={toneColor(tone)}
          />
        ) : (
          <HumText
            key={key}
            type="body"
            text={type.rowMeta}
            color={toneColor(tone)}
          >
            {label}
          </HumText>
        ),
      )}
    </View>
  );
}

export function WorkOrderRow({
  row,
  inCard = false,
  onPress,
}: {
  row: WorkRow;
  /** In a `Panel`, which draws the lines. The title then has two lines. */
  inCard?: boolean;
  onPress: () => void;
}) {
  const { colors, type, fontScale } = useShell();
  const { width } = useWindowDimensions();
  const large = fontScale >= largeTextScale;
  const toneColor = useToneColor();
  const planFade = useDisclosure(row.plan !== null);
  const start = row.plan?.start;
  const planned = row.plan?.text;
  const state = (
    <StatusLine
      size="row"
      icon={row.state.icon}
      label={row.state.label}
      color={toneColor(row.state.tone)}
    />
  );
  const day = row.day.text ? (
    <HumText
      type="body"
      text={type.rowMeta}
      tabular
      color={row.day.late ? colors.redlineText : colors.textSecondary}
      style={[
        styles.day,
        row.day.late && styles.strong,
        // Beside the first of two title lines, whatever the second does.
        inCard && !large && { lineHeight: type.rowTitle.lineHeight },
      ]}
    >
      {row.day.text}
    </HumText>
  ) : null;
  return (
    <Press
      label={row.spoken}
      onPress={onPress}
      style={inCard ? styles.cardRow : styles.row}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      <View
        style={[
          styles.inside,
          !inCard && {
            borderBottomWidth: 1,
            borderBottomColor: colors.hairline,
          },
        ]}
      >
        <View style={styles.first}>
          <PriorityBars priority={row.priority} />
          <View
            style={[
              styles.words,
              large ? styles.stack : styles.titleLine,
              inCard && !large && styles.top,
            ]}
          >
            {inCard && large ? day : null}
            <HumText
              type="body-large"
              text={type.rowTitle}
              color={row.cancelled ? colors.textSecondary : colors.textPrimary}
              lines={{ normal: inCard ? 2 : 1, large: "wrap" }}
              maxScale={wholeWordScale(
                row.title,
                type.rowTitle.fontSize,
                width -
                  (screenMargin + (inCard ? phoneSizes.panel.padding : 0)) * 2 -
                  spacing["2xl"],
              )}
              style={large ? undefined : styles.fill}
            >
              {row.title}
            </HumText>
            {inCard && large ? null : day}
          </View>
        </View>
        {row.title_by ? (
          <View style={styles.under}>
            <WordsBy by={row.title_by} />
          </View>
        ) : null}
        <View style={[styles.under, large ? styles.stack : styles.secondLine]}>
          <HumText
            type="body"
            text={type.rowMeta}
            color={colors.textSecondary}
            lines={{ normal: 1, large: "wrap" }}
            style={large ? undefined : styles.fill}
          >
            {row.where}
          </HumText>
          {large ? (
            <View style={styles.stateLine}>
              {state}
              {row.lead ? <Lead initials={row.lead} /> : null}
            </View>
          ) : (
            <View style={[styles.state, { minWidth: stateWidth * fontScale }]}>
              {state}
            </View>
          )}
          {large ? null : <Lead initials={row.lead} />}
        </View>
        {row.third.length > 0 ? (
          <View style={styles.under}>
            <ThirdItems items={row.third} />
          </View>
        ) : null}
        {planned || start ? (
          <Animated.View
            style={[styles.under, styles.plan, { opacity: planFade }]}
          >
            {planned ? (
              <View style={styles.planLine}>
                <Icon
                  name="calendar"
                  size={iconSize.compact}
                  color={colors.textSecondary}
                />
                <HumText
                  type="body"
                  text={type.rowMeta}
                  color={colors.textSecondary}
                  style={styles.shrink}
                >
                  {planned}
                </HumText>
              </View>
            ) : null}
            {start ? <ReadinessPreview start={start} /> : null}
          </Animated.View>
        ) : null}
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  // Edge to edge, so the tint is; the line and the words keep the margin.
  row: { marginHorizontal: -screenMargin, paddingHorizontal: screenMargin },
  cardRow: { paddingHorizontal: phoneSizes.panel.padding },
  inside: { paddingVertical: phoneSizes.row.paddingVertical },
  first: { flexDirection: "row", alignItems: "flex-start" },
  // The bars' column: the words of every row start past it.
  lane: { width: spacing["2xl"] },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 2 },
  words: { flex: 1 },
  titleLine: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: spacing.md,
  },
  top: { alignItems: "flex-start" },
  stack: { flexDirection: "column", gap: spacing.unit },
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  day: { flexShrink: 0 },
  strong: { fontWeight: "600" },
  under: { marginLeft: spacing["2xl"], marginTop: 2 },
  secondLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: spacing["2xl"],
  },
  state: { flexShrink: 0 },
  stateLine: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.md,
  },
  lead: { alignItems: "center", justifyContent: "center" },
  initials: { fontSize: 11, lineHeight: 14, fontWeight: "600" },
  third: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: spacing.md,
    rowGap: 2,
  },
  plan: { gap: 2, marginTop: spacing.unit },
  planLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm - 2 },
});
