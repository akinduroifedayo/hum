import { type ImportTable, importDate, type PmMode } from "@hum/session";
import { columnId } from "./import-ai-input.ts";
import {
  type DayConversion,
  type ImportDecision,
  type ImportQuestionDraft,
  type ImportScopeColumn,
  wordsOf,
} from "./import-ai-proposals.ts";
import { valueQuestions } from "./import-ai-values.ts";

const TEXTS = [
  "name",
  "title",
  "asset",
  "meter",
  "meter_interval",
  "last_done_reading",
] as const;
export const PM_DATES = ["first_due", "last_done_on"] as const;
/** What Hum reads of a PM sheet, from the columns a person names. */
export const PM_FIELDS = [
  ...TEXTS,
  ...PM_DATES,
  "mode",
  "interval_days",
  /** How many of `interval_days` pass between two PMs, where the sheet says so apart. */
  "interval_count",
] as const;
type PmField = (typeof PM_FIELDS)[number];
/** The column, from 0, that fills each. */
export type ImportPmColumns = Partial<Record<PmField, number>>;

const DAYS = new Map([
  ["day", 1],
  ["days", 1],
  ["daily", 1],
  ["week", 7],
  ["weeks", 7],
  ["weekly", 7],
]);

/**
 * The days an interval says in so many words. A month, a quarter or a year is
 * no fixed number of days, and a bare number has no unit, so both are null.
 */
function exactDays(text: string, counted: boolean): number | null {
  const words = wordsOf(text);
  if (words.join(" ") !== text.toLowerCase().replace(/\s+/g, " ")) return null;
  const [first = "", second = "", ...rest] =
    words[0] === "every" ? words.slice(1) : words;
  if (rest.length > 0) return null;
  if (second)
    return !counted && /^[1-9]\d{0,3}$/.test(first) && !second.endsWith("ly")
      ? Number(first) * (DAYS.get(second) ?? Number.NaN) || null
      : null;
  const alone =
    counted ||
    first.endsWith("ly") ||
    (words.length > 1 && !first.endsWith("s"));
  return alone ? (DAYS.get(first) ?? null) : null;
}

export function intervalQuestions(
  column: ImportScopeColumn,
  counted: boolean,
): ImportQuestionDraft[] {
  const daysOf = (text: string) => exactDays(text, counted);
  return valueQuestions(column, "pm.interval", (text) => {
    const days = daysOf(text);
    // i18n-ignore: an option's key, which a screen shows in its own words
    return days === null ? [] : [days === 1 ? "1 day" : `${days} days`];
  }).map((question) => ({
    ...question,
    job: "pms",
    ...(daysOf(question.about) === null && {
      ask: "kept" in column.sent ? column.sent : { kept: "not_exact" },
      needs_days: true,
    }),
  }));
}

export const modeQuestions = (
  column: ImportScopeColumn,
): ImportQuestionDraft[] =>
  valueQuestions(column, "pm.mode", () => ["fixed", "floating"]).map(
    (question) => ({ ...question, job: "pms" }),
  );

/** The fields and formats #1484's PM importer checks and drafts from. */
interface PmValues
  extends Partial<Record<Exclude<PmField, "mode" | "interval_count">, string>> {
  kind: "pm";
  mode?: PmMode;
}

/** One row of a PM sheet. Someone with the PM build role switches it on (Import rule 5). */
export type ImportPmDraft = { row: number; switched_off: true } & (
  | {
      state: "ready";
      values: PmValues;
      /** Set when a person gave the days for a word that has no exact number. */
      approximate: DayConversion | null;
    }
  | {
      state: "unresolved";
      /** A person has these to decide or correct. */
      fields: PmField[];
      /** The targets already decided for this row, which wait for `fields`. */
      decided: string[];
    }
);

/** A draft for each row, from a person's decisions alone. */
export function pmDrafts(
  sheet: string,
  { rows }: ImportTable,
  columns: ImportPmColumns,
  decisions: readonly ImportDecision[],
): ImportPmDraft[] {
  const decidedOn = (field: PmField, ask: string, about?: string) =>
    decisions.find(
      ({ target, about: on }) =>
        target.startsWith(`${columnId(sheet, columns[field] ?? -1)}:${ask}`) &&
        (about === undefined || on === about),
    )?.decided;
  const optionOn = (field: PmField, ask: string, about?: string) => {
    const decided = decidedOn(field, ask, about);
    return decided && "option" in decided
      ? decided.option.slice(ask.length + 1)
      : null;
  };
  const dates = PM_DATES.map(
    (field) => `${columnId(sheet, columns[field] ?? -1)}:dates`,
  );
  const mine = decisions.filter(
    ({ job, target }) => job === "pms" || dates.includes(target),
  );
  return rows.map(({ row, cells }): ImportPmDraft => {
    const cell = (field: PmField) => (cells[columns[field] ?? -1] ?? "").trim();
    const values: PmValues = { kind: "pm" };
    const fields: PmField[] = [];
    // As the file has it, since a person may map steps here (Import rule 25).
    for (const field of TEXTS)
      if (cell(field)) values[field] = cells[columns[field] ?? -1];
    for (const field of PM_DATES) {
      if (!cell(field)) continue;
      const order = optionOn(field, "dates");
      const { iso } = importDate(
        cell(field),
        order === "day" || order === "month" ? order : null,
      );
      if (iso) values[field] = iso;
      else fields.push(field);
    }

    const interval = cell("interval_days");
    let approximate: DayConversion | null = null;
    if (interval || cell("interval_count") || !cell("meter")) {
      const decided = decidedOn("interval_days", "pm.interval", interval);
      if (decided && "approximate" in decided)
        approximate = decided.approximate;
      const days =
        approximate?.days ??
        Number.parseInt(
          optionOn("interval_days", "pm.interval", interval) ?? "",
          10,
        );
      const count =
        columns.interval_count === undefined ? "1" : cell("interval_count");
      if (days > 0 && /^[1-9]\d{0,3}$/.test(count))
        values.interval_days = String(days * Number(count));
      else fields.push("interval_days");
    }

    if (cell("mode")) {
      const mode = optionOn("mode", "pm.mode", cell("mode"));
      if (mode === "fixed" || mode === "floating") values.mode = mode;
      else fields.push("mode");
    }
    return fields.length > 0
      ? {
          row,
          switched_off: true,
          state: "unresolved",
          fields,
          decided: mine
            .filter((d) => d.rows.includes(row))
            .map(({ target }) => target),
        }
      : { row, switched_off: true, state: "ready", values, approximate };
  });
}
