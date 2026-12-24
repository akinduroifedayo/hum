import { Children, Fragment, isValidElement, type ReactNode } from "react";

/** One `<option>`, by its place in the list as `selectedIndex` counts it. */
export interface Choice {
  index: number;
  value: string;
  text: string;
  isDisabled: boolean;
}

/** An `<optgroup>`: its heading and its options. */
export interface ChoiceGroup {
  label: string;
  choices: Choice[];
}

export interface Choices {
  /** Every option in order. */
  all: Choice[];
  /** The same options as the list shows them: loose, or under a heading. */
  rows: (Choice | ChoiceGroup)[];
}

type OptionProps = {
  value?: string | number;
  label?: string;
  disabled?: boolean;
  children?: ReactNode;
};

/**
 * Reads the `<option>` and `<optgroup>` elements a native select is written
 * with, so Hum's Select takes the same children. A component that returns
 * options can't be read, and throws rather than lose them.
 */
export function readChoices(children: ReactNode): Choices {
  const all: Choice[] = [];
  const rows: Choices["rows"] = [];
  const read = (node: ReactNode, into: (Choice | ChoiceGroup)[]) =>
    Children.forEach(node, (child) => {
      if (!isValidElement<OptionProps>(child)) return;
      const { type, props } = child;
      if (type === Fragment) return read(props.children, into);
      if (type === "option") {
        const text = props.label ?? words(props.children);
        const choice: Choice = {
          index: all.length,
          value: String(props.value ?? text),
          text,
          isDisabled: props.disabled ?? false,
        };
        all.push(choice);
        into.push(choice);
        return;
      }
      if (type !== "optgroup")
        throw new Error("Select takes option and optgroup elements only.");
      const choices: Choice[] = [];
      read(props.children, choices);
      into.push({
        label: props.label ?? "",
        choices: props.disabled
          ? choices.map((c) => Object.assign(c, { isDisabled: true }))
          : choices,
      });
    });
  read(children, rows);
  return { all, rows };
}

/** An option's words with the white space a browser collapses. */
function words(children: ReactNode): string {
  let text = "";
  Children.forEach(children, (child) => {
    if (typeof child === "string" || typeof child === "number") text += child;
    else if (isValidElement<{ children?: ReactNode }>(child))
      text += words(child.props.children);
  });
  return text.replace(/\s+/g, " ").trim();
}

/**
 * The option a native select shows for a value: the one with that value, or
 * else the first one that can be chosen, as React picks it.
 */
export function chosenChoice(
  all: readonly Choice[],
  value: string | number | null | undefined,
): Choice | undefined {
  return (
    all.find((choice) => choice.value === String(value ?? "")) ??
    all.find((choice) => !choice.isDisabled)
  );
}
