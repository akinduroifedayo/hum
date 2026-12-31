import { useReducer, useRef, useState } from "react";
import {
  type Availability,
  confirmed,
  isGone,
  isStale,
  openRecord,
  type Read,
  type Rule,
  refused,
} from "./record-availability.ts";

/** One record's `Availability`, for the reads and writes that share it. */
export function useAvailability(record: string, rule: Rule) {
  const fact = useRef<Availability>(openRecord(record));
  if (fact.current.record !== record)
    fact.current = openRecord(record, fact.current);
  const rules = useRef(rule);
  rules.current = rule;
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  // Each answers as of now, also for a call that began in an earlier render.
  const [shared] = useState(() => {
    const take = (next: Availability) => {
      if (next === fact.current) return false;
      fact.current = next;
      redraw();
      return true;
    };
    return {
      /** Numbers a read or a write as it starts. */
      ask: () => {
        fact.current = { ...fact.current, asked: fact.current.asked + 1 };
        return fact.current.asked;
      },
      /** Too old to use: asked before a refusal, or before a newer answer. */
      overtaken: (read: Read, ask: number) =>
        isStale(fact.current, read, ask) ||
        ask < (fact.current.answered[read] ?? 0),
      /** False when the answer is too old to use. */
      confirm: (read: Read, ask: number) =>
        take(confirmed(fact.current, read, ask)),
      refuse: (read: Read, ask: number) => {
        take(refused(fact.current, read, ask, rules.current));
      },
      gone: (read: Read) => isGone(fact.current, read, rules.current),
      /** How often this read's content had to go. */
      dropped: (read: Read) => fact.current.dropped[read],
    };
  });
  return shared;
}

export type RecordAvailability = ReturnType<typeof useAvailability>;
