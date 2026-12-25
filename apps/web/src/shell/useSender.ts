import { useLayoutEffect, useState } from "react";
import { focusAfterAnswer } from "./field-check.ts";

/**
 * Whether the save under way came from this form or button. Its fields are
 * locked until the answer, which drops focus onto the page, so focus then goes
 * back to where the save left from.
 */
export function useSender(busy: boolean) {
  const [from, setFrom] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!from || busy) return;
    focusAfterAnswer(null, from);
    setFrom(null);
  }, [from, busy]);
  return {
    sending: from !== null && busy,
    /** Call it with the form or button that sends, as it starts. */
    sends: (by: HTMLElement) => {
      const { activeElement } = by.ownerDocument;
      setFrom(by.contains(activeElement) ? (activeElement as HTMLElement) : by);
    },
  };
}
