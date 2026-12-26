import { t } from "@hum/i18n/web";
import {
  IMPORT_HEADER_ROWS,
  type ImportField,
  type ImportKind,
  type ImportMapping,
  type ImportOrigin,
  type ImportOutcome,
  type ImportPlacement,
  type ImportPreview,
  type ImportResult,
  type ImportSet,
  type ImportSource,
  type ImportSplit,
  type ImportTable,
  type ImportUpload,
  importColumnFacts,
  importFields,
  importKinds,
  importTable,
  MAX_IMPORT_ROWS,
  type PlacementTarget,
  splitRows,
  suggestedHeader,
} from "@hum/session";
import { importReason } from "./import-copy.ts";
import { overviewCsv } from "./reports/overview/overview-file.ts";

/** What a column's `Select` shows: a Hum field, the old number, left out, or nothing yet. */
export type ColumnChoice = ImportField | "source_id" | "left_out" | "";

/** The Admin's answers about one file. Nothing is answered for them. */
export interface Matching {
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

/** An answer in a column's head, in place of the one it had. */
export function chooseColumn(
  matching: Matching,
  index: number,
  choice: ColumnChoice,
): Matching {
  if (choice === "source_id")
    return chooseIdentifier(
      { ...matching, columns: matching.columns.with(index, "") },
      index,
    );
  const columns = matching.columns.with(index, choice);
  const was = choiceOf(matching, index);
  return {
    ...matching,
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

export const decisionsLeft = (matching: Matching): number =>
  undecidedColumns(matching).length + (matching.identify === undefined ? 1 : 0);

export const leftOutColumns = (matching: Matching): number[] =>
  matching.columns.flatMap((_, index) =>
    choiceOf(matching, index) === "left_out" ? [index] : [],
  );

/** What the server is sent, once every decision is made and one column is the name. */
export function mappingOf(matching: Matching): ImportMapping | null {
  const { kind, identify } = matching;
  if (identify === undefined || decisionsLeft(matching) > 0) return null;
  if (!matching.columns.includes("name")) return null;
  return {
    kind,
    identify,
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
): { file: string; hum: string | null } {
  const file = (line.cells[column] ?? "").trim();
  const field = matching.columns[column];
  const { outcome } = line;
  const hum =
    outcome?.result === "new" && (field === "parent" || field === "location")
      ? outcome[field]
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
  sources?: readonly { name: string; headers: string[] }[],
): string {
  const sourced = errors.some((e) => e.outcome.origins);
  const bySource = new Map(sources?.map((s) => [s.name, s.headers]));
  const rows: string[][] = [];
  let previous: string | undefined;
  for (const { outcome, cells } of errors) {
    const recordKind = outcome.kind ?? kind;
    const why = outcome.reason ? importReason(outcome.reason, recordKind) : "";
    outcome.rows.forEach((row, i) => {
      const source = outcome.origins?.[i]?.source ?? "";
      const columns = bySource.get(source) ?? headers;
      const layout = JSON.stringify(columns);
      if (layout !== previous) {
        rows.push([
          ...(sourced
            ? [t("web.import.source"), t("web.import.whatItIs")]
            : []),
          t("web.import.row"),
          t("web.import.errorWhy"),
          ...columns,
        ]);
        previous = layout;
      }
      rows.push([
        ...(sourced ? [source, t(`web.import.kind.${recordKind}`)] : []),
        String(row),
        why,
        ...(cells[i] ?? []),
      ]);
    });
  }
  return overviewCsv(rows);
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

interface Span {
  left: number;
  right: number;
}

/** How far to scroll sideways so a cell shows whole, or at least its control. */
export function revealShift(cell: Span, control: Span, view: Span): number {
  const fits = cell.right - cell.left <= view.right - view.left;
  const { left, right } = fits ? cell : control;
  if (left < view.left) return left - view.left;
  return Math.max(0, Math.min(right - view.right, left - view.left));
}

/** The line Tab reaches: the active one, or the first in view once that isn't drawn. */
export function tabLineOf(
  active: number,
  scrollTop: number,
  drawn: { from: number; to: number },
  rowHeight = 40,
): number {
  if (active >= drawn.from && active < drawn.to) return active;
  return Math.min(Math.ceil(scrollTop / rowHeight), drawn.to - 1);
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

export interface OpenFiles {
  items: { source: ImportSource; upload: ImportUpload }[];
  issues: { file: string; text: string; excluded?: boolean }[];
}

export function sourceProblem(source: ImportSource, items: OpenFiles["items"]) {
  if (source.problem) return source.problem;
  if (items.some((i) => i.source.name === source.name)) return "duplicate_file";
  const { rows } = source;
  const first = rows[0];
  if (!first) return "empty";
  if (rows.length === 1) return "no_rows";
  if (first.row > IMPORT_HEADER_ROWS) return "no_header";
  if (
    !rows.some(
      (r, i) =>
        r.row <= IMPORT_HEADER_ROWS && rows.length - i - 1 <= MAX_IMPORT_ROWS,
    )
  )
    return "too_many_rows";
  return null;
}

export interface Draft {
  columnTab?: ImportKind;
  split?: ImportSplit;
  placements?: ImportPlacement[];
  source: ImportSource;
  upload: ImportUpload;
  table: ImportTable | null;
  matches: Matching[];
}

export function draftOf(
  item: OpenFiles["items"][number],
  header = suggestedHeader(item.source.rows),
): Draft {
  const table = header === null ? null : importTable(item.source.rows, header);
  return {
    ...item,
    table: table && !("problem" in table) ? table : null,
    matches: [],
  };
}

export function requestOf(drafts: Draft[]): ImportSet | null {
  const uploads = new Map<ImportUpload, ImportSet["files"][number]>();
  for (const { table, upload, source, matches, split, placements } of drafts) {
    if (!table || (!matches.length && !split)) return null;
    if (split) {
      const groups = splitRows(table, split);
      if (
        !groups ||
        importKinds.some(
          (k) => groups.has(k) !== matches.some((m) => m.kind === k),
        )
      )
        return null;
    }
    const mappings = matches.map(mappingOf);
    if (!mappings.every((m) => m !== null)) return null;
    const file = uploads.get(upload) ?? { ...upload, sources: [] };
    file.sources.push({
      sheet: source.sheet,
      header_row: table.header_row,
      ...(split ? { split } : {}),
      ...(placements?.length ? { placements } : {}),
      mappings,
    });
    uploads.set(upload, file);
  }
  return { files: [...uploads.values()] };
}

export function assignColumn(
  matches: Matching[],
  index: number,
  kind: ImportKind,
  choice: ColumnChoice,
) {
  return matches.map((m) =>
    chooseColumn(m, index, m.kind === kind ? choice : "left_out"),
  );
}

export function rowsIn(
  outcomes: ImportOutcome[],
  kind: ImportKind,
  name: string,
) {
  return outcomes
    .filter((o) => o.kind === kind)
    .flatMap((o) => {
      const origins = o.origins ?? [];
      const rows = origins
        .filter(
          (origin, i) =>
            origin.source === name && (i === 0 || o.result === "error"),
        )
        .map((origin) => origin.row);
      return rows.length ? [{ ...o, rows }] : [];
    });
}

function sharedColumnDecisions({ table, matches }: Draft) {
  return (
    table?.headers.flatMap((_, column) =>
      matches.some((m) => m.columns[column] === "") ? [column] : [],
    ) ?? []
  );
}

function identifyingColumnDecision(match: Matching) {
  return match.identify === undefined ? ["identify" as const] : [];
}

export function sourceQuestions(draft: Draft) {
  const { matches, split } = draft;
  const columnTab =
    draft.columnTab ??
    importKinds.find((k) => matches.some((m) => m.kind === k));
  if (split && !split.choices.length)
    return columnTab ? [{ kind: columnTab, target: split.column }] : [];
  const shared = split ? [] : sharedColumnDecisions(draft);
  return matches.flatMap((m) => {
    const columns = split
      ? undecidedColumns(m)
      : m.kind === columnTab
        ? shared
        : [];
    return [...identifyingColumnDecision(m), ...columns].map((target) => ({
      kind: m.kind,
      target,
    }));
  });
}

export function addKind(draft: Draft, kind: ImportKind): Matching[] {
  if (!draft.matches.length || !draft.table) return draft.matches;
  const pending = new Set(sharedColumnDecisions(draft));
  return [
    ...draft.matches,
    {
      ...startMatching(draft.table, kind),
      columns: draft.table.headers.map((_, index) =>
        pending.has(index) ? "" : "left_out",
      ),
    },
  ];
}

export function kindValues(table: ImportTable, column: number) {
  const counts = new Map<string, number>();
  for (const { cells } of table.rows) {
    const value = (cells[column] ?? "").trim();
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts].map(([value, count]) => ({ value, count }));
}

export function splitMatches(table: ImportTable, split: ImportSplit) {
  const rows = splitRows(table, split);
  return importKinds
    .filter((k) => rows?.has(k))
    .map((k) =>
      chooseColumn(startMatching(table, k), split.column, "left_out"),
    );
}

export function kindTable(d: Draft, kind: ImportKind) {
  const { table, split } = d;
  if (!table || !split?.choices.length) return table;
  return { ...table, rows: splitRows(table, split)?.get(kind) ?? [] };
}

export function locationOptions(preview: ImportPreview) {
  const options: { label: string; target: PlacementTarget }[] = [];
  for (const o of preview.outcomes) {
    const origin = o.origins?.[0];
    if (o.kind === "location" && origin && o.result === "new")
      options.push({ label: originLabel(o.name, origin), target: origin });
  }
  for (const { id, name, code } of preview.locations ?? [])
    options.push({ label: `${name} · ${code}`, target: { id } });
  return options;
}

export function originLabel(name: string, origin: ImportOrigin) {
  return [
    name,
    origin.source,
    t("web.import.ref.row", { row: String(origin.row) }),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function placeAssets(
  drafts: Draft[],
  answers: { origin: ImportOrigin; target: PlacementTarget }[],
) {
  return drafts.map((d) => {
    const placements = new Map(d.placements?.map((p) => [p.row, p.target]));
    for (const { origin, target } of answers)
      if (origin.source === d.source.name) placements.set(origin.row, target);
    return {
      ...d,
      placements: [...placements].map(([row, target]) => ({ row, target })),
    };
  });
}

export function omittedGroups(outcomes: ImportOutcome[]) {
  const groups = new Map<string, ImportOutcome[]>();
  for (const o of outcomes)
    if (!o.kind && o.result === "left_out") {
      const group = groups.get(o.name) ?? [];
      group.push(o);
      groups.set(o.name, group);
    }
  return [...groups].map(([label, records]) => ({ label, records }));
}
