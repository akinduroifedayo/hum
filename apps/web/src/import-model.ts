import { t } from "@hum/i18n/web";
import {
  type ColumnRule,
  companyMapping,
  IMPORT_HEADER_ROWS,
  type ImportBinChoice,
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
  importDate,
  importFields,
  importKinds,
  importTable,
  joinChoices,
  type MatchChoices,
  type PlacementTarget,
  type SavedMatches,
  sameHeaders,
  splitRows,
  suggestedHeader,
} from "@hum/session";
import { importReason } from "./import-copy.ts";
import { overviewCsv } from "./reports/overview/overview-file.ts";

/** What a column's `Select` shows: a Hum field, the old number, left out, or nothing yet. */
export type ColumnChoice = ImportField | "source_id" | "left_out" | "";

/** The Admin's answers about one file. Nothing is answered for them. */
export interface Matching {
  rules?: ColumnRule[];
  /** Answers about values for a field the column doesn't have now, for when it does again. */
  shelf?: { field: ImportField; rule: ColumnRule }[];
  kind: ImportKind;
  columns: readonly (ImportField | "left_out" | "")[];
  /** The column that identifies each record, null for "None of these", undefined until answered. */
  identify: number | null | undefined;
  /** The unit of parts whose row gives none, null to leave them out. */
  stock_unit?: string | null;
}

export const startMatching = (
  table: ImportTable,
  kind: ImportKind,
): Matching => ({
  kind,
  columns: table.headers.map(() => ""),
  identify: undefined,
});

const fills = (
  choice: Matching["columns"][number] | undefined,
): choice is ImportField =>
  choice !== undefined && choice !== "" && choice !== "left_out";

/** A column that only identifies reads as the old number, not as left out. */
export function choiceOf(matching: Matching, index: number): ColumnChoice {
  const choice = matching.columns[index] ?? "";
  return matching.identify === index && !fills(choice) ? "source_id" : choice;
}

/** The answers about values once a column's field changes. The old field's wait on the shelf. */
function rulesFor(
  { columns, rules = [], shelf = [] }: Matching,
  index: number,
  choice: ColumnChoice,
): Pick<Matching, "rules" | "shelf"> {
  const field = columns[index];
  if (field === choice) return {};
  const rule = rules.find(({ column }) => column === index);
  const waiting = shelf.filter(
    (s) => s.rule.column !== index || s.field !== field,
  );
  if (rule && fills(field)) waiting.push({ field, rule });
  const back = waiting.find(
    (s) => s.rule.column === index && s.field === choice,
  );
  if (!rule && !back) return {};
  return {
    rules: [
      ...rules.filter(({ column }) => column !== index),
      ...(back ? [back.rule] : []),
    ],
    shelf: waiting,
  };
}

