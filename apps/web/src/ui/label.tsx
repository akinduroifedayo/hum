// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import { t } from "@hum/i18n/web-ui";
import type { ReactNode, Ref } from "react";
import {
  Label as AriaLabel,
  type LabelProps as AriaLabelProps,
} from "react-aria-components";
import { cx } from "./cx.ts";

/**
 * Field label. Wraps React Aria's Label so the parent field wires `for` and
 * `aria-labelledby`.
 *
 * Hum's look (DESIGN.md › Field labels (web)): Row title type, Geist
 * 13px / 600, `--text-primary`, the `hum-label` style. BoardUI's red
 * asterisk and info icon are out: a required field has no marker, and an
 * optional one says `(optional)` in the same style (*Optional fields*).
 */
export interface LabelProps extends AriaLabelProps {
  children: ReactNode;
  isOptional?: boolean;
  ref?: Ref<HTMLLabelElement>;
}

// i18n-ignore: Tailwind classes, not words
const labelClassName =
  "m-0 p-0 font-sans text-row-title text-text-primary [overflow-wrap:anywhere]";

export function Label({
  isOptional = false,
  className,
  children,
  ...props
}: LabelProps) {
  return (
    <AriaLabel {...props} className={cx(labelClassName, className)}>
      {children}
      {isOptional ? ` ${t("web-ui.label.optional")}` : null}
    </AriaLabel>
  );
}
