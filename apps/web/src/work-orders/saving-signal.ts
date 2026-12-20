import type { writeSignal } from "../api-call.ts";

/**
 * The write signal as one screen sees it: the screen's own saves leave it
 * alone, so a reload cannot abort the save before its answer is read (#1121).
 * Each answer already refreshes the screen; other screens still see the write.
 */
export function savingSignal(signal: typeof writeSignal) {
  let skipped = 0;
  let saving = 0;
  let held = 0;
  const current = () => (saving ? held : signal.current() - skipped);
  return {
    subscribe: signal.subscribe,
    current,
    async save<T>(run: () => Promise<T>): Promise<T> {
      if (saving++ === 0) held = current();
      try {
        return await run();
      } finally {
        if (--saving === 0) skipped = signal.current() - held;
      }
    },
  };
}
