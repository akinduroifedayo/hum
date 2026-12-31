/**
 * What Hum has said about whether one record is there (#1701), in the order it
 * was asked. A refusal is a boundary for good: nothing asked for before it is
 * ever used again. Answers to later asks end only the unavailable display.
 */

/** The two things a record's Activity reads. */
export type Read = "history" | "comments";

/** Which of them this record has here, for this person. */
export interface Rule {
  reads: readonly Read[];
  /**
   * Both are readable together, so either read can find the record gone. An
   * asset's or a request's history can outlive its comments.
   */
  together: boolean;
}

export interface Availability {
  /** The last ask given out. */
  asked: number;
  /** For each read, the last ask before it was last refused. It never goes back. */
  refused: Partial<Record<Read, number>>;
  /** For each read, the newest ask Hum answered with its content. */
  confirmed: Partial<Record<Read, number>>;
  /** How often each read's content had to go. */
  dropped: Record<Read, number>;
}

export const UNKNOWN: Availability = {
  asked: 0,
  refused: {},
  confirmed: {},
  dropped: { history: 0, comments: 0 },
};

/** Whether an ask is from before this read was refused, however long ago. */
export function isRefused(now: Availability, read: Read, ask: number): boolean {
  return ask <= (now.refused[read] ?? 0);
}

/** Whether what this ask brings may show: a refusal or a newer answer ends it. */
export function isUsable(now: Availability, read: Read, ask: number): boolean {
  return !isRefused(now, read, ask) && ask >= (now.confirmed[read] ?? 0);
}

/** Refused, and nothing asked for since has confirmed it. */
const isOut = (now: Availability, read: Read) =>
  now.refused[read] !== undefined &&
  isRefused(now, read, now.confirmed[read] ?? 0);

export function isGone(now: Availability, read: Read, rule: Rule): boolean {
  if (isOut(now, read)) return true;
  if (read === "comments") return isOut(now, "history");
  return rule.together && isOut(now, "comments");
}

/** Hum gave this read's content. The same object back means: don't use it. */
export function confirmed(
  now: Availability,
  read: Read,
  ask: number,
): Availability {
  if (!isUsable(now, read, ask)) return now;
  return { ...now, confirmed: { ...now.confirmed, [read]: ask } };
}

/** Hum said it isn't available. The same object back means: old news. */
export function refused(
  now: Availability,
  read: Read,
  ask: number,
  rule: Rule,
): Availability {
  if (!isUsable(now, read, ask)) return now;
  const next = {
    ...now,
    refused: { ...now.refused },
    dropped: { ...now.dropped },
  };
  for (const r of rule.reads)
    if (r === read || r === "comments" || rule.together) {
      next.refused[r] = now.asked;
      next.dropped[r] += 1;
    }
  return next;
}
