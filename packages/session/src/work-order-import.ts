import { isObject } from "./parse.ts";
import { isDay } from "./schedule.ts";

/**
 * What the old system said of work an import brought in (#1489). A day its
 * file lacked is null, and never guessed.
 */
export interface ImportedWork {
  /** The old system's number. */
  source_id: string | null;
  created_on: string | null;
  due: string | null;
  started_on: string | null;
  completed_on: string | null;
  closed_on: string | null;
  /** It came Closed and hasn't been reopened, so only these days say when it closed. */
  closed_there: boolean;
}

export const importedPeopleFields = [
  "assigned_to",
  "completed_by",
  "primary_user",
  "contractors",
] as const;
export type ImportedPeopleField = (typeof importedPeopleFields)[number];

export const importedLineFields = [
  "problem",
  "cause",
  "remedy",
  "time_taken",
  "parts_used",
] as const;
export type ImportedLineField = (typeof importedLineFields)[number];

/** One line of the old record, each value as its file wrote it. */
export type ImportedLine = Record<ImportedLineField, string | null>;

/** The rest of the old record. A guest reads no names and no time. */
export interface ImportedHistory {
  people: { field: ImportedPeopleField; name: string }[];
  lines: ImportedLine[];
}

const dayOf = (value: unknown) => (isDay(value) ? value : null);
const textOf = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" ? value : null;

export function importedWorkOf(value: unknown): ImportedWork | null {
  if (!isObject(value)) return null;
  return {
    source_id: textOf(value.source_id),
    created_on: dayOf(value.created_on),
    due: dayOf(value.due),
    started_on: dayOf(value.started_on),
    completed_on: dayOf(value.completed_on),
    closed_on: dayOf(value.closed_on),
    closed_there: value.closed_there === true,
  };
}

export function importedHistoryOf(value: unknown): ImportedHistory | null {
  if (
    !isObject(value) ||
    !Array.isArray(value.people) ||
    !Array.isArray(value.lines)
  )
    return null;
  const seen = new Set<string>();
  return {
    // Rows of one work order name the same people again.
    people: value.people.flatMap((person: unknown) => {
      if (!isObject(person)) return [];
      const field = importedPeopleFields.find((f) => f === person.field);
      const name = textOf(person.name);
      const key = `${field} ${name}`;
      if (!field || !name || seen.has(key)) return [];
      seen.add(key);
      return [{ field, name }];
    }),
    lines: value.lines.flatMap((line: unknown) => {
      if (!isObject(line)) return [];
      const read = {
        problem: textOf(line.problem),
        cause: textOf(line.cause),
        remedy: textOf(line.remedy),
        time_taken: textOf(line.time_taken),
        parts_used: textOf(line.parts_used),
      };
      return Object.values(read).some((v) => v !== null) ? [read] : [];
    }),
  };
}

/** A guest reads the work, not the other people on it or their time (#176). */
export function guestImportedHistory(
  history: ImportedHistory,
): ImportedHistory {
  return {
    people: [],
    lines: history.lines
      .map((line) => ({ ...line, time_taken: null }))
      .filter((line) => Object.values(line).some((v) => v !== null)),
  };
}

type Marked = { imported?: ImportedWork };

/** The day the old system closed it: null when its file didn't say, undefined for work closed in Hum. */
export function oldClosedDay(order: Marked): string | null | undefined {
  return order.imported?.closed_there ? order.imported.closed_on : undefined;
}

/** History sorts by the closing or completion day, with undated imports last. */
export function knownSince(order: Marked & { status_since: string }): string {
  return oldClosedDay(order) === null && !order.imported?.completed_on
    ? ""
    : order.status_since;
}
