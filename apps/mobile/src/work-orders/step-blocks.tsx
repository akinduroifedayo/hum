import { spokenText } from "@hum/session";
import {
  iconSize,
  type PhoneTextStyle,
  phoneSizes,
  spacing,
} from "@hum/tokens";
import { type ReactNode, type Ref, useContext, useRef, useState } from "react";
import {
  type HostInstance,
  StyleSheet,
  TextInput,
  type TextInputInstance,
  useWindowDimensions,
  View,
} from "react-native";
import { buttonLook, lockedButton } from "../primitives";
import { ActionButton } from "../shell/action-button";
import { RevealField, type ViewRef } from "../shell/focus-reveal.ts";
import { Icon, type IconName } from "../shell/icons";
import {
  largeTextScale,
  screenMargin,
  wholeWordScale,
} from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { Panel } from "./blocks";

// The pieces the work step screens share. Every row, note and card keeps its
// icon in one column and its words in the next, so the words line up down the
// whole screen.

/** Sizes DESIGN.md's phone list has no role for, on its body face. */
export function useStepType() {
  const { type } = useShell();
  const size = (
    fontSize: number,
    lineHeight: number,
    fontWeight: PhoneTextStyle["fontWeight"],
  ): PhoneTextStyle => ({ ...type.fact, fontSize, lineHeight, fontWeight });
  return {
    ...type,
    /** The step in use. */
    stepTitle: size(20, 26, "600"),
    /** The number a person is entering. */
    entry: size(28, 34, "600"),
    /** The one figure a sheet is about. */
    total: size(48, 56, "700"),
    totalUnit: size(22, 56, "600"),
  };
}

/** The icon column: as high as the first line beside it, at every text size. */
export function Lane({
  icon,
  color,
  size = iconSize.standard,
  line = 22,
  children,
}: {
  icon?: IconName;
  color?: string;
  size?: number;
  /** The line height of the words beside it. */
  line?: number;
  children?: ReactNode;
}) {
  const { colors, fontScale } = useShell();
  return (
    <View style={[styles.lane, { height: line * fontScale }]}>
      {icon ? (
        <Icon name={icon} size={size} color={color ?? colors.textSecondary} />
      ) : (
        children
      )}
    </View>
  );
}

/** Words with their icon in the icon column, or the column left empty. */
export function StepNote({
  icon,
  color,
  polite = true,
  children,
}: {
  icon?: IconName;
  color?: string;
  /** Read out when it changes. */
  polite?: boolean;
  children: ReactNode;
}) {
  const { colors, type } = useShell();
  const ink = color ?? colors.textSecondary;
  return (
    <View
      style={styles.line}
      accessibilityLiveRegion={polite ? "polite" : undefined}
    >
      <Lane
        icon={icon}
        color={ink}
        size={phoneSizes.statusIcon}
        line={type.status.lineHeight}
      />
      <HumText
        type="body"
        text={type.status}
        tabular
        color={ink}
        style={styles.fill}
      >
        {children}
      </HumText>
    </View>
  );
}

/** Lines a control up with the words, past the icon column. */
export function Indent({ children }: { children: ReactNode }) {
  return <View style={styles.indent}>{children}</View>;
}

/**
 * One step of a list. The step in use is the one card with a blue outline;
 * one that still holds typed words stays open without it, so nothing typed is
 * ever put away. Every other step is a plain row.
 */
