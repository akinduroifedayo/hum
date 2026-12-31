import type { ReservationSource } from "@hum/session";
import type { writeSignal } from "../api-call.ts";

/**
 * The write signal as one screen sees it: the screen's own saves leave it
 * alone, so a reload cannot abort the save before its answer is read (#1121).
 * Writes during a save are skipped here, so each ending must refresh the
 * screen (see `liveSource`). Other screens still see every write.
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
      held = current();
      saving++;
      try {
        return await run();
      } finally {
        if (--saving === 0) skipped = signal.current() - held;
      }
    },
  };
}

type Answer = Awaited<ReturnType<ReservationSource["commit"]>>;

/**
 * A loaded source whose saves always leave the screen fresh or marked failed.
 * The dialog refreshes after "saved" and calls `refreshReview` after "stale".
 */
export function liveSource(
  source: ReservationSource,
  screen: {
    signal: ReturnType<typeof savingSignal>;
    read: () => Promise<ReservationSource>;
    put: (next: ReservationSource) => void;
    reload: () => void;
  },
): ReservationSource {
  const reread = () =>
    screen.read().catch(
      (): ReservationSource => ({
        ...source,
        failed: true,
        ...(source.kit && {
          kit: { api: source.kit.api, result: { error: "failed" } },
        }),
      }),
    );
  const saving =
    <C>(commit: (command: C, token?: string) => Promise<Answer>) =>
    async (command: C, token?: string) => {
      let answer: Answer = "unknown";
      try {
        answer = await screen.signal.save(() => commit(command, token));
        return answer;
      } finally {
        // Another order or load replaced this one, and may have missed a write.
        if (!source.current()) screen.reload();
        // The same revision keeps the dialog open to check the outcome.
        else if (answer === "unknown" || answer === "refused")
          void reread().then((next) =>
            screen.put({ ...next, revision: source.revision }),
          );
      }
    };
  return {
    ...source,
    commit: saving(source.commit),
    ...(source.fills && {
      fills: { ...source.fills, commit: saving(source.fills.commit) },
    }),
    async refreshReview() {
      screen.put(await reread());
    },
  };
}
