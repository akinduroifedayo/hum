// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import type { ReactNode, Ref } from "react";
import {
  FieldError as AriaFieldError,
  Text as AriaText,
  type TextProps as AriaTextProps,
} from "react-aria-components";
import { cx } from "./cx.ts";

/**
 * Help and error lines under a field. React Aria's Text with
 * `slot="description"` joins the control's `aria-describedby`; FieldError
 * shows when the field is invalid and joins it too.
 *
 * Hum's look (DESIGN.md › Field labels (web)): both 12px / 17px; help in
 * `--text-muted`, error in `--signal-redline`, error first, then help.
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
    isInvalid && "text-text-error-primary",
    className,
  );
}

export function HintText({
  isInvalid = false,
  className,
  ...props
}: HintTextProps) {
  return (
    <AriaText
      slot={isInvalid ? "errorMessage" : "description"}
      {...props}
      className={hintTextClassName(isInvalid, className)}
    />
  );
}

/** The field's error line: shown only while the field is invalid. */
export function FieldErrorText({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return (
    <AriaFieldError className={hintTextClassName(true, className)}>
      {children}
    </AriaFieldError>
  );
}
