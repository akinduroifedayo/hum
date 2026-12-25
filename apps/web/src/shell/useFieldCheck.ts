import { type FocusEvent, useState } from "react";
import { kindOf, usePressedButton } from "../pressed-button.ts";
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
  const pressed = usePressedButton();
  const nextAfter = (event: FocusEvent) =>
    kindOf(pressed.current ?? event.relatedTarget);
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
    /** For a save: every wrong field speaks. True when there is one. */
    askAll: () => {
      const wrongNow = Object.keys(now).filter((field) => now[field]);
      setAsked(wrongNow);
      return wrongNow.length > 0;
    },
  };
}
