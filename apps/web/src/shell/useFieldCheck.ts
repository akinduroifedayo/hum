import { type FocusEvent, useState } from "react";
import { kindOf, usePressedButton } from "../pressed-button.ts";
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
  const pressed = usePressedButton();
  return {
    problems: shownProblems(wrong, now),
    /** For a field's `onBlur`. */
    leave: (field: string, event: FocusEvent, value: string) => {
      const next = pressed.current ?? event.relatedTarget;
      if (
        now[field] &&
        !wrong.includes(field) &&
        checksOnLeaving(value, kindOf(next))
      )
        setAsked([...wrong, field]);
    },
    /** For a save: every wrong field speaks. True when there is one. */
    askAll: () => {
      const wrongNow = Object.keys(now).filter((field) => now[field]);
      setAsked(wrongNow);
      return wrongNow.length > 0;
    },
  };
}
