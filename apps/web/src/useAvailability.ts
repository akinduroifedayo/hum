import { useMemo, useSyncExternalStore } from "react";
import {
  type Availability,
  confirmed,
  isGone,
  isRefused,
  isUsable,
  type Read,
  type Rule,
  refused,
  UNKNOWN,
} from "./record-availability.ts";

// Kept beside the screens, not in one: leaving a record, or a reply that comes
// after, doesn't end what Hum said. Numbers only, under who read it and where.
const facts = new Map<string, Availability>();
const listeners = new Set<() => void>();
/** Every read and write takes the next number, whatever record it is for. */
let asked = 0;
let changes = 0;

const factOf = (record: string) => facts.get(record) ?? UNKNOWN;
const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const current = () => changes;

/** What one opening of a record asks and is told. Each answers as of now. */
function opened(record: string, rule: Rule) {
  const take = (next: Availability) => {
    if (next === factOf(record)) return false;
    facts.set(record, next);
    changes += 1;
    for (const listener of listeners) listener();
    return true;
  };
  return {
    record,
    /** Numbers a read or a write as it starts. */
    ask: () => ++asked,
    /** The last number given out: anything asked from now on is after it. */
    latest: () => asked,
    /** From before a refusal: never to be used, whatever came since. */
    refusedSince: (read: Read, ask: number) =>
      isRefused(factOf(record), read, ask),
    usable: (read: Read, ask: number) => isUsable(factOf(record), read, ask),
    /** False when the answer is too old to use. */
    confirm: (read: Read, ask: number) =>
      isUsable(factOf(record), read, ask) &&
      take(confirmed(factOf(record), read, ask)),
    refuse: (read: Read, ask: number) => {
      const now = factOf(record);
      const next = refused({ ...now, asked }, read, ask, rule);
      if (next.dropped !== now.dropped) take(next);
    },
    gone: (read: Read) => isGone(factOf(record), read, rule),
    /** How often this read's content had to go. */
    dropped: (read: Read) => factOf(record).dropped[read],
  };
}

/**
 * One record's `Availability`, for the reads and writes that share it. Another
 * object is another opening: replies to the last one have nowhere to show.
 */
export function useAvailability(record: string, rule: Rule) {
  useSyncExternalStore(listen, current, current);
  const reads = rule.reads.join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: the rule by its values, as it is made anew each render
  return useMemo(() => opened(record, rule), [record, reads, rule.together]);
}

export type RecordAvailability = ReturnType<typeof useAvailability>;
