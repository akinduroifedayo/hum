// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import {
  type ReactNode,
  type Ref,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  type FieldErrorProps as AriaFieldErrorProps,
  Group as AriaGroup,
  TextArea as AriaTextArea,
  type TextAreaProps as AriaTextAreaProps,
} from "react-aria-components";
import { cx } from "./cx.ts";
import {
  FieldErrorLine,
  FieldHelp,
  TextField,
  TextFieldContext,
  type TextFieldProps,
  useFieldHelp,
} from "./input.tsx";
import { Label } from "./label.tsx";

/**
 * Multiline sibling of `Input` — same React Aria plumbing, same field shell,
 * same tokens. It reuses `Input`'s `TextField`, `Label` and help and error
 * lines, so a textarea sitting next to an input in a form lines up to the
 * pixel.
 *
 * Architecture (mirrors input.tsx):
 *
 *   TextareaBase — the styled shell. Renders <AriaGroup> + <AriaTextArea>.
 *                  Hover, focus, disabled and invalid arrive as the group's
 *                  `data-*` attributes.
 *   Textarea     — the composition most screens use: TextField → Label →
 *                  TextareaBase → error → help (+ optional character count).
 *
 * What a textarea adds over the single-line field:
 *   - `rows` sets the resting height (3 lines by default)
 *   - `autoResize` grows the field a line at a time up to `maxRows`, then
 *     scrolls
 *   - `resize` exposes the native grab handle, off when `autoResize` is on
 *   - `showCount` pairs with `maxLength` for a count beside the help line
 *
 * Hum's look is Input's (1px `--border-control` edge, `--radius-md`, Hum's
 * focus ring, `--signal-redline` edge while invalid, the 0.45 disabled fade)
 * with 8px above and below the text and 12px to its sides. BoardUI's
 * `small` size is out (Hum's web fields have one size).
 */

export type TextareaResize = "none" | "vertical";

/* -------------------------------------------------------------------------- */
/*  TextareaBase                                                               */
/* -------------------------------------------------------------------------- */

export interface TextareaBaseProps
  extends Omit<AriaTextAreaProps, "className" | "rows"> {
  className?: string;
  /** Resting height, in lines. Also the floor when `autoResize` is on. */
  rows?: number;
  /** Grow with the content instead of scrolling at `rows`. */
  autoResize?: boolean;
  /** Ceiling for `autoResize`, in lines. Past it the field scrolls. */
  maxRows?: number;
  /** Native resize handle. Ignored (forced `none`) while `autoResize` is on. */
  resize?: TextareaResize;
  /** Read-only look on the shell. */
  isReadOnly?: boolean;
  /** Class for the field shell. */
  fieldClassName?: string;
  /** Ref to the <textarea> element. */
  ref?: Ref<HTMLTextAreaElement>;
  /** Ref to the field shell wrapper. */
  groupRef?: Ref<HTMLDivElement>;
}

const textareaStyles = {
  field: [
    "relative box-border flex w-full min-w-0 flex-col",
    "rounded-md border border-solid border-border-input bg-background-primary-default",
    "px-3 py-2 font-sans text-body text-text-primary",
    "ui-hover:not-data-invalid:not-data-readonly:not-data-disabled:border-border-button-hover",
    "data-focus-within:not-data-invalid:border-text-primary data-focus-within:ui-focus-ring",
    "ui-focus:not-data-invalid:border-text-primary ui-focus:ui-focus-ring",
    "data-invalid:border-border-error-default",
    "data-readonly:bg-input-disabled-background data-readonly:text-text-secondary",
    "ui-disabled",
    // A read-only field keeps its 3:1 outline while its form saves.
    "data-readonly:data-disabled:opacity-100",
  ].join(" "),

  textarea: [
    "m-0 block w-full min-w-0 border-0 bg-transparent p-0 outline-none",
    "font-sans text-body text-current",
    "placeholder:text-text-placeholder",
    "data-disabled:cursor-not-allowed",
  ].join(" "),

  resize: {
    none: "resize-none",
    vertical: "resize-y",
  },

  footer: "flex w-full min-w-0 items-start justify-between gap-3",
  count: "ms-auto shrink-0 font-sans text-help text-text-tertiary tabular-nums",
} as const;

/** Fallback line box for `text-body` (13/18) before styles resolve. */
const FALLBACK_LINE_HEIGHT = 18;

