/**
 * Whether Hum still has one record, kept once for everything its Activity
 * shows (#1701). A refusal holds until answers to later asks confirm the
 * record; an answer to an earlier ask changes nothing.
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
  record: string;
  /** The last ask given out. */
  asked: number;
  /** Asks from before this record was opened. */
  opened: number;
  /** For each read still to be confirmed, the last ask before it was refused. */
  held: Partial<Record<Read, number>>;
  /** The newest ask Hum answered for each read. */
  answered: Partial<Record<Read, number>>;
  /** How often each read's content had to go. */
  dropped: Record<Read, number>;
}

/** The record just opened, with nothing known about it. Counts run on. */
export function openRecord(record: string, last?: Availability): Availability {
  const asked = last?.asked ?? 0;
  return {
    record,
    asked,
    opened: asked,
    held: {},
    answered: {},
    dropped: last?.dropped ?? { history: 0, comments: 0 },
  };
}

export function isGone(now: Availability, read: Read, rule: Rule): boolean {
  if (now.held[read] !== undefined) return true;
  if (read === "comments") return now.held.history !== undefined;
  return rule.together && now.held.comments !== undefined;
}

/** Whether an ask is from before the record was opened or last refused. */
export function isStale(now: Availability, read: Read, ask: number): boolean {
  return ask <= Math.max(now.opened, now.held[read] ?? 0);
}

/** Hum gave this read's content. The same object back means: don't use it. */
export function confirmed(
  now: Availability,
  read: Read,
  ask: number,
): Availability {
  if (isStale(now, read, ask)) return now;
  const { [read]: _, ...held } = now.held;
  const answered = Math.max(ask, now.answered[read] ?? 0);
  return { ...now, held, answered: { ...now.answered, [read]: answered } };
}

/** Hum said it isn't available. The same object back means: old news. */
export function refused(
  now: Availability,
  read: Read,
  ask: number,
  rule: Rule,
): Availability {
  if (isStale(now, read, ask) || ask < (now.answered[read] ?? 0)) return now;
  const goes = rule.reads.filter(
    (r) => r === read || r === "comments" || rule.together,
  );
  const held = { ...now.held };
  const dropped = { ...now.dropped };
  for (const r of goes) {
    held[r] = now.asked;
    dropped[r] += 1;
  }
  return { ...now, held, dropped };
}
