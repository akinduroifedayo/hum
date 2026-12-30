import type { ReadingTest } from "./automation-rules.ts";
import { isObject } from "./parse.ts";

/** A time a rule matched, with the reading that made it match, if one did. */
export interface RaiseMatch {
  event_id: string;
  /** When the reading was taken, or else when the rule ran. */
  at: string;
  reading: { meter: string; value: number; unit: string } | null;
}

/**
 * The automation rule that raised a work order, and what it matched (#1502).
 * The names are as they were when it raised the work.
 */
export interface RaisedByRule {
  /** For someone who may build the site's rules, while the rule is on the list. */
  rule_id?: string;
  rule: string;
  author: string;
  /** What raised it; null when its run isn't there. */
  match: RaiseMatch | null;
  /** The limits that match was past, as the rule had them when it ran. */
  limits: Pick<ReadingTest, "is" | "limit" | "unit">[];
  /** How often it matched since, while the work was open. */
  again: number;
  /** Those matches, newest first: all of them, or the newest 500. */
  matched_again: RaiseMatch[];
}

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

function matchOf(value: unknown): RaiseMatch | null {
  if (!isObject(value)) return null;
  const { event_id, at, reading } = value;
  if (typeof event_id !== "string" || typeof at !== "string") return null;
  if (reading === null) return { event_id, at, reading };
  if (!isObject(reading)) return null;
  const { meter, value: read, unit } = reading;
  return typeof meter === "string" && finite(read) && typeof unit === "string"
    ? { event_id, at, reading: { meter, value: read, unit } }
    : null;
}

function limitOf(value: unknown): RaisedByRule["limits"][number] | null {
  if (!isObject(value)) return null;
  const { is, limit, unit } = value;
  return (is === "over" || is === "under") &&
    finite(limit) &&
    typeof unit === "string"
    ? { is, limit, unit }
    : null;
}

const allOf = <T>(value: unknown, read: (v: unknown) => T | null) => {
  if (!Array.isArray(value)) return null;
  const items = value.map(read);
  return items.every((item) => item !== null) ? items : null;
};

/** Reads it from a work order's answer, or null when it can't be. */
export function raisedByRuleOf(value: unknown): RaisedByRule | null {
  if (!isObject(value)) return null;
  const { rule_id, rule, author, again } = value;
  const match = value.match === null ? null : matchOf(value.match);
  const limits = allOf(value.limits, limitOf);
  const matched_again = allOf(value.matched_again, matchOf);
  if (typeof rule !== "string" || typeof author !== "string") return null;
  if (value.match !== null && !match) return null;
  if (rule_id !== undefined && typeof rule_id !== "string") return null;
  return finite(again) && limits && matched_again
    ? {
        ...(rule_id === undefined ? {} : { rule_id }),
        rule,
        author,
        match,
        limits,
        again,
        matched_again,
      }
    : null;
}
