/**
 * A clock the test moves by hand: `performance.now`, `setTimeout` and
 * `clearTimeout` all run on it. Promises and `setImmediate` stay real.
 */
export function heldClock() {
  const real = { setTimeout, clearTimeout, now: performance.now };
  let at = 10_000;
  let next = 1;
  const timers = new Map<unknown, { due: number; run: () => void }>();
  Object.assign(globalThis, {
    setTimeout: (run: () => void, ms = 0) => {
      const id = next++;
      timers.set(id, { due: at + ms, run });
      return id;
    },
    clearTimeout: (id: unknown) => {
      if (!timers.delete(id)) real.clearTimeout(id as number);
    },
  });
  performance.now = () => at;
  return {
    /** Time goes by, and what falls due runs in order. */
    pass(ms: number) {
      const until = at + ms;
      for (;;) {
        const due = [...timers]
          .filter(([, t]) => t.due <= until)
          .sort(([, a], [, b]) => a.due - b.due)[0];
        if (!due) break;
        const [id, { due: when, run }] = due;
        timers.delete(id);
        at = Math.max(at, when);
        run();
      }
      at = until;
    },
    /** Time goes by with nothing able to run. What fell due runs late. */
    stall(ms: number) {
      at += ms;
    },
    /** How many timers still wait. */
    waiting: () => timers.size,
    restore() {
      timers.clear();
      performance.now = real.now;
      Object.assign(globalThis, {
        setTimeout: real.setTimeout,
        clearTimeout: real.clearTimeout,
      });
    },
  };
}
