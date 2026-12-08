import { needsSpoken, spokenText } from "@hum/session";
import { isValidElement, type ReactNode } from "react";

/**
 * What a screen reader hears for a text (#547): the label given, or the text
 * itself when it holds a `·`, a line break between stacked parts or a range,
 * both read through `spokenText`. Undefined leaves the visible text.
 */
export function spokenLabel(
  label: string | undefined,
  children: ReactNode,
): string | undefined {
  if (label !== undefined) return spokenText(label);
  const text = textOf(children);
  return text !== null && needsSpoken(text) ? spokenText(text) : undefined;
}

/** The plain text of nested strings and text elements; null if it has none to give. */
function textOf(node: ReactNode): string | null {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (node === null || node === undefined || typeof node === "boolean")
    return "";
  if (Array.isArray(node)) {
    let text = "";
    for (const child of node) {
      const part = textOf(child);
      if (part === null) return null;
      text += part;
    }
    return text;
  }
  if (isValidElement<{ children?: ReactNode }>(node))
    return textOf(node.props.children);
  return null;
}
