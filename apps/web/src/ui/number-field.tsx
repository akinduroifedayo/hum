// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { ReactNode } from "react";
import {
  Button as AriaButton,
  type FieldErrorProps as AriaFieldErrorProps,
  NumberField as AriaNumberField,
  type NumberFieldProps as AriaNumberFieldProps,
} from "react-aria-components";
import { cx } from "./cx.ts";
import { Glyph, type GlyphId } from "./glyph.tsx";
import {
  FieldErrorLine,
  FieldHelp,
  fieldStackClassName,
  InputBase,
  useFieldHelp,
} from "./input.tsx";
import { Label } from "./label.tsx";

/**
 * Number field — a number typed or stepped: a quantity, a meter reading,
 * an interval in days, a percentage.
 *
 *   <NumberField label="Quantity" defaultValue={2} minValue={1} maxValue={50} />
 *   <NumberField label="Interval" defaultValue={30} formatOptions={{ style: "unit", unit: "day" }} />
 *
 * Input's field (34px, 1px `--border-control` edge, Hum's focus ring,
 * `--signal-redline` edge while invalid, the 0.45 disabled fade) with minus
 * and plus steppers at its end: 28px squares on `--radius-sm`, 2px inside
 * the edge, the ghost button's hover and press overlays and its
 * `scale(0.97)` press. Built on React Aria's NumberField, so the value is
 * formatted and parsed for the locale (currency, percent and unit styles
 * through `formatOptions`), stays within `minValue` and `maxValue` on blur,
 * and the steppers switch off at either limit. Up and Down step it, Home and
 * End jump to the limits, the scroll wheel steps it while it has focus
 * (`isWheelDisabled` turns that off), and holding a stepper repeats it. The
 * steppers' names ("Increase", "Decrease") are React Aria's own, localized.
 *
 * Field layout follows *Field labels (web)*: label, control, error, help.
 * BoardUI's 32px `small` size and info-icon `tooltip` are out.
 */

export interface NumberFieldProps
  extends Omit<AriaNumberFieldProps, "className" | "children"> {
  label?: ReactNode;
  /** Adds `(optional)` after the label (*Optional fields*). */
  isOptional?: boolean;
  /** The help line under the field (and under the error while invalid). */
  hint?: ReactNode;
  /** The error line while the field is invalid (React Aria's FieldError). */
  errorMessage?: AriaFieldErrorProps["children"];
  placeholder?: string;
  leadingIcon?: GlyphId;
  /** Hide the minus and plus buttons; the keys still step the value. */
  hideSteppers?: boolean;
  className?: string;
  fieldClassName?: string;
}

const STEPPER = [
  "m-0 box-border flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-sm p-0",
  "border-0 bg-transparent text-foreground-icon-secondary outline-none",
  "button-press-motion",
  "ui-hover:not-data-disabled:text-text-primary ui-hover:not-data-disabled:shadow-[inset_0_0_0_999px_var(--border-hairline)]",
  "ui-press:not-data-disabled:shadow-[inset_0_0_0_999px_var(--border-strong)]",
  // At a limit the stepper goes muted, not faded: the field's own disabled
  // fade would otherwise stack on it.
  "data-disabled:cursor-not-allowed data-disabled:text-text-disabled",
].join(" ");

export function NumberField({
  label,
  isOptional,
  hint,
  errorMessage,
  placeholder,
  leadingIcon,
  hideSteppers = false,
  className,
  fieldClassName,
  "aria-describedby": ariaDescribedBy,
  ...props
}: NumberFieldProps) {
  const { helpId, describedBy } = useFieldHelp(hint, ariaDescribedBy);

  return (
    <AriaNumberField
      {...props}
      aria-describedby={describedBy}
      className={cx(fieldStackClassName, className)}
    >
      {({ isReadOnly }) => (
        <>
          {label ? <Label isOptional={isOptional}>{label}</Label> : null}
          <InputBase
            placeholder={placeholder}
            leadingIcon={leadingIcon}
            isReadOnly={isReadOnly}
            fieldClassName={fieldClassName}
            className="tabular-nums"
            trailingAddon={
              hideSteppers ? undefined : (
                <span className="flex shrink-0 items-center gap-0.5">
                  <AriaButton slot="decrement" className={STEPPER}>
                    <Glyph id="minus" size={16} />
                  </AriaButton>
                  <AriaButton slot="increment" className={STEPPER}>
                    <Glyph id="plus" size={16} />
                  </AriaButton>
                </span>
              )
            }
          />
          <FieldErrorLine>{errorMessage}</FieldErrorLine>
          <FieldHelp id={helpId}>{hint}</FieldHelp>
        </>
      )}
    </AriaNumberField>
  );
}
