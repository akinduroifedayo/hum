import { type ChecklistStepFields, spokenText } from "@hum/session";
import { iconSize, type PhoneTextStyle, spacing } from "@hum/tokens";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import type { Pill } from "../locations/view.ts";
import { dottedText } from "../primitives.ts";
import { Icon, type IconName } from "../shell/icons";
import { barShowsTitle } from "../shell/layout.ts";
import { HumText, LargeTitle, useShell } from "../shell/ui";
import { PanelRow, StatusLine, toneLook } from "../work-orders/blocks";
import { stepKindIcon } from "../work-orders/checklist.ts";
import { Lane } from "../work-orders/step-blocks";
import { stepLine } from "./contents.ts";
import { pmCopy } from "./copy.ts";

/**
 * One fact of a PM or a route in its card: what it is, then the figure or the
 * word people look for (DESIGN.md, Phones, A PM). Said as one, whether or not
 * it opens anything.
 */
export function PmFact({
  icon,
  color,
  label,
  value,
  quiet,
  state,
  lines = [],
  spoken,
  onPress,
}: {
  icon: IconName;
  /** The state's colour, where the value is a state in words. */
  color?: string;
  label: string;
  value: string;
  /** Quiet words after the value, as `Likely first`. */
  quiet?: string | null;
  /** One state under the value: an icon and a word. */
  state?: ReactNode;
  lines?: readonly (string | null | undefined)[];
  /** The whole row in words, for a screen reader. */
  spoken: string;
  onPress?: () => void;
}) {
  const { colors, type } = useShell();
  const shown = lines.filter((line): line is string => Boolean(line));
  const line = type.fact.lineHeight;
  const body = (
    <>
      <Lane icon={icon} color={color} line={line} />
      <View style={styles.text}>
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {label}
        </HumText>
        <HumText
          type="body"
          text={type.fact}
          tabular
          color={color ?? colors.textPrimary}
        >
          {value}
          {quiet ? (
            <HumText
              type="body"
              text={type.rowMeta}
              color={colors.textSecondary}
            >
              {` · ${quiet}`}
            </HumText>
          ) : null}
        </HumText>
        {state}
        {shown.map((text) => (
          <HumText
            key={text}
            type="body"
            text={type.rowMeta}
            tabular
            color={colors.textSecondary}
          >
            {text}
          </HumText>
        ))}
      </View>
      {onPress ? (
        <Lane icon="chevron-right" size={iconSize.compact} line={line} />
      ) : null}
    </>
  );
  return onPress ? (
    <PanelRow label={spoken} onPress={onPress} style={styles.row}>
      {body}
    </PanelRow>
  ) : (
    <View accessible accessibilityLabel={spokenText(spoken)}>
      <PanelRow style={styles.row}>{body}</PanelRow>
    </View>
  );
}

/** `Late · still open`: the same words as in the compliance report, never red alone. */
export function LateOpen() {
  const { colors } = useShell();
  return (
    <StatusLine
      size="row"
      icon="alert"
      label={pmCopy.lateOpen}
      color={colors.redlineText}
    />
  );
}

/** An outcome's or state's icon and ink, for a fact that is that state. */
export function usePillInk(pill: Pill): { icon: IconName; color: string } {
  const { colors } = useShell();
  const look = toneLook(colors, pill.tone);
  return { icon: pill.icon ?? look.icon ?? "clock", color: look.color };
}

/**
 * The head of a PM's or a route's page (DESIGN.md, Phones, The record): its
 * name, its state in words, then where it belongs. The code stands in the top
 * bar and joins the last line at the sizes where the bar has no room for it.
 */
export function PmHead({
  title,
  code,
  pill,
  line,
}: {
  title: string;
  code: string | null;
  pill: Pill | null;
  line: readonly (string | null)[];
}) {
  const { colors, platform, fontScale, type } = useShell();
  const ink = usePillInk(pill ?? { label: "", tone: "slate" });
  const under = [barShowsTitle(platform, fontScale) ? null : code, ...line]
    .filter(Boolean)
    .join(" · ");
  return (
    <View style={[styles.head, platform === "ios" ? null : styles.margin]}>
      <LargeTitle kind="record" text={title} />
      {pill ? <StatusLine label={pill.label} {...ink} /> : null}
      {under ? (
        <HumText type="body" text={type.rowMeta} color={colors.textSecondary}>
          {under}
        </HumText>
      ) : null}
    </View>
  );
}

/** One more line of a PM or a route in a list, with its icon if it has one. */
export function RowNote({
  icon,
  color,
  text,
}: {
  icon?: IconName;
  /** The icon's colour, where it asks for a look. */
  color?: string;
  text: string;
}) {
  const { colors, type } = useShell();
  const words = (
    <HumText
      type="body"
      text={type.rowMeta}
      color={colors.textSecondary}
      style={icon ? styles.words : undefined}
    >
      {dottedText(text)}
    </HumText>
  );
  if (!icon) return words;
  return (
    <View style={styles.note}>
      <Icon
        name={icon}
        size={iconSize.compact}
        color={color ?? colors.textSecondary}
      />
      {words}
    </View>
  );
}

/** A row's place in a numbered list: room for two digits, so the words line up. */
export function RowNumber({
  value,
  text,
}: {
  value: number;
  /** The text the row's first line is in. */
  text: PhoneTextStyle;
}) {
  const { colors } = useShell();
  return (
    <HumText
      type="body"
      text={text}
      tabular
      color={colors.textSecondary}
      style={styles.number}
    >
      {String(value)}
    </HumText>
  );
}

/** A checklist step as a PM holds it: number, kind of answer, instruction. */
export function StepRow({
  number,
  step,
}: {
  number: number;
  step: ChecklistStepFields;
}) {
  const { colors, type } = useShell();
  const kind = stepLine(step);
  return (
    <View
      accessible
      accessibilityLabel={spokenText(
        [step.title, kind].filter(Boolean).join(", "),
      )}
    >
      <PanelRow style={styles.row}>
        <RowNumber value={number} text={type.fact} />
        <Lane icon={stepKindIcon[step.kind]} line={type.fact.lineHeight} />
        <View style={styles.text}>
          <HumText type="body" text={type.fact} color={colors.textPrimary}>
            {step.title}
          </HumText>
          {kind ? <RowNote text={kind} /> : null}
        </View>
      </PanelRow>
    </View>
  );
}

const styles = StyleSheet.create({
  number: { minWidth: 20, textAlign: "right" },
  note: { flexDirection: "row", alignItems: "center", gap: spacing.unit },
  words: { flexShrink: 1 },
  head: { gap: spacing.sm, paddingHorizontal: spacing.unit },
  margin: { marginHorizontal: spacing.lg },
  row: { alignItems: "flex-start" },
  text: { flex: 1, gap: 2 },
});
