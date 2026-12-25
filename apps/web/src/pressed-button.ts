import { useEffect, useRef } from "react";

/**
 * The button a press just went down on, for a field's `onBlur`. Safari and
 * Firefox on a Mac don't focus a button that is pressed, so the blur that
 * follows can't name it.
 */
export function usePressedButton() {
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
  return pressed;
}

/** Whether focus is on its way to a plain button, which isn't leaving a field. */
export function toPlainButton(
  next: { tagName: string; role: string | null } | null,
): boolean {
  return next?.tagName === "BUTTON" && next.role === null;
}

/** What `toPlainButton` asks of an element. */
export const kindOf = (next: Element | null) =>
  next && { tagName: next.tagName, role: next.getAttribute("role") };
