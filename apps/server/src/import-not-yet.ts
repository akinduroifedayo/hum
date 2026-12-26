import {
  type ImportNotYet,
  type ImportUnsupported,
  importKinds,
} from "@hum/session";
import { columnId, importAiInput } from "./import-ai-input.ts";
import { closedHeading } from "./import-ai-outputs.ts";
import { wordsOf } from "./import-ai-proposals.ts";
import type { ChosenSheet } from "./import-sources.ts";

const phrases = (list: string) =>
  new Set(list.split(",").map((phrase) => phrase.trim()));

const RECORD = /^(?:asset|equipment|item|machine) /;
const PM = /^(?:pm|maintenance) /;
// i18n-ignore: headings matched in a customer's file, never shown
const TYPES = phrases("category, class, kind, type");
// i18n-ignore: headings matched in a customer's file, never shown
const STATES = phrases("condition, state, status, status code");
const SCHEDULE = phrases(
  // i18n-ignore: headings matched in a customer's file, never shown
  `days of week, due date, due date delay, frequency, interval, next due, next
  due date, recurrence, recurrence type, schedule`.replace(/\s+/g, " "),
);

/** What an import has no field for, by the heading alone. Null for any other column. */
function headed(heading: string, assets: boolean): ImportUnsupported | null {
  for (const words of [closedHeading(heading), wordsOf(heading).join(" ")]) {
    const of = words.replace(RECORD, "");
    if (PM.test(words) || SCHEDULE.has(words.replace(PM, ""))) return "pm";
    if (assets && TYPES.has(of)) return "asset_type";
    if (assets && STATES.has(of)) return "asset_state";
  }
  return null;
}

/** The columns that look like steps, a checklist or safety text, over every row of each sheet. */
export function procedureColumns(sheets: readonly ChosenSheet[]) {
  return new Map(
    sheets.map((sheet) => {
      const input = importAiInput([{ sources: [sheet] }], {});
      const kept = input?.manual.filter(({ why }) => why === "procedure") ?? [];
      const ids = new Set(kept.map(({ id }) => id));
      return [
        sheet,
        new Set(
          sheet.headers.flatMap((_, at) =>
            ids.has(columnId("f1s1", at)) ? [at] : [],
          ),
        ),
      ];
    }),
  );
}

/**
 * What a person has to know before they import: the columns left out that hold
 * something Hum has and an import can't fill yet, and the rows whose names say
 * they belong under another record.
 */
export function importNotYet(
  sheets: readonly ChosenSheet[],
  parents: ReadonlyMap<ChosenSheet, ImportNotYet["parents"]>,
): ImportNotYet[] {
  const procedures = procedureColumns(sheets);
  return sheets.flatMap((sheet) => {
    const { name, headers, mappings, split } = sheet;
    const assets = mappings.some(({ kind }) => kind === "asset");
    const columns = headers.flatMap((heading, index) => {
      if (
        split?.column === index ||
        mappings.some((m) => m.columns[index] || m.identify === index)
      )
        return [];
      const holds = procedures.get(sheet)?.has(index)
        ? "steps"
        : headed(heading, assets);
      return holds ? [{ index, holds } as const] : [];
    });
    const rows = parents.get(sheet) ?? {};
    return columns.length || importKinds.some((kind) => rows[kind])
      ? [{ source: name, columns, parents: rows }]
      : [];
  });
}
