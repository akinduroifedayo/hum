import { type FocusEvent, useEffect, useRef, useState } from "react";
import {
  checksOnLeaving,
  type FieldProblems,
  isLeaving,
  shownProblems,
  stillWrong,
} from "./field-check.ts";

/**
 * When a form's fields say what is wrong with them: once left, and all of them
 * once it is sent, never while typing. `now` is what is wrong at this moment;
 * a field put right is quiet until it is left again.
 */
export function useFieldCheck(now: FieldProblems) {
  const [asked, setAsked] = useState<readonly string[]>([]);
  const wrong = stillWrong(asked, now);
  if (wrong !== asked) setAsked(wrong);
  // The button a press just went down on. Safari and Firefox on a Mac don't
  // focus a button that is pressed, so the blur that follows can't name it.
  const pressed = useRef<Element | null>(null);
  useEffect(() => {
    const down = (event: MouseEvent) => {
      pressed.current = (event.target as Element).closest("button:enabled");
      // That blur comes before any timer.
      setTimeout(() => {
        pressed.current = null;
      });
    };
    document.addEventListener("mousedown", down, true);
    return () => document.removeEventListener("mousedown", down, true);
  }, []);
  const nextAfter = (event: FocusEvent) => {
    const next = pressed.current ?? event.relatedTarget;
    return next && { tagName: next.tagName, role: next.getAttribute("role") };
  };
  return {
    problems: shownProblems(wrong, now),
    /** For a field's `onBlur`. */
    leave: (field: string, event: FocusEvent, value: string) => {
      if (
        now[field] &&
        !wrong.includes(field) &&
        checksOnLeaving(value, nextAfter(event))
      )
        setAsked([...wrong, field]);
    },
    /**
     * For the `onBlur` around fields that only go together. Once focus is out
     * of them all, each wrong one speaks: an empty one is what is missing.
     */
    leaveGroup: (fields: readonly string[], event: FocusEvent) => {
      if (
        !event.currentTarget.contains(event.relatedTarget) &&
        isLeaving(nextAfter(event))
      )
        setAsked((was) => [
          ...was,
          ...fields.filter((field) => now[field] && !was.includes(field)),
        ]);
    },
    /** For a save: every wrong field speaks. */
    askAll: () => setAsked(Object.keys(now)),
  };
}