export function StepFrame({
  icon,
  iconColor,
  title,
  spoken,
  hint,
  detail,
  detailColor,
  asks,
  done,
  active,
  open,
  first,
  onOpen,
  onLayout,
  control,
  noted = false,
  children,
}: {
  icon: IconName;
  iconColor?: string;
  title: string;
  /** What a screen reader says for the step. */
  spoken: string;
  hint?: string;
  /** The result, or what the step asks for. */
  detail?: string | null;
  detailColor?: string;
  /** What the step asked for, quietly under its result. */
  asks?: string | null;
  done: boolean;
  active: boolean;
  open: boolean;
  /** No line above it. */
  first: boolean;
  /** Undefined when nothing can be recorded here. */
  onOpen?: () => void;
  onLayout?: React.ComponentProps<typeof View>["onLayout"];
  control: ReactNode;
  /** `children` draws something. */
  noted?: boolean;
  /** Sync, refusals, late results and follow-up work: always shown. */
  children?: ReactNode;
}) {
  const { colors, type } = useShell();
  const { stepTitle } = useStepType();
  const { width } = useWindowDimensions();
  const text = open ? stepTitle : done ? type.fact : type.rowTitle;
  const lane = iconSize.large + spacing.md;
  const room =
    width -
    (screenMargin + phoneSizes.panel.padding + 1) * 2 -
    (open || !onOpen ? lane : lane * 2);
  const head = (
    <>
      <Lane icon={icon} color={iconColor} line={text.lineHeight} />
      <View style={styles.words}>
        <HumText
          type="body-large"
          text={text}
          maxScale={wholeWordScale(title, text.fontSize, room)}
          color={done && !open ? colors.textSecondary : colors.textPrimary}
        >
          {title}
        </HumText>
        {detail ? (
          <HumText
            type="body"
            text={open ? type.status : type.checkReason}
            tabular
            color={detailColor ?? colors.textSecondary}
          >
            {detail}
          </HumText>
        ) : null}
        {asks ? (
          <HumText
            type="body"
            text={open ? type.status : type.checkReason}
            tabular
            color={colors.textSecondary}
          >
            {asks}
          </HumText>
        ) : null}
      </View>
    </>
  );
  return (
    <View
      onLayout={onLayout}
      style={
        open
          ? [
              styles.card,
              {
                backgroundColor: colors.surface,
                borderColor: active ? colors.focus : colors.hairline,
              },
            ]
          : [
              styles.row,
              {
                borderTopWidth: first ? 0 : 1,
                borderTopColor: colors.hairline,
              },
            ]
      }
    >
      {open || !onOpen ? (
        <View
          accessible
          accessibilityLabel={spokenText(spoken)}
          accessibilityHint={hint}
          accessibilityState={active ? { selected: true } : undefined}
          style={[styles.head, !open && styles.headRow]}
        >
          {head}
        </View>
      ) : (
        <Press
          label={spoken}
          hint={hint}
          state={{ expanded: false }}
          onPress={onOpen}
          pressedStyle={{ backgroundColor: colors.surfaceElevated }}
          style={[styles.head, styles.headRow]}
        >
          {head}
          <Lane
            icon="chevron-down"
            size={iconSize.small}
            line={text.lineHeight}
          />
        </Press>
      )}
      {open ? control : null}
      {noted ? (
        <View style={[styles.notes, !open && styles.notesRow]}>{children}</View>
      ) : null}
    </View>
  );
}

/** Two answers of equal size, side by side, stacked at large text sizes. */
export function AnswerPair({ children }: { children: ReactNode }) {
  const { fontScale } = useShell();
  return (
    <View
      style={[
        styles.pair,
        fontScale >= largeTextScale && { flexDirection: "column" },
      ]}
    >
      {children}
    </View>
  );
}

export function Answer({
  label,
  spoken,
  icon,
  selected,
  color,
  edge,
  onPress,
}: {
  label: string;
  spoken: string;
  icon: IconName;
  selected: boolean;
  /** The answer's own colour, once it is chosen. */
  color: string;
  edge: string;
  onPress?: () => void;
}) {
  const { colors, type, fontScale } = useShell();
  const ink = selected ? color : colors.textPrimary;
  return (
    <Press
      label={spoken}
      state={{ selected, disabled: !onPress }}
      onPress={onPress}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
      style={[
        styles.answer,
        fontScale < largeTextScale && styles.fill,
        {
          backgroundColor: colors.surface,
          borderColor: selected ? edge : colors.controlLine,
        },
      ]}
    >
      <Icon name={icon} size={iconSize.prominent} color={ink} />
      <HumText
        type="body-large"
        text={type.barButton}
        color={ink}
        style={styles.shrink}
      >
        {label}
      </HumText>
      {selected ? (
        <Icon name="check" size={iconSize.small} color={ink} />
      ) : null}
    </Press>
  );
}

