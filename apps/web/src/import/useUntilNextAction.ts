import { useState } from "react";

const same = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((value, i) => Object.is(value, b[i]));

/**
 * What an action did, until the next one. It takes `now`, everything the person
 * can change, as the action left it, wherever that put them. Once any of it
 * moves the words are gone for good, so going back doesn't show them again.
 */
export function useUntilNextAction<T>(now: readonly unknown[]) {
  const [held, setHeld] = useState<{
    what: T;
    /** Null until the render that has all the action changed. */
    left: readonly unknown[] | null;
  } | null>(null);
  const holds = held && (!held.left || same(held.left, now));
  // While rendering, so that what no longer holds is never drawn.
  if (held && !holds) setHeld(null);
  else if (held && !held.left) setHeld({ ...held, left: now });
  return [
    holds ? held.what : null,
    (what: T | null) => setHeld(what === null ? null : { what, left: null }),
  ] as const;
}
