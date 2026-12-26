import { t } from "@hum/i18n/web";
import {
  type ColumnRule,
  type ImportField,
  type ImportKind,
  type ImportMapping,
  type ImportOutcome,
  type ImportResult,
  type ImportTable,
  importColumnFacts,
  importDate,
  importFields,
  type SavedMatches,
} from "@hum/session";
import { importReason } from "./import-copy.ts";
import { overviewCsv } from "./reports/overview/overview-file.ts";

/** What a column's `Select` shows: a Hum field, the old number, left out, or nothing yet. */
export type ColumnChoice = ImportField | "source_id" | "left_out" | "";

/** The Admin's answers about one file. Nothing is answered for them. */
export interface Matching {
  rules?: ColumnRule[];
  kind: ImportKind;
  columns: readonly (ImportField | "left_out" | "")[];
  /** The column that identifies each record, null for "None of these", undefined until answered. */
  identify: number | null | undefined;
}

export const startMatching = (
  table: ImportTable,
  kind: ImportKind,
): Matching => ({
  kind,
  columns: table.headers.map(() => ""),
  identify: undefined,
});

const fills = (choice: Matching["columns"][number] | undefined) =>
  choice !== undefined && choice !== "" && choice !== "left_out";

/** A column that only identifies reads as the old number, not as left out. */
export function choiceOf(matching: Matching, index: number): ColumnChoice {
  const choice = matching.columns[index] ?? "";
  return matching.identify === index && !fills(choice) ? "source_id" : choice;
}

/** An answer in a column's head. */
export function chooseColumn(
  matching: Matching,
  index: number,
  choice: ColumnChoice,
): Matching {
  if (choice === "source_id") return chooseIdentifier(matching, index);
  const columns = matching.columns.with(index, choice);
  const was = choiceOf(matching, index);
  return {
    ...matching,
    ...(matching.rules && {
      rules: matching.rules.filter((rule) => rule.column !== index),
    }),
    columns,
    identify: was === "source_id" ? undefined : matching.identify,
  };
}

/** The answer to which column identifies each record. The one it replaces needs its own answer again. */
export function chooseIdentifier(
  matching: Matching,
  identify: number | null,
): Matching {
  const columns = matching.columns.map((choice, index) =>
    index === identify && !fills(choice)
      ? "left_out"
      : index !== identify && choiceOf(matching, index) === "source_id"
        ? ""
        : choice,
  );
  return { ...matching, columns, identify };
}

/** Leaves out every column that has no answer yet. */
export const leaveOutRest = (matching: Matching): Matching => ({
  ...matching,
  columns: matching.columns.map((choice) => choice || "left_out"),
});

/** The fields a column's `Select` offers, those another column fills marked as taken. */
export function fieldChoices(matching: Matching, index: number) {
  return importFields[matching.kind].map((field) => ({
    field,
    taken: matching.columns.some(
      (choice, at) => at !== index && choice === field,
    ),
  }));
}

export function undecidedColumns({ columns }: Matching): number[] {
  return columns.flatMap((choice, index) => (choice === "" ? [index] : []));
}

export const decisionsLeft = (
  matching: Matching,
  pending?: ReadonlyMap<number, number>,
): number =>
  (pending ? Array.from(pending.values()).reduce((sum, n) => sum + n, 0) : 0) +
  undecidedColumns(matching).length +
  (matching.identify === undefined ? 1 : 0);

export const leftOutColumns = (matching: Matching): number[] =>
  matching.columns.flatMap((_, index) =>
    choiceOf(matching, index) === "left_out" ? [index] : [],
  );

/** The preview can show unresolved values once all columns are placed. */
export function mappingOf(matching: Matching): ImportMapping | null {
  const { kind, identify } = matching;
  if (identify === undefined || decisionsLeft(matching) > 0) return null;
  if (!matching.columns.includes("name")) return null;
  return {
    kind,
    identify,
    ...(matching.rules?.length && { rules: matching.rules }),
    columns: matching.columns.map((choice) =>
      choice === "" || choice === "left_out" ? null : choice,
    ),
  };
}

