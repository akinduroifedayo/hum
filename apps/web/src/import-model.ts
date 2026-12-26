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
  return {
    ...matching,
    columns: matching.columns.with(index, choice),
    // A field and the old number can share a column. Leaving it out drops both.
    identify:
      choice === "left_out" && matching.identify === index
        ? undefined
        : matching.identify,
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

const cell = (cells: readonly string[], at: number) => (cells[at] ?? "").trim();

function groupsBy(rows: readonly string[][], column: number) {
  const groups = new Map<string, string[][]>();
  for (const cells of rows) {
    const value = cell(cells, column);
    if (value !== "") groups.set(value, [...(groups.get(value) ?? []), cells]);
  }
  return [...groups.values()];
}

/** Whether some column tells a record from the others. Its rows can be several, if they agree on something. */
const tellsApart = (rows: readonly string[][], columns: readonly number[]) =>
  columns.some((column) =>
    groupsBy(rows, column).some(
      ([first = [], ...rest]) =>
        rest.length === 0 ||
        columns.some(
          (other) =>
            other !== column &&
            cell(first, other) !== "" &&
            rest.every((cells) => cell(cells, other) === cell(first, other)),
        ),
    ),
  );

const answers = new WeakMap<ImportTable, boolean>();

/**
 * Whether any column could identify a record of this file, as it is or once a
 * column says what each row is. While one could, the Admin is asked.
 */
export function canIdentify(table: ImportTable): boolean {
  const known = answers.get(table);
  if (known !== undefined) return known;
  const rows = table.rows.map(({ cells }) => cells);
  const columns = table.headers.map((_, index) => index);
  const answer =
    tellsApart(rows, columns) ||
    columns.some((split) =>
      groupsBy(rows, split).some((group) =>
        tellsApart(
          group,
          columns.filter((c) => c !== split),
        ),
      ),
    );
  answers.set(table, answer);
  return answer;
}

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
  return null;
}