/** An answer in a column's head, in place of the one it had. */
export function chooseColumn(
  matching: Matching,
  index: number,
  choice: ColumnChoice,
): Matching {
  const kept = rulesFor(matching, index, choice);
  if (choice === "source_id")
    return chooseIdentifier(
      { ...matching, ...kept, columns: matching.columns.with(index, "") },
      index,
    );
  const columns = matching.columns.with(index, choice);
  const was = choiceOf(matching, index);
  return {
    ...matching,
    ...kept,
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

/** The preview can show unresolved values once all columns are placed. */
export function mappingOf(matching: Matching): ImportMapping | null {
  const { kind, identify } = matching;
  if (identify === undefined || decisionsLeft(matching) > 0) return null;
  if (!matching.columns.includes("name")) return null;
  return {
    kind,
    identify,
    ...(matching.rules?.length && { rules: matching.rules }),
    ...(matching.stock_unit !== undefined && {
      stock_unit: matching.stock_unit,
    }),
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

/** Where a question starts so its column stays in sight: on its right, else its left, or null for neither. */
export function questionStart(
  column: Span,
  view: Span,
  width: number,
  gap = 8,
): number | null {
  if (column.right + gap + width <= view.right)
    return column.right + gap - view.left;
  if (column.left - gap - width >= view.left)
    return column.left - gap - width - view.left;
  return null;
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
  columnTab?: ImportKind;
  split?: ImportSplit;
  /** Every place the Admin chose. `placementsOf` says which of them hold now. */
  placements?: ImportPlacement[];
  bins?: ImportBinChoice[];
  source: ImportSource;
  upload: ImportUpload;
  table: ImportTable | null;
  matches: Matching[];
  /** The saved set it uses, null for none, undefined until the Admin says which of several. */
  saved?: SavedMatches | null;
  /** What the Admin had with each other set, and with none, for when they go back to it. */
  kept?: Record<string, Pick<Draft, "columnTab" | "split" | "matches">>;
}

export function draftOf(
  item: OpenFiles["items"][number],
  header = suggestedHeader(item.source.rows),
  sets: readonly SavedMatches[] = [],
): Draft {
  const table = header === null ? null : importTable(item.source.rows, header);
  const draft = {
    source: item.source,
    upload: item.upload,
    table: table && !("problem" in table) ? table : null,
    matches: [],
    saved: undefined,
    kept: undefined,
  };
  return draft.table ? startFrom(draft, sets) : draft;
}

/** What the server is sent. It carries only the placements that hold. */
export function requestOf(
  drafts: Draft[],
  faults?: PlaceFaults,
): ImportSet | null {
  const uploads = new Map<ImportUpload, ImportSet["files"][number]>();
  const { standing } = placementsOf(drafts, faults);
  for (const draft of drafts) {
    const { table, upload, source, matches, split, bins } = draft;
    const placements = standing.get(draft);
    if (!table || (!matches.length && !split)) return null;
    if (split) {
      const groups = splitGroups(draft);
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
      ...(split ? { split: splitFor(table, split) } : {}),
      ...(placements?.length ? { placements } : {}),
      ...(bins?.length ? { bins } : {}),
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

/** Something still to decide in a file. `values` counts a column's own answers left. */
export interface SourceQuestion {
  kind: ImportKind;
  target: number | "identify" | "bin" | "unit";
  values?: number;
}

export const questionCount = (questions: readonly SourceQuestion[]) =>
  questions.reduce((sum, { values = 1 }) => sum + values, 0);

export function sourceQuestions(draft: Draft): SourceQuestion[] {
  const { matches, split } = draft;
  const columnTab =
    draft.columnTab ??
    importKinds.find((k) => matches.some((m) => m.kind === k));
  if (split && !splitGroups(draft))
    return columnTab ? [{ kind: columnTab, target: split.column }] : [];
  const shared = split ? [] : sharedColumnDecisions(draft);
  return matches.flatMap((m) => {
    const columns = split
      ? undecidedColumns(m)
      : m.kind === columnTab
        ? shared
        : [];
    const table = kindTable(draft, m.kind);
    return [
      ...[...identifyingColumnDecision(m), ...columns].map((target) => ({
        kind: m.kind,
        target,
      })),
      ...Array.from(
        table ? valueDecisions(m, table) : [],
        ([target, values]) => ({ kind: m.kind, target, values }),
      ),
    ];
  });
}

/** What only a check can ask: bins and stock units that parts in the files don't name. */
export function stockQuestions(
  drafts: readonly Draft[],
  preview: ImportPreview | null,
): (SourceQuestion & { d: Draft })[] {
  const ask = (
    target: "bin" | "unit",
    source: string | undefined,
    values: number,
  ) => {
    const d = drafts.find((d) => d.source.name === source);
    return d ? [{ d, kind: "part" as const, target, values }] : [];
  };
  const waiting = preview?.parts?.places.filter((p) => !p.target) ?? [];
  const unitless = preview?.outcomes.find(
    (o) => o.reason?.code === "unit_missing",
  );
  return [
    ...ask("unit", unitless?.origins?.[0]?.source, 1),
    ...ask("bin", waiting[0]?.source, waiting.length),
  ];
}

/** The one unit goes to every file's parts. */
export const chooseUnit = (drafts: Draft[], stock_unit: string | null) =>
  drafts.map((d) => ({
    ...d,
    matches: d.matches.map((m) =>
      m.kind === "part" ? { ...m, stock_unit } : m,
    ),
  }));

/** The unit chosen for parts that give none, when every file has the same. */
export function chosenUnit(drafts: readonly Draft[]) {
  const units = new Set(
    drafts.flatMap((d) =>
      d.matches.flatMap((m) => (m.kind === "part" ? [m.stock_unit] : [])),
    ),
  );
  return units.size === 1 ? [...units][0] : undefined;
}

/** Each choice goes with the file that first has its words. */
export const chooseBins = (
  drafts: Draft[],
  answers: readonly (ImportBinChoice & { source: string })[],
) =>
  drafts.map((d) => ({
    ...d,
    bins: answers.flatMap(({ source, ...choice }) =>
      source === d.source.name ? [choice] : [],
    ),
  }));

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
  const { table } = d;
  const groups = splitGroups(d);
  return table && groups ? { ...table, rows: groups.get(kind) ?? [] } : table;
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

/** What the last check found: a location that isn't coming in, or isn't in Hum any more. */
export interface PlaceFaults {
  rows: ReadonlySet<string>;
  /** Hum's own locations, where the check listed them. */
  ids: ReadonlySet<string> | null;
}

const rowKey = ({ source, row }: ImportOrigin) => JSON.stringify([source, row]);

export const placeFaults = (preview: ImportPreview): PlaceFaults => ({
  rows: new Set(
    preview.outcomes
      .filter(
        (o) =>
          o.kind === "location" && ["error", "left_out"].includes(o.result),
      )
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
 * passes over one on an asset with a place of its own. Those are set aside,
 * never sent. They stay with the draft, so they hold again if what they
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
export const matchingLayouts = (
  sets: readonly SavedMatches[],
  table: ImportTable | null,
) => sets.filter(({ headers }) => table && sameHeaders(headers, table.headers));

export function reuseMapping(mapping: ImportMapping): Matching {
  return {
    ...mapping,
    columns: mapping.columns.map((field) => field ?? "left_out"),
  };
}

export type MatchLoad = SavedMatches[] | "loading" | "failed";

/** A set someone else changed is another set, so what was made on the old one isn't laid over it. */
export const keptAs = (saved: SavedMatches | null) =>
  saved ? `${saved.id} ${saved.version}` : "none";

/** Answers a file from a saved set, or with none. What the Admin had with either comes back with it. */
export function applySet(draft: Draft, saved: SavedMatches | null): Draft {
  const { columnTab, split, matches: had } = draft;
  const kept = {
    ...draft.kept,
    ...(draft.saved !== undefined &&
      had.length > 0 && {
        [keptAs(draft.saved)]: { columnTab, split, matches: had },
      }),
  };
  const own = kept[keptAs(saved)];
  if (own) return { ...draft, ...own, saved, kept, bins: undefined };
  const next: Draft = {
    ...draft,
    saved,
    kept,
    columnTab: undefined,
    bins: undefined,
    split: saved?.split,
    matches: [],
  };
  const matches = (saved?.mappings ?? []).map(reuseMapping);
  const groups = splitGroups(next);
  // A kind this file has no rows of asks nothing here.
  return {
    ...next,
    matches: groups ? matches.filter((m) => groups.has(m.kind)) : matches,
  };
}

/** One set that fits is used, and none leaves nothing to choose. Two or more wait for the Admin. */
function startFrom(draft: Draft, sets: readonly SavedMatches[]): Draft {
  const [first, second] = matchingLayouts(sets, draft.table);
  return second ? draft : applySet(draft, first ?? null);
}

/** The kind column's choices for the values this file holds. */
const splitFor = (table: ImportTable, { column, choices }: ImportSplit) => {
  const held = new Set(kindValues(table, column).map(({ value }) => value));
  return { column, choices: choices.filter(({ value }) => held.has(value)) };
};

/** Each kind's rows, once every value of the kind column has a choice. */
export const splitGroups = ({ table, split }: Draft) =>
  table && split ? splitRows(table, splitFor(table, split)) : null;

function choicesOf({
  table,
  split,
  matches,
}: Draft): (MatchChoices & { mappings: ImportMapping[] }) | null {
  const mappings = matches.map(mappingOf);
  if (!table || !mappings.length || !mappings.every((m) => m !== null))
    return null;
  return {
    headers: table.headers,
    mappings: mappings.map(companyMapping),
    ...(split ? { split: splitFor(table, split) } : {}),
  };
}

/** Whether the set already says all of this. It may know more than one file holds. */
export function sameChoices(saved: MatchChoices, now: MatchChoices): boolean {
  if (saved.split?.column !== now.split?.column) return false;
  if (!now.split && saved.mappings.length !== now.mappings.length) return false;
  const kinds = new Map(
    saved.split?.choices.map(({ value, kind }) => [value, kind]),
  );
  return (
    (now.split?.choices ?? []).every((c) => kinds.get(c.value) === c.kind) &&
    now.mappings.every((mapping) =>
      saved.mappings.some((m) => sameMapping(m, mapping)),
    )
  );
}

/** One layout the import can save: its files, and the set it can update. */
export interface SaveOffer {
  sources: string[];
  saved: SavedMatches | null;
  update?: boolean;
}

/** What is worth saving, with files of one layout and the same choices together. */
export function saveOffers(
  drafts: readonly Draft[],
  latest: Record<string, SavedMatches | null> = {},
  updates: Record<string, string | null> = {},
): SaveOffer[] {
  const groups: (SaveOffer & { choices: MatchChoices })[] = [];
  for (const draft of drafts) {
    const choices = choicesOf(draft);
    // Compare with the current target without moving hand answers to a
    // different revision (or None if the set was deleted).
    const saved =
      draft.saved && draft.saved.id in latest
        ? (latest[draft.saved.id] ?? null)
        : (draft.saved ?? null);
    if (!choices || (saved && sameChoices(saved, choices))) continue;
    let joined: MatchChoices | null = null;
    const group = groups.find((g) => {
      joined =
        keptAs(g.saved) === keptAs(saved)
          ? joinChoices(g.choices, choices)
          : null;
      return joined;
    });
    if (group && joined) {
      group.choices = joined;
      group.sources.push(draft.source.name);
    } else groups.push({ sources: [draft.source.name], saved, choices });
  }
  // Normally the first offer updates. After a conflict every differing
  // group can opt in, but only the chosen source can update this revision.
  const seen = new Set<string>();
  return groups.map(({ sources, saved }) => {
    if (!saved) return { sources, saved };
    const selected = updates[keptAs(saved)];
    if (selected === null || (selected === undefined && saved.id in latest))
      return { sources, saved, update: false };
    const update =
      selected === undefined ? !seen.has(saved.id) : sources.includes(selected);
    seen.add(saved.id);
    return { sources, saved: update ? saved : null, update };
  });
}

export function sameMapping(a: ImportMapping, b: ImportMapping) {
  if (
    a.kind !== b.kind ||
    a.identify !== b.identify ||
    a.stock_unit !== b.stock_unit ||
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
