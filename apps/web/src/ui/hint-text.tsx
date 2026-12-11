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
 * Hum's look (DESIGN.md › Field labels (web)): both 12px / 17px; help in
 * `--text-muted`, error in `--signal-redline`, error first, then help. An
 * error line leads with the 14px `alert` icon (shipped `.at-error-icon`: 6px
 * gap, the icon 1px down on the 17px line).
 */
export interface HintTextProps extends AriaTextProps {
  children: ReactNode;
  isInvalid?: boolean;
  ref?: Ref<HTMLElement>;
}

/** HintText's classes. A field's error line reuses the invalid look. */
export function hintTextClassName(isInvalid: boolean, className?: string) {
  return cx(
    "m-0 font-sans text-help text-text-tertiary",
    isInvalid && "flex items-start gap-1.5 text-text-error-primary",
    className,
  );
}

/** An error line's insides: the `alert` icon, then the words. */
function ErrorWords({ children }: { children: ReactNode }) {
  return (
    <>
      <Glyph id="alert" size={14} className="mt-px" />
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