export type Filter = ImportResult | "all";

/** One line of the sheet: a row of the file, and the record it belongs to once Hum has checked. */
export interface SheetLine {
  row: number;
  cells: readonly string[];
  outcome: ImportOutcome | null;
  /** The record's first line, which holds what it does on import. */
  first: boolean;
}

/** The file's rows as the sheet shows them. Rows of one record stand together. */
export function sheetLines(
  table: ImportTable,
  outcomes: readonly ImportOutcome[] | null,
  filter: Filter,
): SheetLine[] {
  if (!outcomes)
    return table.rows.map(({ row, cells }) => ({
      row,
      cells,
      outcome: null,
      first: true,
    }));
  const cellsOf = new Map(table.rows.map(({ row, cells }) => [row, cells]));
  return outcomes
    .filter((outcome) => filter === "all" || outcome.result === filter)
    .flatMap((outcome) =>
      outcome.rows.map((row, at) => ({
        row,
        cells: cellsOf.get(row) ?? [],
        outcome,
        first: at === 0,
      })),
    );
}

/** A cell as the file has it, and what Hum saves where that reads differently. */
export function cellText(
  line: SheetLine,
  matching: Matching,
  column: number,
): { file: string; hum: string | null; noMatch?: true } {
  const file = (line.cells[column] ?? "").trim();
  const field = matching.columns[column];
  const { outcome } = line;
  const rule = matching.rules?.find((r) => r.column === column);
  const mapped =
    rule && "matches" in rule
      ? rule.matches.find((m) => m.from === file)?.to
      : field === "installed_on"
        ? importDate(file, rule && "order" in rule ? rule.order : null).iso
        : null;
  if (file && (mapped === undefined || (field === "installed_on" && !mapped)))
    return { file, hum: null, noMatch: true };
  const hum =
    outcome?.result === "new" && (field === "parent" || field === "location")
      ? outcome[field]
      : outcome?.result === "new"
        ? (mapped ?? null)
        : null;
  return { file, hum: hum !== file ? hum : null };
}

/** The error rows as a CSV: each row's number, why it can't come in, then its own cells. */
export function errorRows(
  kind: ImportKind,
  headers: readonly string[],
  errors: readonly {
    outcome: ImportOutcome;
    cells: readonly (readonly string[])[];
  }[],
): string {
  return overviewCsv([
    [t("web.import.row"), t("web.import.errorWhy"), ...headers],
    ...errors.flatMap(({ outcome, cells }) =>
      outcome.rows.map((row, at) => [
        String(row),
        outcome.reason ? importReason(outcome.reason, kind) : "",
        ...(cells[at] ?? []),
      ]),
    ),
  ]);
}

/** The columns worth asking about, with what each holds. */
export const identifierChoices = (table: ImportTable) =>
  table.headers
    .map((_, column) => ({ column, ...importColumnFacts(table, column) }))
    .filter(({ samples }) => samples.length > 0);

/** How many records the file holds, once its rows are told apart by this column. */
export function recordCount(table: ImportTable, column: number | null): number {
  if (column === null) return table.rows.length;
  const ids = table.rows.map(({ cells }) => (cells[column] ?? "").trim());
  const named = ids.filter(Boolean);
  return ids.length - named.length + new Set(named).size;
}

export function toBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let at = 0; at < bytes.length; at += 0x8000)
    parts.push(String.fromCharCode(...bytes.subarray(at, at + 0x8000)));
  return btoa(parts.join(""));
}

/** A file name the server takes: one line, and no longer than it keeps. */
export const importFileName = (name: string): string =>
  [...name.replace(/\p{Cc}+/gu, " ").trim()].slice(0, 200).join("").trim() ||
  "import.csv";

