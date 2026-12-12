import { useEffect, useRef, useState } from "react";
import { type ReadUndo, readUndo } from "./swipe-read.ts";

/**
 * The phone feed's held read marks (#824 G2) for as long as `Undo` shows.
 * A new feed (a site switch) or leaving the shell sends what is held.
 */
export function useReadUndo(
  markRead: ((ids: readonly string[]) => void) | undefined,
  windowMs: number,
): ReadUndo {
  const [, setTick] = useState(0);
  const send = useRef(markRead);
  const [held] = useState(() =>
    readUndo({
      markRead: (ids) => send.current?.(ids),
      windowMs,
      onChange: () => setTick((n) => n + 1),
    }),
  );
  useEffect(() => {
    send.current = markRead;
    // Runs before the next feed is set, so held marks go to their own feed.
    return () => held.flush();
  }, [held, markRead]);
  return held;
}
