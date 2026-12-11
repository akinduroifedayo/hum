// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import {
  createContext,
  type ReactNode,
  type Ref,
  useContext,
  useId,
} from "react";
import {
  FieldError as AriaFieldError,
  type FieldErrorProps as AriaFieldErrorProps,
  Group as AriaGroup,
  Input as AriaInput,
  type InputProps as AriaInputProps,
  TextField as AriaTextField,
  type TextFieldProps as AriaTextFieldProps,
  useLocale,
} from "react-aria-components";
import { cx } from "./cx.ts";
import { Glyph, type GlyphId } from "./glyph.tsx";
import { hintTextClassName } from "./hint-text.tsx";
import { Label } from "./label.tsx";

/**
 * Input, in Hum's look (DESIGN.md › Inputs & Segmented Controls; Field
 * labels (web)).
 *
 * Architecture (BoardUI's, on React Aria):
 *
 *   InputBase   — the field shell. Renders <AriaGroup> + adornments
 *                 + <AriaInput>. Hover, focus, disabled and invalid arrive as
 *                 the group's `data-*` attributes.
 *   TextField   — wraps <AriaTextField> and a TextFieldContext so classes
 *                 flow from the composer down into InputBase.
 *   Input       — the composition most screens use: TextField → Label →
 *                 InputBase → error → help.
 *
 * Hum's values replace BoardUI's: a 34px control on `--radius-md`, a 1px
 * `--border-control` edge on the sheet fill, `--text-secondary` edge on
 * hover, `--text-primary` edge plus Hum's focus ring while focused (any
 * focus: a text field always shows where typing goes, as `.hum-input`
 * does), a `--signal-redline` edge while invalid, the 0.45 disabled fade,
 * and a hairline edge on the elevated fill when read-only. Colour changes
 * are instant (no transitions).
 *
 * Field layout follows *Field labels (web)*: label, control, error, help in
 * a 6px stack. Both lines show while invalid (error first; the error does not
 * replace the help), and the control's `aria-describedby` lists the error,
 * then the help. A placeholder never names the field: pass `label`, or
 * `aria-label` where a screen names a hidden label. BoardUI's 32px `small`
 * size is out (Hum's web fields are all 34px) and so is the info-icon
 * `tooltip` (Hum's label has none).
 */

/* -------------------------------------------------------------------------- */
/*  TextFieldContext                                                           */
/* -------------------------------------------------------------------------- */

export interface TextFieldContextValue {
  fieldClassName?: string;
  inputClassName?: string;
}

/**
 * Shared by every field that wants Input's shell — `Textarea` reads the same
 * class overrides out of it, so a composed form stays consistent.
 */
export const TextFieldContext = createContext<TextFieldContextValue>({});

/* -------------------------------------------------------------------------- */
/*  Field helpers (shared by Textarea, NumberField, Select, ComboBox)          */
/* -------------------------------------------------------------------------- */

/** The field stack: label, control, error, help, 6px apart. */
export const fieldStackClassName = "flex w-full min-w-0 flex-col gap-1.5";

/**
 * The help line's id, and the `aria-describedby` the control should carry.
 * React Aria lists its own error slot first and the prop after it, so the
 * help line goes in through the prop: error, then help (*Field labels
 * (web)*), then anything the caller passed.
 */
export function useFieldHelp(
  hint: ReactNode,
  describedBy: string | undefined,
): { helpId: string | undefined; describedBy: string | undefined } {
  const id = useId();
  const helpId = hint != null && hint !== false ? id : undefined;
  const ids = [helpId, describedBy].filter(Boolean).join(" ");
  return { helpId, describedBy: ids || undefined };
}

/** The help line under a field, in the field's own describedby order. */
export function FieldHelp({
  id,
  children,
  className,
}: {
  id: string | undefined;
  children: ReactNode;
  className?: string;
}) {
  if (id === undefined) return null;
  return (
    <p id={id} className={hintTextClassName(false, className)}>
      {children}
    </p>
  );
}