/** A figure to type: large, with its unit beside it. */
export function EntryField({
  label,
  unit,
  placeholder,
  value,
  onChange,
  onFocus,
  keyboard,
  invalid = false,
}: {
  label: string;
  unit: string | null;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  onFocus?: () => void;
  keyboard: React.ComponentProps<typeof TextInput>["keyboardType"];
  invalid?: boolean;
}) {
  const { colors, fontScale } = useShell();
  const { entry, fact } = useStepType();
  // At the largest sizes a long unit would squeeze the figure out of sight.
  const large = fontScale >= largeTextScale;
  return (
    <View
      style={[
        styles.entry,
        large && styles.entryStacked,
        {
          backgroundColor: colors.surface,
          borderColor: invalid ? colors.redline : colors.controlLine,
        },
      ]}
    >
      <TextInput
        accessibilityLabel={spokenText(label)}
        value={value}
        onChangeText={onChange}
        onFocus={onFocus}
        placeholder={placeholder}
        placeholderTextColor={colors.textSecondary}
        keyboardType={keyboard}
        selectionColor={colors.focus}
        style={[
          // An empty field asks in the size of other words, so the question fits.
          value === "" && placeholder ? fact : entry,
          styles.entryInput,
          !large && styles.fill,
          { color: colors.textPrimary, lineHeight: undefined },
        ]}
      />
      {unit ? (
        <HumText type="body-large" text={fact} color={colors.textSecondary}>
          {unit}
        </HumText>
      ) : null}
    </View>
  );
}

/**
 * A text field, its label over it, with an outline that reads at 3:1 and the
 * error right under it.
 */
/** What a field or a set of choices is for, above it. */
export function FieldLabel({ children }: { children: ReactNode }) {
  const { colors, type } = useShell();
  return (
    <HumText type="body-large" text={type.rowTitle} color={colors.textPrimary}>
      {children}
    </HumText>
  );
}

export function StepInput({
  label,
  help,
  error,
  invalid,
  value,
  onChange,
  onFocus,
  multiline,
  keyboard,
  editable,
  placeholder,
  inputRef,
  preserveCase = false,
  highlighted = false,
  search = false,
}: {
  label: string;
  help?: string;
  error?: string | null;
  invalid?: boolean;
  value: string;
  onChange: (text: string) => void;
  onFocus?: () => void;
  inputRef?: Ref<TextInputInstance>;
  multiline?: boolean;
  keyboard?: "decimal-pad" | "number-pad" | "email-address";
  editable?: boolean;
  placeholder?: string;
  preserveCase?: boolean;
  /** The field a numbered mark on a photo points at. */
  highlighted?: boolean;
  /** A search box: names and codes aren't corrected. */
  search?: boolean;
}) {
  const { colors, type } = useShell();
  const [focused, setFocused] = useState(false);
  const frame = useRef<ViewRef>(null);
  const reveal = useContext(RevealField);
  const plain = preserveCase || keyboard === "email-address";
  return (
    <View
      ref={frame}
      collapsable={false}
      style={styles.field}
      onLayout={() => {
        if (focused && frame.current) reveal(frame.current, true);
      }}
    >
      <FieldLabel>{label}</FieldLabel>
      <TextInput
        ref={inputRef}
        accessibilityLabel={spokenText(label)}
        accessibilityHint={error ?? help}
        value={value}
        editable={editable}
        onChangeText={onChange}
        onFocus={() => {
          setFocused(true);
          if (frame.current) reveal(frame.current, true);
          onFocus?.();
        }}
        onBlur={() => {
          setFocused(false);
          if (frame.current) reveal(frame.current, false);
        }}
        multiline={multiline}
        keyboardType={keyboard}
        autoCapitalize={plain ? "none" : undefined}
        autoCorrect={plain || search ? false : undefined}
        spellCheck={search ? false : undefined}
        placeholder={placeholder}
        placeholderTextColor={colors.textSecondary}
        selectionColor={colors.focus}
        style={[
          type.fact,
          styles.input,
          multiline && styles.multiline,
          {
            lineHeight: undefined,
            color: colors.textPrimary,
            backgroundColor:
              editable === false ? colors.surfaceSubtle : colors.surface,
            borderColor:
              error || invalid
                ? colors.redline
                : focused
                  ? colors.focus
                  : highlighted
                    ? colors.textPrimary
                    : colors.controlLine,
          },
        ]}
      />
      {error || help ? (
        <HumText
          type="body"
          text={type.checkReason}
          color={error ? colors.redlineText : colors.textSecondary}
          accessibilityLiveRegion={error ? "polite" : undefined}
        >
          {error || help}
        </HumText>
      ) : null}
    </View>
  );
}

