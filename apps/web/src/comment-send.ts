/** How far one comment, edit or withdrawal has got on its way to Hum. */
export interface CommentSend {
  /** The comment it changes; null for a new one. */
  of: string | null;
  busy: boolean;
  /** The words are in; only photos are left to send. */
  saved: boolean;
  /** The ask that showed they are. */
  savedAt?: number | undefined;
  /** Hum took it before a refusal: a read asked for after this one says whether it is in. */
  unproven: number | null;
  failure: string | null;
  /** A late edit's words, sent as a new comment. */
  asNew: boolean;
  /** All of it is in, so the box that holds it has nothing left to do. */
  done: boolean;
}

const UNSENT: CommentSend = {
  of: null,
  busy: false,
  saved: false,
  unproven: null,
  failure: null,
  asNew: false,
  done: false,
};

/**
 * What one thread has sent, by each write's own id (#1701). Kept outside the
 * box and read as of now, so neither a second press nor a box drawn anew can
 * send again what is still on its way or waits for a read to confirm it.
 */
export function createSends() {
  const sends = new Map<string, CommentSend>();
  const listeners = new Set<() => void>();
  let changes = 0;
  const of = (id: string) => sends.get(id) ?? UNSENT;
  return {
    of,
    /** Takes up a kept draft where it was left. */
    begin(id: string, from: Partial<CommentSend>) {
      if (!sends.has(id)) sends.set(id, { ...UNSENT, ...from });
    },
    set(id: string, change: Partial<CommentSend>) {
      sends.set(id, { ...of(id), ...change });
      changes += 1;
      for (const listener of listeners) listener();
    },
    /** Whether another write to this comment is on its way or not yet settled. */
    waiting: (
      comment: string,
      settled: (id: string, ask: number) => boolean,
      except?: string,
    ) =>
      [...sends].some(
        ([id, send]) =>
          id !== except &&
          send.of === comment &&
          (send.busy ||
            (send.unproven !== null && !settled(id, send.unproven))),
      ),
    listen: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    changes: () => changes,
  };
}
