import { useEffect, useRef, useState } from "react";
import { TAP_GUARD_MS } from "./gestures.ts";

/**
 * True for `TAP_GUARD_MS` after `state` changes, not when it first mounts
 * (#824: taps are ignored for `500ms` after a state change), so a tap meant
 * for what was there doesn't land on what replaced it.
 */
export function useTapGuard(state: unknown): boolean {
  const [guarded, setGuarded] = useState(false);
  const was = useRef(state);
  useEffect(() => {
    if (Object.is(was.current, state)) return;
    was.current = state;
    setGuarded(true);
    const done = setTimeout(() => setGuarded(false), TAP_GUARD_MS);
    return () => clearTimeout(done);
  }, [state]);
  return guarded;
}
