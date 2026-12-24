// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { ReactNode, Ref } from "react";
import {
  CheckboxButton as AriaCheckboxButton,
  CheckboxField as AriaCheckboxField,
  type CheckboxFieldProps as AriaCheckboxFieldProps,
  CheckboxGroup as AriaCheckboxGroup,
  type CheckboxGroupProps as AriaCheckboxGroupProps,
} from "react-aria-components";
import { CheckboxGlyph } from "./checkbox-glyph.tsx";
import { cx } from "./cx.ts";
import { FieldErrorText, HintText } from "./hint-text.tsx";
import { Label } from "./label.tsx";

/**
 * Checkbox: the 18px box with its own label beside it in body type
 * (DESIGN.md › Forms and fields). BoardUI's `sm` size is out (one Hum
 * size), and its gradient fill is flat blue (see CheckboxGlyph).
 *
 * Built on React Aria 1.23's CheckboxField and CheckboxButton (its Checkbox
 * is deprecated): keyboard toggling, `aria-checked="mixed"` for
 * indeterminate, the label tied to the input. A Checkbox may carry its own
 * error and help lines, under the row, error first; `aria-describedby` lists
 * both. In a CheckboxGroup the group holds the error instead.
 */

// i18n-ignore: Tailwind classes, not words
const styles = {
  field: "flex min-w-0 flex-col gap-1.5",

  // `group/checkbox`: the box reads hover, press and focus from this label.
  // `relative`: the hidden input stays in its own row. Without it, focusing a
  // box far down a list scrolls the whole page away.
  row: [
    "group/checkbox relative inline-flex min-w-0 items-start gap-2 select-none",
    "font-sans text-body text-text-primary",
    // The target is 32px high, 44px under a finger, past the line of text.
    "before:absolute before:inset-x-0 before:-inset-y-1.5 pointer-coarse:before:-inset-y-3",
    "cursor-pointer ui-disabled",
  ].join(" "),
  // A box named from elsewhere is as wide as it is high.
  rowBare: "before:-inset-x-1.75 pointer-coarse:before:-inset-x-3.25",
  // The 18px box in the middle of the first 20px line.
  rowBox: "mt-px",

  text: "relative min-w-0 [overflow-wrap:anywhere]",

  // Error and help lines start under the label text, past the box and gap.
  hint: "ps-6.5",
} as const;

export interface CheckboxProps
  extends Omit<AriaCheckboxFieldProps, "children" | "className"> {
  /** The option's own label, beside the box in body type. */
  children?: ReactNode;
  /** Shown under the row while the checkbox is invalid. */
  errorMessage?: ReactNode;
  /** A help line under the row. */
  hint?: ReactNode;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

export function Checkbox({
  className,
  children,
  errorMessage,
  hint,
  ref,
  ...props
}: CheckboxProps) {
  const hasText = children !== undefined && children !== null;
  return (
    <AriaCheckboxField
      ref={ref}
      {...props}
      className={cx(styles.field, className)}
    >
      <AriaCheckboxButton
        className={cx(styles.row, !hasText && styles.rowBare)}
      >
        {(state) => (
          <>
            <CheckboxGlyph state={state} className={styles.rowBox} />
            {hasText ? <span className={styles.text}>{children}</span> : null}
          </>
        )}
      </AriaCheckboxButton>
      {errorMessage ? (
        <FieldErrorText className={styles.hint}>{errorMessage}</FieldErrorText>
      ) : null}
      {hint ? <HintText className={styles.hint}>{hint}</HintText> : null}
    </AriaCheckboxField>
  );
}

/* ------------------------------------------------------------------- group */

export interface CheckboxGroupProps
  extends Omit<AriaCheckboxGroupProps, "children" | "className"> {
  /** The group's visible name, in field-label type; names the group. */
  label?: ReactNode;
  isOptional?: boolean;
  /** Shown under the options while the group is invalid. */
  errorMessage?: ReactNode;
  hint?: ReactNode;
  /** Checkbox children. */
  children?: ReactNode;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

/**
 * A set of Checkboxes named by a visible label (DESIGN.md › Forms and
 * fields): label, the options, the error, then the help line, 6px apart.
 * Boxes sit 32px apart, 44px under a finger, so no target covers another.
 */
export function CheckboxGroup({
  label,
  isOptional,
  errorMessage,
  hint,
  children,
  className,
  ref,
  ...props
}: CheckboxGroupProps) {
  return (
    <AriaCheckboxGroup
      ref={ref}
      {...props}
      className={cx(styles.field, className)}
    >
      {label ? <Label isOptional={isOptional}>{label}</Label> : null}
      <div className="flex flex-col gap-3 pointer-coarse:gap-6">{children}</div>
      {errorMessage ? <FieldErrorText>{errorMessage}</FieldErrorText> : null}
      {hint ? <HintText>{hint}</HintText> : null}
    </AriaCheckboxGroup>
  );
}
