// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { ReactNode, Ref } from "react";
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
 *             hover, `--signal-redline` when the group is invalid
 *   selected  Ink fill (`--text-primary`, never a blue accent) with an 8px
 *             dot in the sheet colour, drawn at once
 *
 * BoardUI's gradient, inset highlight, crossfade and scaling inner dot are
 * out (no drawn animation, 100+ a day; colour changes are instant).
 *
 * `RadioGroup` + `Radio` are built on React Aria 1.23's RadioGroup, RadioField
 * and RadioButton (its Radio is deprecated): arrow keys, form semantics,
 * label association. The bare `RadioDot` is exported for menu rows that
 * manage selection themselves, where a nested focusable radio would be
 * invalid.
 */

// i18n-ignore: Tailwind classes, not words
const styles = {
  dot: [
    "relative box-border flex size-(--checkbox-size) shrink-0 items-center justify-center rounded-full border border-solid",
    "group-ui-press/radio:shadow-[inset_0_0_0_999px_var(--border-hairline)]",
  ].join(" "),

  empty: "bg-background-primary-default border-border-checkbox-default",
  emptyHover: "group-ui-hover/radio:border-border-checkbox-hover",
  invalid: "bg-background-primary-default border-border-error-default",
  selected: "border-text-primary bg-text-primary",

  inner: "size-2 rounded-full bg-sheet",

  focus: "ui-focus-ring",
  groupFocus: "group-ui-focus/radio:ui-focus-ring",

  // `group/radio`: the dot reads hover, press and focus from this label.
  row: [
    "group/radio inline-flex min-w-0 items-start gap-2 select-none",
    "font-sans text-body text-text-primary",
    "cursor-pointer ui-disabled",
  ].join(" "),

  text: "min-w-0 [overflow-wrap:anywhere]",

  group: "flex min-w-0 flex-col gap-1.5",
  options: "flex flex-col gap-2 data-[orientation=horizontal]:flex-row",
} as const;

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
            ? styles.invalid
            : cx(styles.empty, styles.emptyHover),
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
  ref?: Ref<HTMLDivElement>;
}

/**
 * Wraps a set of Radios: arrow-key navigation, single selection, form value.
 * Laid out as a field (DESIGN.md › Field labels (web)): the visible label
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
  ref,
  ...props
}: RadioGroupProps) {
  return (
    <AriaRadioGroup
      ref={ref}
      {...props}
      className={cx(styles.group, className)}
    >
      {({ orientation }) => (
        <>
          {label ? <Label isOptional={isOptional}>{label}</Label> : null}
          <div data-orientation={orientation} className={styles.options}>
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
      className={cx("flex min-w-0", className)}
    >
      <AriaRadioButton className={styles.row}>
        {(state) => (
          <>
            <RadioDot selected={state.isSelected} invalid={state.isInvalid} />
            {children !== undefined && children !== null ? (
              <span className={styles.text}>{children}</span>
            ) : null}
          </>
        )}
      </AriaRadioButton>
    </AriaRadioField>
  );
}
