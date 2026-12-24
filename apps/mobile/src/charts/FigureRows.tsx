import { spokenText } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { TextAction } from "../asset-types/ui";
import { Icon } from "../shell/icons";
import { largeTextScale, touchTarget } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { axisText, columnWidths } from "./plot.ts";

const FIRST_ROWS = 12;
/** The least room a date keeps before the figures go under it. */
const DATE = 88;
const CHEVRON = 14;

export interface FigureRow {
  key: string;
  date: string;
  /** One for each column, or words for a row with nothing to count. */
  figures: readonly string[] | string;
  /** The place picked on the chart above. */
  chosen?: boolean;
  /** Left out for a row that opens nothing. */
  onPress?: () => void;
}

/** A chart's exact figures, newest first: the date, then a column for each. */
export function FigureRows({
  head,
  rows,
  showAll,
  showFewer,
}: {
  head: readonly string[];
  rows: readonly FigureRow[];
  showAll: (count: number) => string;
  showFewer: string;
}) {
  const { colors, fontScale, platform } = useShell();
  const [all, setAll] = useState(false);
  const [width, setWidth] = useState(0);
  const opens = rows.some(({ onPress }) => onPress);
  const chevron = platform === "ios" && opens;
  const widthsOn = (lines: 1 | 2) =>
    columnWidths(
      head,
      rows.flatMap(({ figures }) =>
        typeof figures === "string" ? [] : [figures],
      ),
      fontScale,
      lines,
    );
  const fits = (widths: readonly number[]) =>
    width === 0 ||
    width -
      widths.reduce((sum, wide) => sum + wide + spacing.sm, 0) -
      (chevron ? CHEVRON + spacing.sm : 0) >=
      DATE * fontScale;
  const oneLine = widthsOn(1);
  const widths = fits(oneLine) ? oneLine : widthsOn(2);
  const stacked = fontScale >= largeTextScale || !fits(widths);
  const shown = all ? rows : rows.slice(0, FIRST_ROWS);
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {stacked ? null : (
        <View
          style={styles.row}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <View style={styles.date} />
          {head.map((name, at) => (
            <HumText
              key={name}
              type="meta"
              text={axisText}
              color={colors.textSecondary}
              style={[styles.figure, { width: widths[at] }]}
            >
              {name}
            </HumText>
          ))}
          {chevron ? <View style={{ width: CHEVRON }} /> : null}
        </View>
      )}
      {shown.map((row) => (
        <Row
          key={row.key}
          row={row}
          head={head}
          widths={widths}
          stacked={stacked}
          chevron={chevron}
          tall={opens}
        />
      ))}
      {rows.length > FIRST_ROWS ? (
        <View
          style={[
            styles.more,
            {
              minHeight: touchTarget[platform].size,
              borderColor: colors.hairline,
            },
          ]}
        >
          <View style={styles.flush}>
            <TextAction
              label={all ? showFewer : showAll(rows.length)}
              onPress={() => setAll((was) => !was)}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

function Row({
  row: { date, figures, chosen = false, onPress },
  head,
  widths,
  stacked,
  chevron,
  tall,
}: {
  row: FigureRow;
  head: readonly string[];
  widths: readonly number[];
  stacked: boolean;
  chevron: boolean;
  /** Rows of one list are one height, whether or not each opens. */
  tall: boolean;
}) {
  const { colors, platform, type } = useShell();
  const named =
    typeof figures === "string"
      ? [figures]
      : head.map((name, at) => `${name} ${figures[at]}`);
  const label = [date, ...named].join(", ");
  const quiet = (words: string) => (
    <HumText
      key={words}
      type="meta"
      text={type.rowMeta}
      tabular
      color={colors.textSecondary}
    >
      {words}
    </HumText>
  );
  const body = (
    <>
      {chosen ? (
        <View style={[styles.picked, { backgroundColor: colors.focusBg }]} />
      ) : null}
      <View style={styles.date}>
        <HumText
          type="meta"
          text={type.rowMeta}
          tabular
          color={colors.textPrimary}
        >
          {date}
        </HumText>
        {stacked ? named.map(quiet) : null}
      </View>
      {stacked
        ? null
        : typeof figures === "string"
          ? quiet(figures)
          : figures.map((figure, at) => (
              <HumText
                key={head[at]}
                type="meta"
                text={type.rowMeta}
                tabular
                color={colors.textPrimary}
                style={[styles.figure, { width: widths[at] }]}
              >
                {figure}
              </HumText>
            ))}
      {chevron ? (
        <View style={{ width: CHEVRON }}>
          {onPress ? (
            <Icon
              name="chevron-right"
              size={CHEVRON}
              color={colors.textMuted}
            />
          ) : null}
        </View>
      ) : null}
    </>
  );
  const style = [
    styles.row,
    styles.line,
    { borderColor: colors.hairline },
    tall && { minHeight: touchTarget[platform].size },
  ];
  return onPress ? (
    <Press
      label={label}
      state={{ selected: chosen }}
      onPress={onPress}
      style={style}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      {body}
    </Press>
  ) : (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={spokenText(label)}
      accessibilityState={{ selected: chosen }}
      style={style}
    >
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  /** The picked row's colour runs past its words, which keep the card's edge. */
  picked: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: -spacing.sm,
    right: -spacing.sm,
  },
  line: {
    minHeight: 40,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  /** Takes back the button's own side padding. */
  flush: { marginLeft: -spacing.sm },
  date: { flex: 1, minWidth: 0 },
  figure: { textAlign: "right" },
  more: {
    justifyContent: "center",
    alignItems: "flex-start",
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
