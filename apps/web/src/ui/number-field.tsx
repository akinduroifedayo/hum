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
 *   <NumberField label="Quantity" defaultValue={2} minValue={1} maxValue={50} hasSteppers />
 *   <NumberField label="Interval" defaultValue={30} unit="days" />
 *
 * Input's field with the unit inside it on the right, in quiet text and part
 * of the spoken name, and tabular figures. `hasSteppers` adds minus and plus
 * at the end, for small whole counts only: 28px squares on `--radius-sm`,
 * 2px inside the edge, the ghost button's hover and press overlays and its
 * `scale(0.97)` press. Built on React Aria's NumberField, so the value is
 * formatted and parsed for the locale, and the steppers switch off at either
 * limit. Up and Down step it, Home and End jump to the limits and holding a
 * stepper repeats it; the scroll wheel never changes it. A number out of
 * range stays as typed, for the error to name the limit. The steppers' names
 * ("Increase", "Decrease") are React Aria's own, localized.
 *
 * Field layout follows *Forms and fields*: label, control, error, help.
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
  /** What is counted (`days`, `mm`), inside the field and in its spoken name. */
  unit?: string;
  /** Minus and plus buttons, for a small whole count. */
  hasSteppers?: boolean;
  className?: string;
  fieldClassName?: string;
}

const STEPPER = [
  "m-0 box-border flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-sm p-0",
  "border-0 bg-transparent text-foreground-icon-secondary outline-none",
  "button-press-motion button-shade",
  "ui-hover:not-data-disabled:text-text-primary",
  // At a limit the stepper goes muted, not faded.
  "data-disabled:cursor-not-allowed data-disabled:text-text-disabled",
].join(" ");

export function NumberField({
  label,
  isOptional,
  hint,
  errorMessage,
  placeholder,
  leadingIcon,
  unit,
  hasSteppers = false,
  className,
  fieldClassName,
  "aria-describedby": ariaDescribedBy,
  "aria-label": ariaLabel,
  ...props
}: NumberFieldProps) {
  const { helpId, describedBy } = useFieldHelp(hint, ariaDescribedBy);

  return (
    <AriaNumberField
      commitBehavior="validate"
      {...props}
      isWheelDisabled
      aria-label={ariaLabel && unit ? `${ariaLabel} ${unit}` : ariaLabel}
      aria-describedby={describedBy}
      className={cx(fieldStackClassName, className)}
    >
      {({ isReadOnly }) => (
        <>
          {label ? (
            <Label isOptional={isOptional}>
              {label}
              {unit ? <span className="sr-only"> {unit}</span> : null}
            </Label>
          ) : null}
          <InputBase
            placeholder={placeholder}
            leadingIcon={leadingIcon}
            isReadOnly={isReadOnly}
            fieldClassName={fieldClassName}
            className="tabular-nums"
            trailingAddon={
              hasSteppers || unit ? (
                <span
                  className={cx(
                    "flex shrink-0 items-center gap-0.5",
                    !hasSteppers && "pe-2.5",
                  )}
                >
                  {unit ? (
                    <span
                      aria-hidden="true"
                      className="px-1 text-text-tertiary"
                    >
                      {unit}
                    </span>
                  ) : null}
                  {hasSteppers ? (
                    <>
                      <AriaButton slot="decrement" className={STEPPER}>
                        <Glyph id="minus" size={16} />
                      </AriaButton>
                      <AriaButton slot="increment" className={STEPPER}>
                        <Glyph id="plus" size={16} />
                      </AriaButton>
                    </>
                  ) : null}
                </span>
              ) : undefined
            }
          />
          <FieldErrorLine>{errorMessage}</FieldErrorLine>
          <FieldHelp id={helpId}>{hint}</FieldHelp>
        </>
      )}
    </AriaNumberField>
  );
}
