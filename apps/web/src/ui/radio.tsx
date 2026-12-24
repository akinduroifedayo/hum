// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import {
  type CSSProperties,
  createElement,
  type JSX,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type RefCallback,
  useCallback,
  useEffect,
  useRef,
} from "react";
import {
  RadioButton as AriaRadioButton,
  RadioField as AriaRadioField,
  type RadioFieldProps as AriaRadioFieldProps,
  RadioGroup as AriaRadioGroup,
  type RadioGroupProps as AriaRadioGroupProps,
} from "react-aria-components";
import { cx } from "./cx.ts";
import { FieldErrorText, HintText } from "./hint-text.tsx";
import { Label } from "./label.tsx";

/**
 * Radio, in Hum's look: the 18px dot (`--checkbox-size`, as Hum's AI radio
 * uses) with its own label beside it in body type (DESIGN.md › Field labels
 * (web)). BoardUI's `sm` size is out (one Hum size).
 *   empty     sheet fill, 1px `--border-control` edge; `--text-secondary` on
 *             hover, `--signal-redline-text` when the group is invalid
 *   selected  blue fill (`--link-fg`) with an 8px dot in the sheet colour,
 *             drawn at once
 *
 * BoardUI's gradient, inset highlight, crossfade and scaling inner dot are
 * out (no drawn animation, 100+ a day; colour changes are instant).
 *
 * `RadioGroup` + `Radio` are built on React Aria 1.23's RadioGroup, RadioField
 * and RadioButton (its Radio is deprecated): one Tab stop per group, arrow
 * keys among the enabled options, form semantics, label association. A text
 * box or button inside the group takes `keepArrowKeys` as its `onKeyDown`, so
 * its arrow keys stay with it. The bare `RadioDot` is exported for menu rows that manage
 * selection themselves, where a nested focusable radio would be invalid.
 *
 * `RadioChoice` is the same radio drawn as a whole card (asset states, label
 * sizes, push modes): no dot of its own, the screen's card class on the label
 * element, and the card's content as children, or a function of
 * `{ isSelected, isFocusVisible, isDisabled }` when the card draws its own
 * tick or a `RadioDot`. The input stays inside the label, so a card's
 * `:has(:focus-visible)` and `:has(:disabled)` rules keep working.
 * `optionsClassName` on the group replaces the stacked list with the
 * screen's own grid or row. React Aria keeps `aria-busy` off the group, so
 * `isBusy` sets it there.
 */

// i18n-ignore: Tailwind classes, not words
const styles = {
  dot: "relative box-border flex size-(--checkbox-size) shrink-0 items-center justify-center rounded-full border border-solid",

  empty: "bg-background-primary-default border-border-checkbox-default",
  emptyHover: "group-ui-hover/radio:border-border-checkbox-hover",
  invalid: "bg-background-primary-default border-border-error-default",
  emptyPress:
    "group-ui-press/radio:shadow-[inset_0_0_0_999px_var(--border-hairline)]",
  // A chosen circle stays blue under the pointer, as a filled button does.
  selected: [
    "border-link bg-link",
    "group-ui-hover/radio:shadow-[inset_0_0_0_999px_var(--btn-primary-hover-overlay)]",
    "group-ui-press/radio:shadow-[inset_0_0_0_999px_var(--btn-primary-press-overlay)]",
  ].join(" "),

  inner: "size-2 rounded-full bg-sheet",

  focus: "ui-focus-ring",
  groupFocus: "group-ui-focus/radio:ui-focus-ring",

  // `group/radio`: the dot reads hover, press and focus from this label.
  // `relative`: the hidden input stays in its own row. Without it, choosing
  // an option far down a page scrolls the whole page away.
  row: [
    "group/radio relative inline-flex min-w-0 items-start gap-2 select-none",
    "font-sans text-body text-text-primary",
    // The target is 32px high, 44px under a finger, past the line of text.
    "before:absolute before:inset-x-0 before:-inset-y-1.5 pointer-coarse:before:-inset-y-3",
    "cursor-pointer ui-disabled",
  ].join(" "),
  // The 18px dot in the middle of the first 20px line.
  rowDot: "mt-px",

  text: "relative min-w-0 [overflow-wrap:anywhere]",

  // As the Checkbox field: the row fills the option's width, so the whole
  // line takes the click.
  field: "flex min-w-0 flex-col",

  group: "flex min-w-0 flex-col gap-1.5",
  options:
    "flex flex-col gap-3 data-[orientation=horizontal]:flex-row pointer-coarse:gap-6",

  // A card's field wrapper leaves no box, so cards sit in the screen's grid.
  choiceField: "contents",
  choice: "relative",
} as const;

// i18n-ignore: key names, not words
const ARROWS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

/**
 * For a text box or button that sits inside a RadioGroup, as its
 * `onKeyDown`. React Aria moves the selection on any arrow key inside the
 * group; this keeps the four arrow keys with the control instead.
 */
export function keepArrowKeys(event: KeyboardEvent) {
  if (ARROWS.has(event.key)) event.stopPropagation();
}

