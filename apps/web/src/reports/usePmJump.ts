import { type RefObject, useEffect, useLayoutEffect, useState } from "react";

/** How long the rows behind a number stay marked. */
const MARKED_MS = 2000;

/**
 * Lands `Show the N` on its rows: scrolls the panel into view, puts focus on
 * the first row and marks them all for a moment. `turn` goes up on each press.
 */
export function usePmJump(
  panel: RefObject<HTMLElement | null>,
  turn: number,
): boolean {
  const [marked, setMarked] = useState(0);
  const [seen, setSeen] = useState(turn);
  if (turn !== seen) {
    setSeen(turn);
    setMarked(turn);
  }
  useLayoutEffect(() => {
    if (marked === 0) return;
    panel.current?.scrollIntoView({ block: "start", behavior: "instant" });
    panel.current
      ?.querySelector<HTMLElement>("[data-row] button")
      ?.focus({ preventScroll: true });
  }, [marked, panel]);
  useEffect(() => {
    if (marked === 0) return;
    const done = setTimeout(() => setMarked(0), MARKED_MS);
    return () => clearTimeout(done);
  }, [marked]);
  return marked !== 0;
}