/**
 * The error line: React Aria's FieldError, shown only while the field is
 * invalid. With no message it shows the browser's own validation message,
 * so an error is never tooltip-only; with nothing to say it takes no room.
 */
export function FieldErrorLine({
  children,
}: {
  children?: AriaFieldErrorProps["children"];
}) {
  return (
    <AriaFieldError className={hintTextClassName(true, "empty:hidden")}>
      {children}
    </AriaFieldError>
  );
}

/* -------------------------------------------------------------------------- */
/*  TextField                                                                  */
/* -------------------------------------------------------------------------- */

export interface TextFieldProps
  extends Omit<AriaTextFieldProps, "className">,
    TextFieldContextValue {
  className?: string;
}

export function TextField({
  fieldClassName,
  inputClassName,
  className,
  children,
  ...props
}: TextFieldProps) {
  return (
    <TextFieldContext.Provider value={{ fieldClassName, inputClassName }}>
      <AriaTextField {...props} className={cx(fieldStackClassName, className)}>
        {children}
      </AriaTextField>
    </TextFieldContext.Provider>
  );
}

/* -------------------------------------------------------------------------- */
/*  InputBase                                                                  */
/* -------------------------------------------------------------------------- */

export interface InputBaseProps
  extends Omit<AriaInputProps, "size" | "className"> {
  className?: string;
  leadingIcon?: GlyphId;
  trailingIcon?: GlyphId;
  /** Custom element rendered in the leading slot, in place of `leadingIcon`. */
  leadingAddon?: ReactNode;
  /** Custom element rendered in the trailing slot, in place of
   *  `trailingIcon` (NumberField's steppers and ComboBox's toggle use this). */
  trailingAddon?: ReactNode;
  /** Read-only look on the shell (React Aria's group has no read-only input). */
  isReadOnly?: boolean;
  /** Class for the field shell. */
  fieldClassName?: string;
  /** Ref to the <input> element. */
  ref?: Ref<HTMLInputElement>;
  /** Ref to the field shell wrapper. */
  groupRef?: Ref<HTMLDivElement>;
}

const inputStyles = {
  field: [
    "relative box-border flex w-full min-w-0 items-center gap-2",
    "rounded-md border border-solid border-border-input bg-background-primary-default",
    "font-sans text-body text-text-primary",
    // Hover: idle only, not while invalid, read-only or disabled.
    "ui-hover:not-data-invalid:not-data-readonly:not-data-disabled:border-border-button-hover",
    // Focus wins over hover; invalid keeps its red edge under the ring.
    "data-focus-within:not-data-invalid:border-text-primary data-focus-within:ui-focus-ring",
    "ui-focus:not-data-invalid:border-text-primary ui-focus:ui-focus-ring",
    "data-invalid:border-border-error-default",
    "data-readonly:border-hairline data-readonly:bg-input-disabled-background data-readonly:text-text-secondary",
    "ui-disabled",
  ].join(" "),

  // 34px tall; 12px to the text (`--space-md`), as `.hum-input`.
  size: "h-(--height-input) px-3",

  // A trailing button sits 2px inside the edge, centred in the 32px inside.
  fieldWithTrailingAddon: "pe-0.5",

  content: "flex h-full min-w-0 flex-1 items-center gap-2",

  input: [
    "m-0 h-full min-w-0 flex-1 border-0 bg-transparent p-0 outline-none",
    "font-sans text-body text-current",
    "placeholder:text-text-placeholder",
    "data-disabled:cursor-not-allowed",
  ].join(" "),

  icon: "text-foreground-icon-tertiary",
} as const;

/**
 * The editable element's own classes (type, placeholder and disabled
 * cursor), for fields that lay their <input> out themselves.
 */
export const inputElementClassName = inputStyles.input;

/**
 * The field shell's classes. State comes from the shell's `data-*`
 * attributes, so any React Aria Group (or a forced proof state) wears it.
 */
