import { useState } from "react";
import { usePressedButton } from "../pressed-button.ts";

/**
 * When a field that has no save to ask for its error says what is wrong: once
 * it is left, never while typing, and until it is right.
 */
export function useLeftCheck(problem: string | null) {
  const [left, setLeft] = useState(false);
  if (left && !problem) setLeft(false);
  const pressed = usePressedButton();
  return {
    error: left ? problem : null,
    /** For a field's `onBlur`. */
    leave: () => {
      const tell = () => setLeft(true);
      // A press on a button goes through first: an error that pushes the page
      // down would move the button from under the pointer.
      if (pressed.current)
        document.addEventListener("click", tell, { once: true });
      else tell();
    },
  };
}