const quiet = () => {};

/**
 * A field and all that follows it up to its button. While the field is in use
 * the page keeps them in sight together, or as much as fits over the keyboard:
 * the label and the box, then the box (`useFocusReveal`).
 */
export function FieldWithButton({ children }: { children: ReactNode }) {
  const group = useRef<ViewRef>(null);
  const used = useRef(false);
  const reveal = useContext(RevealField);
  const tell = (on: boolean) => {
    used.current = on;
    if (group.current) reveal(group.current, on);
  };
  return (
    <View
      ref={group}
      collapsable={false}
      style={styles.fieldWithButton}
      onFocus={() => tell(true)}
      onBlur={() => tell(false)}
      onLayout={() => {
        if (used.current) tell(true);
      }}
    >
      <RevealField.Provider value={quiet}>{children}</RevealField.Provider>
    </View>
  );
}

/** Rows to choose one of. */
export function ChoiceCard({
  label,
  invalid = false,
  children,
}: {
  label: string;
  /** Nothing chosen yet, and one is needed. */
  invalid?: boolean;
  children: ReactNode;
}) {
  const { colors } = useShell();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={spokenText(label)}>
      <Panel style={invalid ? { borderColor: colors.redline } : null}>
        {children}
      </Panel>
    </View>
  );
}

/** One choice: the whole row is the target, and the ring and fill say which. */
export function ChoiceRow({
  label,
  detail,
  icon,
  chosen,
  onPress,
}: {
  label: string;
  detail?: string | null;
  icon?: IconName;
  chosen: boolean;
  onPress?: () => void;
}) {
  const { colors, type } = useShell();
  return (
    <Press
      label={[label, detail].filter(Boolean).join(", ")}
      role="radio"
      state={{ checked: chosen, selected: chosen, disabled: !onPress }}
      onPress={onPress}
      pressedStyle={{ backgroundColor: colors.surfaceElevated }}
      style={[
        styles.choice,
        chosen ? { backgroundColor: colors.focusBg } : null,
      ]}
    >
      <Lane>
        <View
          style={[
            styles.ring,
            { borderColor: chosen ? colors.focus : colors.controlLine },
          ]}
        >
          {chosen ? (
            <View style={[styles.dot, { backgroundColor: colors.focus }]} />
          ) : null}
        </View>
      </Lane>
      <View style={styles.words}>
        <HumText
          type="body-large"
          text={chosen ? type.rowTitle : type.fact}
          color={colors.textPrimary}
        >
          {label}
        </HumText>
        {detail ? (
          <HumText
            type="body"
            text={type.checkReason}
            color={colors.textSecondary}
          >
            {detail}
          </HumText>
        ) : null}
      </View>
      {icon ? (
        <Lane
          icon={icon}
          size={iconSize.prominent}
          color={chosen ? colors.textPrimary : colors.textSecondary}
        />
      ) : null}
    </Press>
  );
}

/** A button inside a screen's content. The bar keeps the one filled button. */
export function StepButton(
  props: Omit<React.ComponentProps<typeof ActionButton>, "size" | "tone">,
) {
  return <ActionButton {...props} tone="secondary" size="list" />;
}