/** The rows a scrolled sheet draws, with a few either side. */
export function windowOf(
  scrollTop: number,
  height: number,
  count: number,
  rowHeight = 40,
): { from: number; to: number } {
  const from = Math.max(0, Math.floor(scrollTop / rowHeight) - 10);
  const to = Math.min(count, Math.ceil((scrollTop + height) / rowHeight) + 10);
  return { from: Math.min(from, to), to };
}

/** Where an arrow key goes from a cell; null when the key doesn't move. */
export function moveCell(
  at: { line: number; column: number },
  key: string,
  lines: number,
  columns: number,
): { line: number; column: number } | null {
  const step: Record<string, [number, number]> = {
    ArrowDown: [1, 0],
    ArrowUp: [-1, 0],
    ArrowRight: [0, 1],
    ArrowLeft: [0, -1],
  };
  const by = step[key];
  if (!by) return null;
  return {
    line: Math.max(0, Math.min(lines - 1, at.line + by[0])),
    column: Math.max(0, Math.min(columns - 1, at.column + by[1])),
  };
}

export function matchingLayouts(sets: SavedMatches[], table: ImportTable) {
  return sets.filter(
    ({ headers }) =>
      headers.length === table.headers.length &&
      headers.every((name, i) => name === table.headers[i]),
  );
}

export function reuseMapping(mapping: ImportMapping): Matching {
  return {
    ...mapping,
    columns: mapping.columns.map((field) => field ?? "left_out"),
  };
}

export type MatchLoad = SavedMatches[] | "loading" | "failed";

export function fileLayouts(load: MatchLoad, table: ImportTable) {
  if (typeof load === "string") return load;
  const sets = matchingLayouts(load, table);
  // null is a decision to use none. undefined still needs an answer.
  return {
    sets,
    initial: sets.length === 0 ? null : sets.length === 1 ? sets[0] : undefined,
  };
}

export function sameMapping(a: ImportMapping, b: ImportMapping) {
  if (
    a.kind !== b.kind ||
    a.identify !== b.identify ||
    a.columns.length !== b.columns.length ||
    a.columns.some((field, i) => field !== b.columns[i])
  )
    return false;
  const rules = new Map(b.rules?.map((rule) => [rule.column, rule]));
  if ((a.rules?.length ?? 0) !== rules.size) return false;
  return (a.rules ?? []).every((rule) => {
    const other = rules.get(rule.column);
    if (!other) return false;
    if ("order" in rule) return "order" in other && rule.order === other.order;
    if (!("matches" in other) || rule.matches.length !== other.matches.length)
      return false;
    const targets = new Map(other.matches.map(({ from, to }) => [from, to]));
    return rule.matches.every(({ from, to }) => targets.get(from) === to);
  });
}

export function valueDecisions(matching: Matching, table: ImportTable) {
  const pending = new Map<number, number>();
  for (const [column, field] of matching.columns.entries()) {
    const rule = matching.rules?.find((rule) => rule.column === column);
    if (field === "installed_on") {
      if (
        !(rule && "order" in rule && rule.order) &&
        table.rows.some(
          ({ cells }) => importDate(cells[column]?.trim() ?? "").day,
        )
      )
        pending.set(column, 1);
    } else if (rule && "matches" in rule) {
      const known = new Set(rule.matches.map((match) => match.from));
      const fresh = new Set<string>();
      for (const { cells } of table.rows) {
        const value = cells[column]?.trim();
        if (value && !known.has(value)) fresh.add(value);
      }
      if (fresh.size) pending.set(column, fresh.size);
    }
  }
  return pending;
}

export function coveredRecords(
  table: ImportTable,
  column: number,
  identify: Matching["identify"],
) {
  return recordCount(
    { ...table, rows: table.rows.filter(({ cells }) => cells[column]?.trim()) },
    identify ?? null,
  );
}