export interface RadioDotProps {
  selected?: boolean;
  /** Draws the field's error edge while not selected. */
  invalid?: boolean;
  /** Draws the keyboard focus ring around the glyph. */
  focusVisible?: boolean;
  className?: string;
}

/** The bare radio glyph: presentation only, no interaction or semantics. */
export function RadioDot({
  selected = false,
  invalid = false,
  focusVisible = false,
  className,
}: RadioDotProps) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        styles.dot,
        selected
          ? styles.selected
          : invalid
            ? cx(styles.invalid, styles.emptyPress)
            : cx(styles.empty, styles.emptyHover, styles.emptyPress),
        styles.groupFocus,
        focusVisible && styles.focus,
        className,
      )}
    >
      {selected ? <span className={styles.inner} /> : null}
    </span>
  );
}

/* ------------------------------------------------------------------- group */

export interface RadioGroupProps
  extends Omit<AriaRadioGroupProps, "children" | "className"> {
  /** The group's visible name, in field-label type; names the group. */
  label?: ReactNode;
  isOptional?: boolean;
  /** Shown under the options while the group is invalid. */
  errorMessage?: ReactNode;
  hint?: ReactNode;
  /** Radio children. */
  children?: ReactNode;
  className?: string;
  /** Replaces the stacked list around the options with the screen's own
   *  grid or row; `""` leaves a plain block. */
  optionsClassName?: string;
  /** Marks the group `aria-busy` while a pick is saving. */
  isBusy?: boolean;
  ref?: Ref<HTMLDivElement>;
}

/**
 * Wraps a set of Radios: arrow-key navigation, single selection, form value.
 * Laid out as a field (DESIGN.md › Forms and fields): the visible label
 * that names the group, the options, the error, then the help line, 6px
 * apart.
 */
export function RadioGroup({
  label,
  isOptional,
  errorMessage,
  hint,
  children,
  className,
  optionsClassName,
  isBusy = false,
  ref,
  ...props
}: RadioGroupProps) {
  const group = useRef<HTMLDivElement | null>(null);
  const setGroup: RefCallback<HTMLDivElement> = useCallback(
    (node) => {
      group.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );
  useEffect(() => {
    if (isBusy) group.current?.setAttribute("aria-busy", "true");
    else group.current?.removeAttribute("aria-busy");
  }, [isBusy]);
  return (
    <AriaRadioGroup
      ref={setGroup}
      {...props}
      className={cx(styles.group, className)}
    >
      {({ orientation }) => (
        <>
          {label ? <Label isOptional={isOptional}>{label}</Label> : null}
          <div
            data-orientation={orientation}
            className={optionsClassName ?? styles.options}
          >
            {children}
          </div>
          {errorMessage ? (
            <FieldErrorText>{errorMessage}</FieldErrorText>
          ) : null}
          {hint ? <HintText>{hint}</HintText> : null}
        </>
      )}
    </AriaRadioGroup>
  );
}

/* ------------------------------------------------------------------- radio */

export interface RadioProps
  extends Omit<AriaRadioFieldProps, "children" | "className"> {
  /** The option's own label, beside the dot in body type. */
  children?: ReactNode;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

export function Radio({ className, children, ref, ...props }: RadioProps) {
  return (
    <AriaRadioField
      ref={ref}
      {...props}
      className={cx(styles.field, className)}
    >
      <AriaRadioButton className={styles.row}>
        {(state) => (
          <>
            <RadioDot
              selected={state.isSelected}
              invalid={state.isInvalid}
              className={styles.rowDot}
            />
            {children !== undefined && children !== null ? (
              <span className={styles.text}>{children}</span>
            ) : null}
          </>
        )}
      </AriaRadioButton>
    </AriaRadioField>
  );
}

/* ------------------------------------------------------------------ choice */

export interface RadioChoiceState {
  isSelected: boolean;
  isFocusVisible: boolean;
  isDisabled: boolean;
}

export interface RadioChoiceProps
  extends Omit<AriaRadioFieldProps, "children" | "className" | "style"> {
  /** The whole card: its content, or a function of the radio's state. */
  children: ReactNode | ((state: RadioChoiceState) => ReactNode);
  /** The screen's card class, on the label element. */
  className?: string;
  style?: CSSProperties;
  /** A tooltip on the card, for cards that show only an icon. */
  title?: string;
  ref?: Ref<HTMLLabelElement>;
}

/** A radio drawn as a whole card, with no dot of its own. */
export function RadioChoice({
  className,
  style,
  title,
  children,
  ref,
  ...props
}: RadioChoiceProps) {
  return (
    <AriaRadioField {...props} className={styles.choiceField}>
      <AriaRadioButton
        ref={ref}
        className={cx(styles.choice, className)}
        style={style}
        render={
          title === undefined
            ? undefined
            : (attrs: JSX.IntrinsicElements["label"]) =>
                createElement("label", { ...attrs, title })
        }
      >
        {({ isSelected, isFocusVisible, isDisabled }) =>
          typeof children === "function"
            ? children({ isSelected, isFocusVisible, isDisabled })
            : children
        }
      </AriaRadioButton>
    </AriaRadioField>
  );
}
