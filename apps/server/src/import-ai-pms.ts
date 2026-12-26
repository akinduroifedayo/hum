import type { PmMode } from "@hum/session";
import {
  type ImportDecision,
  type ImportQuestion,
  type ImportScope,
  openColumn,
  openSheet,
  placeRows,
} from "./import-ai-proposals.ts";
import { valueQuestions } from "./import-ai-values.ts";

/** Hum counts a PM's interval in days, so a person confirms how many a month or a year is. */
const INTERVALS = [
  "1 day",
  "7 days",
  "14 days",
  "28 days",
  "30 days",
  "90 days",
  "180 days",
  "365 days",
].map((hum) => ({ hum }));
const MODES = ["fixed", "floating"] as const satisfies readonly PmMode[];

const intervalOptions = INTERVALS.map(({ hum }) => `interval:${hum}`);

const isCount = (text: string) => /^[1-9]\d{0,3}$/.test(text);

/** How long each word such as "weekly" is. */
export const intervalQuestions = (scope: ImportScope, column: string) =>
  valueQuestions(scope, {
    column,
    field: { hum: "interval" },
    options: INTERVALS,
  });

/** Whether each word means by the calendar or from when the work was last done. */
export const modeQuestions = (scope: ImportScope, column: string) =>
  valueQuestions(scope, {
    column,
    field: { hum: "mode" },
    options: MODES.map((hum) => ({ hum })),
  });

/** How long one step of a column of plain numbers is, where no column says. */
export function intervalQuestion(
  scope: ImportScope,
  id: string,
): ImportQuestion | null {
  const column = openColumn(scope, id);
  if (!column) return null;
  const { sent, sheet, heading, cells } = column;
  const rows = cells.filter(({ text }) => isCount(text)).map(({ row }) => row);
  return {
    id: `${id}:interval`,
    job: "values",
    sheet,
    column: id,
    about: heading,
    ask: sent
      ? { packet: { ...sent, id: `${id}:interval`, ask: "interval" } }
      : { kept: "heading_masked" },
    options: intervalOptions,
    sendable: intervalOptions,
    rowsFor: () => rows,
    supports: () => true,
  };
}

/** The interval and mode for the PM importer to check. It holds no step, checklist or procedure. */
export interface ImportPmDraft {
  row: number;
  /** Null until a person decides it, and where two decisions disagree. */
  interval_days: string | null;
  mode: PmMode | null;
  /** Import rule 5: someone with the PM build role switches it on. */
  switched_off: true;
}

/**
 * A draft for each row of a PM sheet, from a person's decisions alone. `count`
 * is the column with how many intervals pass between two PMs; without one, a
 * PM is due every interval.
 */
export function pmDrafts(
  scope: ImportScope,
  { sheet, count }: { sheet: string; count: string | null },
  decisions: readonly ImportDecision[],
): ImportPmDraft[] | null {
  const table = openSheet(scope, sheet);
  const column = count === null ? null : openColumn(scope, count);
  if (!table || (count !== null && column?.sheet !== sheet)) return null;
  const counts = new Map(column?.cells.map(({ row, text }) => [row, text]));
  const decidedBy = (ask: string) =>
    placeRows(
      sheet,
      decisions.filter(({ decided }) => decided?.startsWith(`${ask}:`)),
    ).options;
  const intervals = decidedBy("interval");
  const modes = decidedBy("mode");
  return table.rows.map(({ row }) => {
    const days = /\d+/.exec(intervals.get(row) ?? "")?.[0];
    const times = column ? (counts.get(row) ?? "") : "1";
    return {
      row,
      interval_days:
        days && isCount(times) ? String(Number(days) * Number(times)) : null,
      mode: MODES.find((mode) => modes.get(row) === `mode:${mode}`) ?? null,
      switched_off: true,
    };
  });
}
