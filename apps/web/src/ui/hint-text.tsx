// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { ReactNode, Ref } from "react";
import {
  FieldError as AriaFieldError,
  type FieldErrorProps as AriaFieldErrorProps,
  Text as AriaText,
  type TextProps as AriaTextProps,
} from "react-aria-components";
import { cx } from "./cx.ts";
import { Glyph } from "./glyph.tsx";

/**
 * Help and error lines under a field. React Aria's Text with
 * `slot="description"` joins the control's `aria-describedby`; FieldError
 * shows when the field is invalid and joins it too.
 *
 * Hum's look (DESIGN.md › Forms and fields): both `12.5/18`; help in
 * `--text-muted`, error in `--signal-redline-text`, error first, then help.
 * An error line leads with the 14px `alert` icon, 6px before its words.
 */
export interface HintTextProps extends AriaTextProps {
  children: ReactNode;
  isInvalid?: boolean;
  ref?: Ref<HTMLElement>;
}

/** HintText's classes. A field's error line reuses the invalid look. */
export function hintTextClassName(isInvalid: boolean, className?: string) {
  return cx(
    "m-0 font-sans text-meta text-text-tertiary",
    isInvalid && "flex items-start gap-1.5 text-text-error-primary",
    className,
  );
}

/** An error line's insides: the `alert` icon, then the words. */
function ErrorWords({ children }: { children: ReactNode }) {
  return (
    <>
      <Glyph id="alert" size={14} className="mt-0.5" />
      <span className="min-w-0">{children}</span>
    </>
  );
}

export function HintText({
  isInvalid = false,
  className,
  children,
  ...props
}: HintTextProps) {
  return (
    <AriaText
      slot={isInvalid ? "errorMessage" : "description"}
      {...props}
      className={hintTextClassName(isInvalid, className)}
    >
      {isInvalid ? <ErrorWords>{children}</ErrorWords> : children}
    </AriaText>
  );
}

/**
 * The field's error line: shown only while the field is invalid, the `alert`
 * icon before the words. With no message it shows the browser's own validation message, so an error is
 * never tooltip-only; with nothing to say it renders nothing.
 */
export function FieldErrorText({
  children,
  className,
}: {
  children?: AriaFieldErrorProps["children"];
  className?: string;
}) {
  return (
    <AriaFieldError className={hintTextClassName(true, className)}>
      {(validation) => {
        const words =
          typeof children === "function"
            ? children(validation)
            : (children ?? validation.defaultChildren);
        if (words == null || words === false || words === "") return null;
        return <ErrorWords>{words}</ErrorWords>;
      }}
    </AriaFieldError>
  );
}

/**
 * The same error line for a part that finds its own fault (nothing chosen, a
 * date half typed) and points at the line by `id`.
 */
export function FieldProblem({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) {
  return (
    <p id={id} role="alert" className={hintTextClassName(true)}>
      <ErrorWords>{children}</ErrorWords>
    </p>
  );
}