export function TextareaBase({
  rows = 3,
  autoResize = false,
  maxRows,
  resize = "vertical",
  isReadOnly,
  fieldClassName,
  className,
  ref,
  groupRef,
  onInput,
  ...textareaProps
}: TextareaBaseProps) {
  const ctx = useContext(TextFieldContext);
  const innerRef = useRef<HTMLTextAreaElement | null>(null);

  const attachRef = (node: HTMLTextAreaElement | null) => {
    innerRef.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref)
      (ref as { current: HTMLTextAreaElement | null }).current = node;
  };

  // Measure from zero so the field shrinks back as well as grows. Reading the
  // computed line box keeps the floor and ceiling honest when a consumer
  // overrides the type scale through `className`.
  const fit = () => {
    const field = innerRef.current;
    if (!field) return;
    if (!autoResize) {
      field.style.height = "";
      field.style.maxHeight = "";
      field.style.overflowY = "";
      return;
    }
    const line =
      Number.parseFloat(window.getComputedStyle(field).lineHeight) ||
      FALLBACK_LINE_HEIGHT;
    const ceiling = maxRows ? maxRows * line : Number.POSITIVE_INFINITY;
    field.style.height = "0px";
    const next = Math.max(field.scrollHeight, rows * line);
    field.style.height = `${Math.min(next, ceiling)}px`;
    field.style.maxHeight = maxRows ? `${ceiling}px` : "";
    field.style.overflowY = next > ceiling ? "auto" : "hidden";
  };

  // No dependency list: typing on an uncontrolled field re-renders nothing,
  // so `onInput` handles keystrokes and this catches every other reason the
  // value moved (a controlled parent, a form reset, an autofill).
  useLayoutEffect(fit);

  return (
    <AriaGroup
      ref={groupRef}
      isReadOnly={isReadOnly}
      className={cx(textareaStyles.field, ctx.fieldClassName, fieldClassName)}
    >
      <AriaTextArea
        ref={attachRef}
        rows={rows}
        {...textareaProps}
        onInput={(event) => {
          fit();
          onInput?.(event);
        }}
        className={cx(
          textareaStyles.textarea,
          textareaStyles.resize[autoResize ? "none" : resize],
          ctx.inputClassName,
          className,
        )}
      />
    </AriaGroup>
  );
}

/* -------------------------------------------------------------------------- */
/*  Textarea (composed)                                                        */
/* -------------------------------------------------------------------------- */

export interface TextareaProps
  extends Omit<TextFieldProps, "children">,
    Pick<
      TextareaBaseProps,
      | "rows"
      | "autoResize"
      | "maxRows"
      | "resize"
      | "fieldClassName"
      | "groupRef"
      | "ref"
    > {
  label?: ReactNode;
  /** Adds `(optional)` after the label (*Optional fields*). */
  isOptional?: boolean;
  /** The help line under the field (and under the error while invalid). */
  hint?: ReactNode;
  /** The error line while the field is invalid (React Aria's FieldError). */
  errorMessage?: AriaFieldErrorProps["children"];
  placeholder?: string;
  /** Hard character limit, enforced by the browser. */
  maxLength?: number;
  /** Show the character count beside the help line (`12/280` with `maxLength`). */
  showCount?: boolean;
}

export function Textarea({
  label,
  isOptional,
  hint,
  errorMessage,
  placeholder,
  rows,
  autoResize,
  maxRows,
  resize,
  maxLength,
  showCount = false,
  fieldClassName,
  ref,
  groupRef,
  className,
  value,
  defaultValue,
  onChange,
  "aria-describedby": ariaDescribedBy,
  ...textFieldProps
}: TextareaProps) {
  // The count needs the value, and React Aria's render props don't carry it.
  // Controlled fields read straight from the prop; uncontrolled ones keep the
  // length here so a keystroke re-renders the count and nothing else.
  const [typedLength, setTypedLength] = useState(
    () => (defaultValue ?? "").length,
  );
  const count = value !== undefined ? value.length : typedLength;
  const { helpId, describedBy } = useFieldHelp(hint, ariaDescribedBy);

  return (
    <TextField
      {...textFieldProps}
      value={value}
      defaultValue={defaultValue}
      onChange={(next) => {
        if (showCount && value === undefined) setTypedLength(next.length);
        onChange?.(next);
      }}
      aria-describedby={describedBy}
      className={className}
    >
      {({ isReadOnly }) => (
        <>
          {label ? <Label isOptional={isOptional}>{label}</Label> : null}
          <TextareaBase
            ref={ref}
            groupRef={groupRef}
            placeholder={placeholder}
            rows={rows}
            autoResize={autoResize}
            maxRows={maxRows}
            resize={resize}
            maxLength={maxLength}
            isReadOnly={isReadOnly}
            fieldClassName={fieldClassName}
          />
          <FieldErrorLine>{errorMessage}</FieldErrorLine>
          {hint || showCount ? (
            <div className={textareaStyles.footer}>
              <FieldHelp id={helpId}>{hint}</FieldHelp>
              {showCount ? (
                // A number, not words: no catalog entry.
                <span className={textareaStyles.count}>
                  {maxLength ? `${count}/${maxLength}` : count}
                </span>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </TextField>
  );
}