/** `StepButton` for a caller that sends the screen reader back to it. */
export function StepRefButton({
  label,
  spoken = label,
  disabled = false,
  ref,
  onPress,
}: {
  label: string;
  spoken?: string;
  disabled?: boolean;
  ref: Ref<HostInstance>;
  onPress: () => void;
}) {
  const { colors, scheme, motion, type } = useShell();
  const paint = disabled
    ? lockedButton(colors)
    : buttonLook(colors, scheme, "secondary", "default", motion);
  return (
    <Press
      ref={ref}
      label={spoken}
      state={disabled ? { disabled: true } : undefined}
      onPress={disabled ? undefined : onPress}
      style={[
        styles.refButton,
        {
          backgroundColor: paint.backgroundColor,
          borderColor: paint.borderColor,
        },
      ]}
    >
      <HumText
        type="body-large"
        text={type.rowTitle}
        color={paint.color}
        style={styles.refLabel}
      >
        {label}
      </HumText>
    </Press>
  );
}

/** Loading rows where the real rows will land, still. */
export function StepBones({
  label,
  rows = 3,
}: {
  label: string;
  rows?: number;
}) {
  const { colors } = useShell();
  const bone = { backgroundColor: colors.skeleton };
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={spokenText(label)}
      accessibilityState={{ busy: true }}
    >
      {Array.from({ length: rows }, (_, i) => (
        <View
          key={i}
          style={[
            styles.boneRow,
            {
              borderTopWidth: i === 0 ? 0 : 1,
              borderTopColor: colors.hairline,
            },
          ]}
        >
          <View style={[styles.boneMark, bone]} />
          <View style={styles.boneWords}>
            <View style={[styles.bone, bone, { width: "70%" }]} />
            <View style={[styles.bone, bone, { width: "40%" }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  lane: {
    width: iconSize.large,
    alignItems: "center",
    justifyContent: "center",
  },
  line: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  indent: { paddingLeft: iconSize.large + spacing.md, gap: spacing.sm },
  words: { flex: 1, gap: 2 },
  card: {
    marginVertical: spacing.sm,
    borderRadius: phoneSizes.panel.radius,
    borderWidth: 1,
    padding: phoneSizes.panel.padding,
    gap: spacing.md,
  },
  // A row on the page starts where a card's content does, past its line.
  row: { paddingHorizontal: phoneSizes.panel.padding + 1 },
  notes: { gap: spacing.sm },
  notesRow: { paddingBottom: phoneSizes.row.paddingVertical },
  head: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  headRow: {
    minHeight: phoneSizes.target.android,
    marginHorizontal: -(phoneSizes.panel.padding + 1),
    paddingHorizontal: phoneSizes.panel.padding + 1,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  pair: { flexDirection: "row", gap: spacing.md },
  answer: {
    minHeight: phoneSizes.barButton.height,
    borderRadius: phoneSizes.barButton.radius,
    borderWidth: 1.5,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    padding: spacing.sm,
  },
  entry: {
    minHeight: 64,
    borderRadius: phoneSizes.barButton.radius,
    borderWidth: 1,
    paddingHorizontal: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  entryStacked: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: 0,
    paddingBottom: spacing.sm,
  },
  entryInput: {
    minHeight: 62,
    paddingVertical: spacing.sm,
    fontVariant: ["tabular-nums"],
  },
  field: { gap: 6 },
  fieldWithButton: { gap: spacing.md },
  input: {
    minHeight: 48,
    borderRadius: phoneSizes.check.buttonRadius,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  multiline: { minHeight: 88, textAlignVertical: "top" },
  refButton: {
    minHeight: phoneSizes.check.buttonHeight,
    borderRadius: phoneSizes.check.buttonRadius,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  refLabel: { textAlign: "center" },
  choice: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
    paddingHorizontal: phoneSizes.panel.padding,
    paddingVertical: 15,
  },
  ring: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  boneRow: {
    flexDirection: "row",
    gap: spacing.md,
    paddingHorizontal: phoneSizes.panel.padding + 1,
    paddingVertical: phoneSizes.row.paddingVertical,
  },
  boneMark: { width: iconSize.large, height: 22, borderRadius: 11 },
  boneWords: { flex: 1, gap: spacing.sm },
  bone: { height: 14, borderRadius: 7 },
});
