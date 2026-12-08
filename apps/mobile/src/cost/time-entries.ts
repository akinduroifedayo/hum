import {
  type CategoryCorrection,
  liveTimeCategories,
  parseCategoryCorrection,
  type TimeCategory,
} from "@hum/session";

// Time worked on phone: each stopped entry's person, duration and category,
// and a Supervisor's category correction (#416; Labour and other cost
// rule 8). Time carries hours and categories only: whatever the labour
// endpoint sends, no rate, cost, currency or total is ever copied out
// (rule 7), so a Supervisor forbidden to see labour money can still correct.

/** A correction as History shows it: words only, no money. */
export interface TimeChange {
  id: string;
  from: string | null;
  to: string | null;
  reason: string;
  byName: string;
  at: string;
}

/** One stopped entry as Time shows it. */
export interface TimeEntry {
  timeId: string;
  /** The cost row a correction replaces: the one the person saw. */
  costId: string;
  personName: string;
  ms: number;
  categoryKey: string;
  categoryName: string;
  multiplier: string;
  /** Oldest first; the original category stays in history. */
  corrections: TimeChange[];
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v !== "";
const isCount = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const textOrNull = (v: unknown): string | null | undefined =>
  v === null ? null : isText(v) ? v : undefined;

function changeOf(value: unknown): TimeChange | null {
  if (
    !isObject(value) ||
    !isText(value.id) ||
    !isText(value.reason) ||
    !isText(value.by_name) ||
    !isText(value.at)
  )
    return null;
  const from = textOrNull(value.from_category);
  const to = textOrNull(value.to_category);
  if (from === undefined || to === undefined) return null;
  return {
    id: value.id,
    from,
    to,
    reason: value.reason,
    byName: value.by_name,
    at: value.at,
  };
}

/**
 * `GET /api/work-orders/:id/labour` projected for Time: stopped entries with
 * a category, field by field, so money can't ride along. A running timer or
 * an entry from before categories has nothing to correct and is left out.
 * Anything malformed fails the read rather than guessing.
 */
export function timeEntries(body: unknown): TimeEntry[] | null {
  if (!isObject(body) || !Array.isArray(body.lines)) return null;
  const out: TimeEntry[] = [];
  for (const line of body.lines) {
    if (!isObject(line) || !isText(line.person_name) || !isCount(line.ms))
      return null;
    if (!Array.isArray(line.corrections)) return null;
    const corrections = line.corrections.map(changeOf);
    if (corrections.some((c) => c === null)) return null;
    const { category } = line;
    if (
      !isText(line.time_id) ||
      !isText(line.cost_id) ||
      !isText(line.ended_at) ||
      !isObject(category) ||
      !isText(category.key) ||
      !isText(category.name) ||
      !isText(category.multiplier)
    )
      continue;
    out.push({
      timeId: line.time_id,
      costId: line.cost_id,
      personName: line.person_name,
      ms: line.ms,
      categoryKey: category.key,
      categoryName: category.name,
      multiplier: category.multiplier,
      corrections: corrections as TimeChange[],
    });
  }
  return out;
}

/**
 * Correct category is offered only to a role that may, online, before Close,
 * with somewhere to move to. Labour money access plays no part.
 */
export function mayCorrectTime(input: {
  may: boolean;
  online: boolean;
  locked: boolean;
  categories: readonly TimeCategory[];
  entry: TimeEntry;
}): boolean {
  return (
    input.may &&
    input.online &&
    !input.locked &&
    choicesFor(input.categories, input.entry).length > 0
  );
}

/** Live categories other than the entry's own: a correction must change it. */
export function choicesFor(
  categories: readonly TimeCategory[],
  entry: TimeEntry,
): TimeCategory[] {
  return liveTimeCategories(categories).filter(
    ({ key }) => key !== entry.categoryKey,
  );
}

/**
 * `POST /api/work-order-time/:id/category`, replacing exactly the row the
 * person saw. Null for a blank or too long reason or a malformed id.
 */
export function timeCorrectionBody(
  entry: TimeEntry,
  category: string,
  reason: string,
): CategoryCorrection | null {
  const input = parseCategoryCorrection({
    category,
    reason,
    replaces: entry.costId,
  });
  return input && !("error" in input) ? input : null;
}

/**
 * The entry as last read, only while it is still the same row. A newer cost
 * row means someone corrected it first: never move the draft onto it.
 */
export function currentEntry(
  entries: readonly TimeEntry[] | null,
  entry: TimeEntry,
): TimeEntry | null {
  const now = entries?.find((e) => e.timeId === entry.timeId);
  return now && now.costId === entry.costId ? now : null;
}

/** `2:05` (hours and minutes) and its spoken parts. */
export function durationParts(ms: number): { hours: number; minutes: number } {
  const minutes = Math.round(ms / 60_000);
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}
