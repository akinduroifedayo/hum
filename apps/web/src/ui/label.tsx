// Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI)
// MIT License, see https://github.com/BoardUI/boardui/blob/c87984b/LICENSE
import { t } from "@hum/i18n/web-ui";
import { type ReactNode, type Ref, type RefObject, useEffect } from "react";
import {
  Label as AriaLabel,
  type LabelProps as AriaLabelProps,
} from "react-aria-components";
import { cx } from "./cx.ts";

/**
 * Field label. Wraps React Aria's Label so the parent field wires `for` and
 * `aria-labelledby`.
 *
 * Hum's look (DESIGN.md › Forms and fields): `13/18` 600 in
 * `--text-primary`, the `hum-label` style. BoardUI's red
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
  "m-0 p-0 font-sans text-label text-text-primary [overflow-wrap:anywhere]";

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

const CONTROL = /^(button|input|select|textarea)$/;

/**
 * The words of an element's labels as a browser reads them out for a native
 * field, less the field itself: a part of its own on the page keeps a space
 * around it, and what is hidden or announces itself (an error under the field)
 * is left out. So is any other control in the label, native or a drawn date
 * (a `group`): its name and value are its own, not this field's.
 */
export function labelWords(
  field: HTMLButtonElement | HTMLInputElement,
  within: Element | null,
) {
  const read = (node: Node): string => {
    if (node === within) return " ";
    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? "";
    if (!(node instanceof Element) || node.ariaHidden === "true") return "";
    if (node.role === "alert" || node.role === "status") return "";
    if (node.role === "group" || CONTROL.test(node.localName)) return "";
    const { display, visibility } = getComputedStyle(node);
    if (display === "none" || visibility === "hidden") return "";
    const words = node.ariaLabel || [...node.childNodes].map(read).join("");
    return display === "inline" ? words : ` ${words} `;
  };
  return [...(field.labels ?? [])]
    .map(read)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A click on the label of a field drawn by hand moves focus to it, as it does
 * on a native select, and leaves its list or calendar shut. The browser would
 * press the button instead.
 */
export function useLabelFocus(
  field: RefObject<HTMLButtonElement | HTMLInputElement | null>,
  focus?: () => void,
) {
  // No dependency list: a label can be drawn after its field.
  useEffect(() => {
    const node = field.current;
    if (!node) return;
    const labels = [...(node.labels ?? [])];
    const toField = (event: MouseEvent) => {
      if (node.contains(event.target as Node)) return;
      event.preventDefault();
      if (focus) focus();
      else node.focus();
    };
    for (const label of labels) label.addEventListener("click", toField);
    return () => {
      for (const label of labels) label.removeEventListener("click", toField);
    };
  });
}
