import { type WordsBy as Program, spokenText } from "@hum/session";
import { type HumColors, iconSize, phoneSizes, spacing } from "@hum/tokens";
import {
  Children,
  type ComponentProps,
  Fragment,
  isValidElement,
  type ReactNode,
} from "react";
import {
  type StyleProp,
  StyleSheet,
  type TextStyle,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import { WordsBy } from "../agents/WordsBy";
import { dottedText } from "../primitives.ts";
import { Icon, type IconName } from "../shell/icons";
import {
  largeTextScale,
  recordTextMaxScale,
  rowMark,
  screenMargin,
  wholeWordScale,
} from "../shell/layout.ts";
import type { Tone } from "../shell/sync.ts";
import { HumText, Press, useShell } from "../shell/ui";

// The pieces every list, record and form on the phones shares.

/** The icon and ink of a state in a row. Slate's icon is its caller's. */
export function toneLook(
  colors: HumColors,
  tone: Tone,
): { icon: IconName | null; color: string } {
  switch (tone) {
    case "amber":
      return { icon: "clock", color: colors.amberText };
    case "focus":
      return { icon: "clock", color: colors.link };
    case "clear":
      return { icon: "check", color: colors.clearText };
    case "redline":
      return { icon: "alert", color: colors.redlineText };
    case "slate":
      return { icon: null, color: colors.textSecondary };
  }
}

/** An icon and a word in the state's colour: no pill, no fill. */
export function StatusLine({
  icon,
  label,
  color,
  iconColor = color,
  note,
  size = "line",
}: {
  icon: IconName;
  label: string;
  color: string;
  /** Only where the icon's colour differs from the word's. */
  iconColor?: string;
  /** Quiet words after the state, as its reason or since when. */
  note?: string;
  /** `line` under a record's title, `row` inside a list row. */
  size?: "line" | "row";
}) {
  const { colors, type, fontScale } = useShell();
  const line = size === "line";
  const text = line ? type.status : type.rowMeta;
  return (
    <View style={styles.status}>
      <View style={[styles.lineIcon, { height: text.lineHeight * fontScale }]}>
        <Icon
          name={icon}
          size={line ? phoneSizes.statusIcon : iconSize.compact}
          color={iconColor}
          strokeWidth={1.75}
        />
      </View>
      <HumText type="body" text={text} color={color} style={styles.statusText}>
        <HumText type="body" text={text} color={color} style={styles.strong}>
          {label}
        </HumText>
        {note ? (
          <HumText type="body" text={text} color={colors.textSecondary}>
            {` ${dottedText(note)}`}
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
  const { colors } = useShell();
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

/**
 * One cell of a `Panel` too long to draw at once: a virtualised list gives
 * each row its part of the card's outline, and the line under it.
 */
export function CardCell({
  first,
  last,
  children,
}: {
  first: boolean;
  last: boolean;
  children: ReactNode;
}) {
  const { colors } = useShell();
  return (
    <View
      style={[
        styles.cell,
        first && styles.cellFirst,
        last && styles.cellLast,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
      ]}
    >
      {children}
    </View>
  );
}

/**
 * What a screen tells the person: the icon and title in their tone, the
 * sentence and today's action, in a card with a line and no fill.
 */
export function Notice({
  icon,
  color,
  iconColor = color,
  chip,
  title,
  body,
  action,
  side,
  style,
}: {
  icon?: IconName;
  /** The tone of the title, and of the icon unless it has its own. */
  color: string;
  iconColor?: string;
  /** Words before the title, such as `Queued 3`. */
  chip?: string;
  title?: string;
  body?: string;
  /** Under the sentence, in line with it. */
  action?: ReactNode;
  /** Beside the words. At the largest text it moves above them. */
  side?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, type, fontScale } = useShell();
  const above = side !== undefined && fontScale >= recordTextMaxScale;
  const mark = icon ? (
    <View
      style={[
        styles.lineIcon,
        { height: type.rowTitle.lineHeight * fontScale },
      ]}
    >
      <Icon name={icon} size={iconSize.standard} color={iconColor} />
    </View>
  ) : null;
  return (
    <View
      style={[
        styles.notice,
        above && styles.noticeStack,
        { backgroundColor: colors.surface, borderColor: colors.hairline },
        style,
      ]}
    >
      {above ? mark : null}
      <View style={[styles.noticeBody, above ? null : styles.fill]}>
        {above ? null : mark}
        <View style={styles.fill}>
          <View
            accessible
            accessibilityLiveRegion="polite"
            style={styles.noticeWords}
          >
            {chip ? (
              <HumText
                type="body"
                text={type.rowMeta}
                color={color}
                style={styles.strong}
              >
                {chip}
              </HumText>
            ) : null}
            {title ? (
              <HumText type="body-large" text={type.rowTitle} color={color}>
                {title}
              </HumText>
            ) : null}
            {body ? (
              <HumText
                type="body-large"
                text={type.fact}
                color={colors.textSecondary}
              >
                {body}
              </HumText>
            ) : null}
          </View>
          {action}
        </View>
      </View>
      {above ? <View style={styles.noticeCorner}>{side}</View> : side}
    </View>
  );
}

/** One row of a `Panel`. With `onPress` it is a button that tints. */
export function PanelRow({
  label,
  hint,
  busy = false,
  expanded,
  onPress,
  style,
  children,
}: {
  /** What a screen reader says for the whole row. Needed with `onPress`. */
  label?: string;
  hint?: string;
  /** Its action is running: said, and a tap does nothing. */
  busy?: boolean;
  /** It opens and closes what stands under it. */
  expanded?: boolean;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const { colors, platform } = useShell();
  const { minHeight, tappable } = phoneSizes.fact;
  if (!onPress || label === undefined)
    return <View style={[styles.row, { minHeight }, style]}>{children}</View>;
  return (
    <Press
      label={label}
      hint={hint}
      state={
        busy
          ? { busy: true }
          : expanded === undefined
            ? undefined
            : { expanded }
      }
      onPress={busy ? undefined : onPress}
      style={[styles.row, { minHeight: tappable[platform] }, style]}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
    >
      {children}
    </Press>
  );
}

/**
 * One row of a `Panel` that lists things: a mark, the name and its one
 * figure, then the code and place and one state. At the largest text the mark
 * stands above the words and the figure and state go under the name, so
 * nothing is cut.
 */
export function ListRow({
  leading,
  beside,
  title,
  by,
  titleLines = 1,
  titleStyle,
  quiet = false,
  figure,
  figureColor,
  under,
  state,
  children,
  label,
  hint,
  onPress,
  onLongPress,
  actions,
  pressRef,
}: {
  /** Stands in a `rowMark` square before the words; a site's code may be wider. */
  leading?: ReactNode;
  /** A mark with a press of its own, as a photo that opens: before the row's. */
  beside?: ReactNode;
  title: string;
  /** The program whose words the title is. */
  by?: Program | undefined;
  /** A request's title may take two lines, and a flag's or a spare part's name all it needs; every other name takes one. */
  titleLines?: 1 | 2 | "wrap";
  /** Only where the title is a figure: its digits, or a line through it. */
  titleStyle?: StyleProp<TextStyle>;
  /** Ended, archived or hidden from most people: the name in quiet text. */
  quiet?: boolean;
  /** The one figure people look for. It is never cut. */
  figure?: string;
  /** The state's colour, where the figure is late or used up. */
  figureColor?: string;
  /** The second line: the code and place. */
  under?: ReactNode;
  /** One state, as a `StatusLine` in its `row` size or a quiet tag. */
  state?: ReactNode;
  /** Lines below the second. */
  children?: ReactNode;
  /** What a screen reader says for the whole row. */
  label: string;
  hint?: string;
  onPress?: () => void;
  onLongPress?: () => void;
  actions?: ComponentProps<typeof Press>["actions"];
  /** For moving a screen reader's focus to a row that opens something. */
  pressRef?: ComponentProps<typeof Press>["ref"];
}) {
  const { colors, platform, type, fontScale } = useShell();
  const { width } = useWindowDimensions();
  const large = fontScale >= largeTextScale;
  const row = [
    styles.listRow,
    { minHeight: phoneSizes.fact.tappable[platform] },
    beside && !large ? styles.besideWords : null,
  ];
  const body = (
    <>
      <View style={[styles.listBody, large && styles.listStack]}>
        {leading ? (
          <View style={[styles.mark, large && styles.markAbove]}>
            {leading}
          </View>
        ) : null}
        <View
          style={[
            styles.listWords,
            large ? null : styles.fill,
            (leading || beside) && !large ? { minHeight: rowMark } : null,
          ]}
        >
          <View style={large ? styles.listStack : styles.titleLine}>
            <HumText
              type="body-large"
              text={type.rowTitle}
              color={quiet ? colors.textSecondary : colors.textPrimary}
              lines={{ normal: titleLines, large: "wrap" }}
              maxScale={wholeWordScale(
                title,
                type.rowTitle.fontSize,
                width - (screenMargin + phoneSizes.panel.padding) * 2 - 26,
              )}
              style={[large ? null : styles.fill, titleStyle]}
            >
              {title}
            </HumText>
            {figure ? (
              <HumText
                type="body"
                text={type.rowMeta}
                tabular
                color={figureColor ?? colors.textSecondary}
                style={[styles.figure, figureColor ? styles.strong : null]}
              >
                {figure}
              </HumText>
            ) : null}
          </View>
          <WordsBy by={by} />
          {under || state ? (
            <View style={large ? styles.listStack : styles.secondLine}>
              {typeof under === "string" ? (
                <HumText
                  type="body"
                  text={type.rowMeta}
                  color={colors.textSecondary}
                  lines={{ normal: 1, large: "wrap" }}
                  style={large ? undefined : styles.fill}
                >
                  {under}
                </HumText>
              ) : under ? (
                <View style={large ? undefined : styles.fill}>{under}</View>
              ) : null}
              {state && !large ? (
                <View style={styles.state}>{state}</View>
              ) : (
                state
              )}
            </View>
          ) : null}
          {children}
        </View>
      </View>
      {platform === "ios" && onPress ? (
        <Icon
          name="chevron-right"
          size={iconSize.compact}
          color={colors.textMuted}
        />
      ) : null}
    </>
  );
  const words =
    !onPress && !onLongPress ? (
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={spokenText(label)}
        style={row}
      >
        {body}
      </View>
    ) : (
      <Press
        ref={pressRef}
        label={label}
        hint={hint}
        onPress={onPress}
        onLongPress={onLongPress}
        actions={actions}
        style={row}
        pressedStyle={{ backgroundColor: colors.surfaceElevated }}
      >
        {body}
      </Press>
    );
  if (!beside) return words;
  return (
    <View style={large ? null : styles.besideRow}>
      <View style={[styles.mark, styles.beside, large && styles.besideAbove]}>
        {beside}
      </View>
      {words}
    </View>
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
  const { colors, scheme } = useShell();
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
    borderRadius: phoneSizes.card.radius,
    borderWidth: 1,
    overflow: "hidden",
  },
  cell: {
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    overflow: "hidden",
  },
  cellFirst: {
    borderTopWidth: 1,
    borderTopLeftRadius: phoneSizes.card.radius,
    borderTopRightRadius: phoneSizes.card.radius,
  },
  cellLast: {
    borderBottomLeftRadius: phoneSizes.card.radius,
    borderBottomRightRadius: phoneSizes.card.radius,
  },
  lead: {
    borderRadius: phoneSizes.panel.radius,
    borderWidth: 1,
    padding: phoneSizes.panel.padding,
    gap: spacing.md,
  },
  line: { height: 1 },
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderRadius: phoneSizes.card.radius,
    borderWidth: 1,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  noticeStack: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: spacing.unit,
  },
  noticeBody: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  noticeWords: { gap: 2 },
  noticeCorner: {
    position: "absolute",
    top: phoneSizes.row.paddingVertical,
    right: phoneSizes.panel.padding,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  fill: { flex: 1 },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  listBody: { flex: 1, flexDirection: "row", gap: spacing.md },
  listStack: { flexDirection: "column", gap: spacing.unit },
  listWords: { justifyContent: "center", gap: 2 },
  mark: {
    minWidth: rowMark,
    minHeight: rowMark,
    alignItems: "center",
    justifyContent: "center",
  },
  markAbove: { alignSelf: "flex-start", alignItems: "flex-start" },
  besideRow: { flexDirection: "row", alignItems: "center" },
  beside: { marginLeft: phoneSizes.panel.padding },
  besideAbove: {
    alignSelf: "flex-start",
    marginTop: phoneSizes.row.paddingVertical,
  },
  besideWords: { flex: 1, paddingLeft: spacing.md },
  titleLine: { flexDirection: "row", alignItems: "baseline", gap: spacing.md },
  figure: { flexShrink: 0 },
  secondLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  // Its words wrap before they push the place out of the line.
  state: { flexShrink: 0, maxWidth: "65%" },
  rail: {
    borderRadius: phoneSizes.card.radius,
    borderWidth: 1,
    padding: phoneSizes.panel.padding,
    gap: spacing.sm,
  },
});
