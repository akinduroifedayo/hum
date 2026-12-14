import type { PmField, PmMeterField } from "@hum/session";
import { spacing } from "@hum/tokens";
import { type RefObject, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  type HostInstance,
  type ScrollViewInstance,
  type TextInputInstance,
} from "react-native";
import { useShell } from "../shell/ui";

type ProblemField = PmField | PmMeterField;

export interface ProblemFocus {
  /** The form's scroll view: set as its ref. */
  scroll: RefObject<ScrollViewInstance | null>;
  /** A typed field's ref: focus opens the keyboard on it. */
  input: (field: ProblemField) => (node: TextInputInstance | null) => void;
  /** A choice row's ref: focus is the screen reader's. */
  choice: (field: ProblemField) => (node: HostInstance | null) => void;
  /** Takes focus to the field once the form shows its problem. */
  focus: (field: ProblemField | undefined) => void;
}

/**
 * A save with fields to fix takes focus to the first one (DESIGN.md, PM
 * setup) and scrolls it to the top of the form, clear of the keyboard. A row
 * that opens a list or a date takes no keyboard focus, so it gets the screen
 * reader's.
 */
export function useProblemFocus(): ProblemFocus {
  const { reduceMotion } = useShell();
  const scroll = useRef<ScrollViewInstance | null>(null);
  const fields = useRef(
    new Map<ProblemField, { node: HostInstance; focus: () => void }>(),
  ).current;
  // A new object each time, so a second save moves focus again.
  const [asked, setAsked] = useState<{ field: ProblemField } | null>(null);

  useEffect(() => {
    const found = asked && fields.get(asked.field);
    if (!found) return;
    const content = scroll.current?.getInnerViewRef();
    if (content)
      found.node.measureLayout(content, (_x, top) =>
        scroll.current?.scrollTo({
          y: Math.max(0, top - spacing["3xl"]),
          animated: !reduceMotion,
        }),
      );
    found.focus();
  }, [asked, fields, reduceMotion]);

  const keep = (
    field: ProblemField,
    node: HostInstance | null,
    focus: () => void,
  ) => {
    if (node) fields.set(field, { node, focus });
    else fields.delete(field);
  };
  return {
    scroll,
    input: (field) => (node) => keep(field, node, () => node?.focus()),
    choice: (field) => (node) =>
      keep(field, node, () => {
        if (node) AccessibilityInfo.sendAccessibilityEvent(node, "focus");
      }),
    focus: (field) => setAsked(field ? { field } : null),
  };
}