export function inputFieldClassName(hasTrailingAddon = false) {
  return cx(
    inputStyles.field,
    inputStyles.size,
    hasTrailingAddon && inputStyles.fieldWithTrailingAddon,
  );
}

export function InputBase({
  leadingIcon,
  trailingIcon,
  leadingAddon,
  trailingAddon,
  isReadOnly,
  fieldClassName,
  className,
  ref,
  groupRef,
  ...inputProps
}: InputBaseProps) {
  const { direction } = useLocale();
  const ctx = useContext(TextFieldContext);
  const hasTrailing = trailingAddon !== undefined && trailingAddon !== null;

  return (
    <AriaGroup
      ref={groupRef}
      isReadOnly={isReadOnly}
      className={cx(
        inputFieldClassName(hasTrailing),
        ctx.fieldClassName,
        fieldClassName,
      )}
    >
      <div className={inputStyles.content}>
        {leadingAddon !== undefined && leadingAddon !== null ? (
          leadingAddon
        ) : leadingIcon ? (
          <Glyph id={leadingIcon} size={16} className={inputStyles.icon} />
        ) : null}
        <AriaInput
          ref={ref}
          {...inputProps}
          // Align to the field's start even when email/URL values use LTR.
          className={cx(
            inputStyles.input,
            direction === "rtl" ? "text-right" : "text-left",
            ctx.inputClassName,
            className,
          )}
        />
      </div>
      {hasTrailing ? (
        trailingAddon
      ) : trailingIcon ? (
        <Glyph id={trailingIcon} size={16} className={inputStyles.icon} />
      ) : null}
    </AriaGroup>
  );
}

/* -------------------------------------------------------------------------- */
/*  Input (composed)                                                           */
/* -------------------------------------------------------------------------- */

export interface InputProps
  extends Omit<TextFieldProps, "children">,
    Pick<
      InputBaseProps,
      | "leadingIcon"
      | "trailingIcon"
      | "leadingAddon"
      | "fieldClassName"
      | "groupRef"
      | "ref"
    > {
  label?: ReactNode;
  /** Adds `(optional)` after the label (*Optional fields*). */
  isOptional?: boolean;
  /** The help line under the field (and under the error while invalid). */
  hint?: ReactNode;
  /**
   * The error line while the field is invalid, through React Aria's
   * FieldError. Pass a function to render from the validation result; with
   * none, the browser's own message shows under native validation.
   */
  errorMessage?: AriaFieldErrorProps["children"];
  placeholder?: string;
  /** Direction of the editable value, independent of the label and adornments.
   * Email, URL and telephone inputs default to LTR inside RTL forms. */
  inputDir?: "ltr" | "rtl" | "auto";
}

export function Input({
  label,
  isOptional,
  hint,
  errorMessage,
  placeholder,
  inputDir,
  leadingIcon,
  trailingIcon,
  leadingAddon,
  fieldClassName,
  ref,
  groupRef,
  className,
  "aria-describedby": ariaDescribedBy,
  ...textFieldProps
}: InputProps) {
  const { helpId, describedBy } = useFieldHelp(hint, ariaDescribedBy);
  return (
    <TextField
      {...textFieldProps}
      aria-describedby={describedBy}
      className={className}
    >
      {({ isReadOnly }) => (
        <>
          {label ? <Label isOptional={isOptional}>{label}</Label> : null}
          <InputBase
            dir={
              inputDir ??
              (["email", "url", "tel"].includes(textFieldProps.type ?? "")
                ? "ltr"
                : undefined)
            }
            ref={ref}
            groupRef={groupRef}
            placeholder={placeholder}
            leadingIcon={leadingIcon}
            trailingIcon={trailingIcon}
            leadingAddon={leadingAddon}
            isReadOnly={isReadOnly}
            fieldClassName={fieldClassName}
          />
          <FieldErrorLine>{errorMessage}</FieldErrorLine>
          <FieldHelp id={helpId}>{hint}</FieldHelp>
        </>
      )}
    </TextField>
  );
}
