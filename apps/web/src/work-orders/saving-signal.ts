import type { ReservationSource } from "@hum/session";
import type { writeSignal } from "../api-call.ts";

type Answer = Awaited<ReturnType<ReservationSource["commit"]>>;

/**
 * The write signal as one screen sees it: the screen's own saves leave it
 * alone, so a reload cannot abort the save before its answer is read (#1121).
 * A saved or stale answer already refreshes the screen. Any other answer calls
 * `reread`, so the writes it missed still show. Other screens see every write.
 */
export function savingSignal(signal: typeof writeSignal) {
  let skipped = 0;
  let saving = 0;
  let held = 0;
  const current = () => (saving ? held : signal.current() - skipped);
  return {
    subscribe: signal.subscribe,
    current,
    async save(
      run: () => Promise<Answer>,
      reread: () => void,
    ): Promise<Answer> {
      held = current();
      saving++;
      let answer: Answer = "unknown";
      try {
        answer = await run();
        return answer;
      } finally {
        if (--saving === 0) skipped = signal.current() - held;
        if (answer === "unknown") reread();
      }
    },
  };
}