export interface Draft {
  /** The kind the Admin said the file holds. A kind added later doesn't change it. */
  columnTab?: ImportKind;
  split?: ImportSplit;
  /** Every place the Admin chose. `placementsOf` says which of them hold now. */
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

/** What the server is sent. It carries only the placements that hold. */
export function requestOf(
  drafts: Draft[],
  faults?: PlaceFaults,
): ImportSet | null {
  const uploads = new Map<ImportUpload, ImportSet["files"][number]>();
  const { standing } = placementsOf(drafts, faults);
  for (const draft of drafts) {
    const { table, upload, source, matches, split } = draft;
    const placements = standing.get(draft);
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
    m.kind === kind || choice === "left_out"
      ? chooseColumn(m, index, choice)
      : // Another kind takes the column, which can still identify this one.
        { ...m, columns: m.columns.with(index, "left_out") },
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
  const columnTab = kindOf(draft);
  if (split && splitOpen(draft))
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

/** The kind the file was said to hold, or null while it is several or none. */
export const kindOf = ({ columnTab, matches }: Draft) =>
  (matches.some((m) => m.kind === columnTab)
    ? columnTab
    : importKinds.find((k) => matches.some((m) => m.kind === k))) ??
  columnTab ??
  null;

/** Whether a value of the column that says what each row is has no answer. */
const splitOpen = ({ table, split }: Draft) =>
  !!split &&
  (!split.choices.length || !table || splitRows(table, split) === null);

/**
 * One kind's answers on their own, out of a file shared with others. A column
 * another kind had, or that only said what each row is, needs its own answer.
 */
function aloneOf({ matches, split }: Draft, match: Matching): Matching {
  return {
    ...match,
    columns: match.columns.map((choice, index) =>
      choiceOf(match, index) === "left_out" &&
      (split?.column === index ||
        (!split && matches.some((m) => fills(m.columns[index]))))
        ? ""
        : choice,
    ),
  };
}

/**
 * Another answer to what the file holds. The same one changes nothing. What
 * means the same in both kinds stays: the name and the identifying column. A
 * column left out is asked again, as the new kind can have a field for it.
 */
export function changeKind(draft: Draft, kind: ImportKind): Draft {
  const { table, matches } = draft;
  if (!table || (matches.length > 0 && kindOf(draft) === kind)) return draft;
  const same = matches.find((m) => m.kind === kind);
  const from = matches.find((m) => m.kind === kindOf(draft));
  return {
    ...draft,
    split: undefined,
    columnTab: kind,
    matches: [
      same
        ? aloneOf(draft, same)
        : from
          ? {
              kind,
              identify: from.identify,
              columns: from.columns.map((choice, index) =>
                choice === "name"
                  ? choice
                  : from.identify === index
                    ? "left_out"
                    : "",
              ),
            }
          : startMatching(table, kind),
    ],
  };
}

/**
 * Another row for the column names. A column keeps its answers where the same
 * position has the same name, and the others are asked again. A value of the
 * split keeps its kind while it is still in the file.
 */
export function changeHeader(draft: Draft, header: number): Draft {
  const { table: was, split } = draft;
  if (was?.header_row === header) return draft;
  const { table } = draftOf(draft, header);
  if (!table) return draft;
  const kept = (index: number) =>
    !!table.headers[index] && was?.headers[index] === table.headers[index];
  const everyOne =
    was?.headers.length === table.headers.length &&
    table.headers.every((_, index) => kept(index));
  const matches = draft.matches.map(
    (m): Matching => ({
      ...m,
      columns: table.headers.map((_, index) =>
        kept(index) ? (m.columns[index] ?? "") : "",
      ),
      identify:
        typeof m.identify === "number"
          ? kept(m.identify)
            ? m.identify
            : undefined
          : everyOne
            ? m.identify
            : undefined,
    }),
  );
  const next = { ...draft, table, matches };
  if (!split) return next;
  // Nothing says what each row is any more, so the file is one kind again.
  if (!kept(split.column)) {
    const kind = kindOf(draft);
    return {
      ...next,
      split: undefined,
      matches: matches.filter((m) => m.kind === kind),
    };
  }
  const values = new Set(
    kindValues(table, split.column).map(({ value }) => value),
  );
  const checked = {
    ...next,
    split: {
      ...split,
      choices: split.choices.filter(({ value }) => values.has(value)),
    },
  };
  if (splitOpen(checked)) return checked;
  const rows = splitRows(table, checked.split);
  return { ...checked, matches: matches.filter((m) => rows?.has(m.kind)) };
}

/** What each row is, confirmed. A kind that already had answers keeps them. */
export function changeSplit(draft: Draft, split: ImportSplit): Draft {
  if (!draft.table) return draft;
  if (draft.split && JSON.stringify(draft.split) === JSON.stringify(split))
    return draft;
  const matches = splitMatches(draft.table, split).map((fresh) => {
    const had = draft.matches.find((m) => m.kind === fresh.kind);
    if (!had) return fresh;
    if (draft.split) return had;
    return chooseColumn(aloneOf(draft, had), split.column, "left_out");
  });
  return { ...draft, columnTab: kindOf(draft) ?? undefined, split, matches };
}

/** The column that said what each row is gets a field, so the file is `kind` alone. */
export function endSplit(
  draft: Draft,
  kind: ImportKind,
  choice: ColumnChoice,
): Draft {
  const { split, table } = draft;
  if (!split || !table) return draft;
  const match =
    draft.matches.find((m) => m.kind === kind) ?? startMatching(table, kind);
  return {
    ...draft,
    split: undefined,
    columnTab: kind,
    matches: assignColumn([match], split.column, kind, choice),
  };
}

export function kindTable(d: Draft, kind: ImportKind) {
  const { table, split } = d;
  if (!table || !split || splitOpen(d)) return table;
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

/** What the last check found: a location that can't come in, or isn't in Hum any more. */
export interface PlaceFaults {
  rows: ReadonlySet<string>;
  /** Hum's own locations, where the check listed them. */
  ids: ReadonlySet<string> | null;
}

const rowKey = ({ source, row }: ImportOrigin) => JSON.stringify([source, row]);

export const placeFaults = (preview: ImportPreview): PlaceFaults => ({
  rows: new Set(
    preview.outcomes
      .filter((o) => o.kind === "location" && o.result === "error")
      .flatMap((o) => o.origins?.map(rowKey) ?? []),
  ),
  ids: preview.locations ? new Set(preview.locations.map((l) => l.id)) : null,
});

const cellOf = (cells: readonly string[], index: number | null | undefined) =>
  typeof index === "number" ? (cells[index] ?? "").trim() : "";

/** Whether a row is a record of this kind. "open" while a decision about it is left. */
function rowIs(
  draft: Draft,
  row: number,
  kind: ImportKind,
): "yes" | "no" | "open" {
  const { table, split, matches } = draft;
  if (!table) return "open";
  const cells = table.rows.find((r) => r.row === row)?.cells;
  if (!cells) return "no";
  if (split) {
    const value = cellOf(cells, split.column);
    const choice = split.choices.find((c) => c.value === value);
    return !choice ? "open" : choice.kind === kind ? "yes" : "no";
  }
  const match = matches.find((m) => m.kind === kind);
  if (!match) return matches.length ? "no" : "open";
  if (matches.length === 1) return "yes";
  // With several kinds on one row, a kind it holds nothing of has no record there.
  if (cellOf(cells, match.identify)) return "yes";
  if (match.columns.some((c, i) => fills(c) && cellOf(cells, i))) return "yes";
  return mappingOf(match) ? "no" : "open";
}

/**
 * Which of the Admin's placements hold. The server refuses a whole import over
 * one that names a row that isn't such a record, or two for one asset, and
 * passes over one on an asset with a place of its own. Those are set aside and
 * told, never sent. They stay with the draft, so they hold again if what they
 * rest on comes back.
 */
export function placementsOf(drafts: Draft[], faults?: PlaceFaults) {
  const standing = new Map<Draft, ImportPlacement[]>();
  const aside: { name: string; origin: ImportOrigin }[] = [];
  const seen = new Map<string, string>();
  for (const draft of drafts) {
    const match = draft.matches.find((m) => m.kind === "asset");
    for (const placement of draft.placements ?? []) {
      const { row, target } = placement;
      const cells = draft.table?.rows.find((r) => r.row === row)?.cells ?? [];
      const cell = (field: ImportField) =>
        match ? cellOf(cells, match.columns.indexOf(field)) : "";
      const holds = () => {
        if (rowIs(draft, row, "asset") === "no") return false;
        // A location or a parent of its own settles where an asset is.
        if (cell("location") || cell("parent")) return false;
        if (target === "left_out") return true;
        if ("id" in target) return faults?.ids?.has(target.id) ?? true;
        const into = drafts.find((d) => d.source.name === target.source);
        return (
          !!into &&
          rowIs(into, target.row, "location") !== "no" &&
          !faults?.rows.has(rowKey(target))
        );
      };
      if (!holds()) {
        const origin = { source: draft.source.name, row };
        aside.push({ name: cell("name"), origin });
        continue;
      }
      // Rows with one old number are one asset, which takes one place.
      const id = cellOf(cells, match?.identify);
      const mixed = !draft.split && draft.matches.length > 1;
      const asset = id
        ? JSON.stringify(["id", id])
        : mixed && match?.identify === null && cell("name")
          ? JSON.stringify(["name", cell("name")])
          : null;
      const place = JSON.stringify(target);
      const before = asset === null ? undefined : seen.get(asset);
      if (before !== undefined) {
        if (before !== place)
          aside.push({
            name: cell("name"),
            origin: { source: draft.source.name, row },
          });
        continue;
      }
      if (asset !== null) seen.set(asset, place);
      standing.set(draft, [...(standing.get(draft) ?? []), placement]);
    }
  }
  return { standing, aside };
}

/** Everything the Admin has decided, and the way back from the last of it. */
export interface Decisions {
  drafts: Draft[];
  issues: OpenFiles["issues"];
  /** What was confirmed last, in words, and what stood before it. */
  last: {
    said: string;
    was: Pick<Decisions, "drafts" | "issues">;
  } | null;
}

const sameAnswers = (a: Draft, b: Draft | undefined) =>
  a === b ||
  (a.source === b?.source &&
    JSON.stringify([a.table?.header_row, a.matches, a.split, a.placements]) ===
      JSON.stringify([b.table?.header_row, b.matches, b.split, b.placements]));

/** Every confirmed answer goes through here. One that changes nothing leaves `Undo` as it was. */
export function commit(
  now: Decisions,
  said: string,
  drafts: Draft[],
  issues = now.issues,
): Decisions {
  if (
    issues === now.issues &&
    drafts.length === now.drafts.length &&
    drafts.every((d, i) => sameAnswers(d, now.drafts[i]))
  )
    return now;
  const was = { drafts: now.drafts, issues: now.issues };
  return { drafts, issues, last: { said, was } };
}

export const undoLast = (now: Decisions): Decisions =>
  now.last ? { ...now.last.was, last: null } : now;

/** The kinds a file's values are left out as, which Hum knows before it checks. */
export function omittedKinds(drafts: Draft[]) {
  const groups = new Map<string, string[]>();
  for (const { source, table, split } of [...drafts].sort((a, b) =>
    a.source.name.localeCompare(b.source.name),
  )) {
    if (!table || !split) continue;
    for (const { value } of kindValues(table, split.column))
      if (split.choices.some((c) => c.value === value && c.kind === "left_out"))
        groups.set(value, [...(groups.get(value) ?? []), source.name]);
  }
  return [...groups].map(([label, sources]) => ({ label, sources }));
}

/** Where an arrow key goes from a column's head. It stops at the ends. */
export function headMove(key: string, at: number, count: number) {
  if (key !== "ArrowLeft" && key !== "ArrowRight") return null;
  return Math.max(0, Math.min(count - 1, at + (key === "ArrowLeft" ? -1 : 1)));
}

type KeyPress = Record<"metaKey" | "ctrlKey" | "altKey", boolean> & {
  key: string;
};

/** A letter that would pick an answer in a closed list by its first words. */
export const typesAhead = (press: KeyPress): boolean =>
  press.key.length === 1 &&
  press.key !== " " &&
  !press.metaKey &&
  !press.ctrlKey &&
  !press.altKey;

/** `C` confirms the open question, but not from a field, which may take the letter. */
export const confirmsByKey = (
  press: KeyPress & { shiftKey: boolean; repeat: boolean },
  inField: boolean,
): boolean =>
  typesAhead(press) &&
  press.key.toLowerCase() === "c" &&
  !press.shiftKey &&
  !press.repeat &&
  !inField;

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
