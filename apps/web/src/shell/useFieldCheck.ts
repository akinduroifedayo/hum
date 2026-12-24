import { type FocusEvent, useEffect, useRef, useState } from "react";
import {
  checksOnLeaving,
  type FieldProblems,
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
  return {
    problems: shownProblems(wrong, now),
    /** For a field's `onBlur`. */
    leave: (field: string, event: FocusEvent, value: string) => {
      const next = pressed.current ?? event.relatedTarget;
      if (
        now[field] &&
        !wrong.includes(field) &&
        checksOnLeaving(
          value,
          next && { tagName: next.tagName, role: next.getAttribute("role") },
        )
      )
        setAsked([...wrong, field]);
    },
    /** For a save: every wrong field speaks. */
    askAll: () => setAsked(Object.keys(now)),
  };
}
