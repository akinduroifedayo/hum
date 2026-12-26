import { t } from "@hum/i18n/web";
import {
  type ColumnRule,
  companyMapping,
  IMPORT_HEADER_ROWS,
  type ImportBinChoice,
  type ImportChoiceField,
  type ImportField,
  type ImportKind,
  type ImportMapping,
  type ImportMeterKind,
  type ImportOrigin,
  type ImportOutcome,
  type ImportPeopleChoice,
  type ImportPlacement,
  type ImportPreview,
  type ImportResult,
  type ImportSet,
  type ImportSource,
  type ImportSplit,
  type ImportTable,
  type ImportUpload,
  importChoices,
  importColumnFacts,
  importDate,
  importFields,
  importKinds,
  importNameField,
  importTable,
  isChoiceField,
  isDateField,
  isSafetyField,
  joinChoices,
  MAX_IMPORT_ROWS,
  type MatchChoices,
  type PlacementTarget,
  type SavedMatches,
  sameHeaders,
  savesNobody,
  splitRows,
  suggestedHeader,
} from "@hum/session";
import {
  importChoiceName,
  importFieldName,
  importReason,
} from "./import-copy.ts";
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
  /** The unit of parts whose row gives none, null to leave them out. */
  stock_unit?: string | null;
  /** What meters whose row doesn't say count, null to leave them out. */
  meter_kind?: ImportMeterKind | null;
}

export const startMatching = (
  table: ImportTable,
  kind: ImportKind,
): Matching => ({
  kind,
  columns: table.headers.map(() => ""),
  // People go by email or name, so no column of numbers identifies them.
  identify: kind === "person" ? null : undefined,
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
  const kept = matching.rules && {
    rules: matching.rules.filter((rule) => rule.column !== index),
  };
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
  if (!matching.columns.includes(importNameField[kind])) return null;
  return {
    kind,
    identify,
    ...(matching.rules?.length && { rules: matching.rules }),
    ...(matching.stock_unit !== undefined && {
      stock_unit: matching.stock_unit,
    }),
    ...(matching.meter_kind !== undefined && {
      meter_kind: matching.meter_kind,
    }),
    columns: matching.columns.map((choice) =>
      choice === "" || choice === "left_out" ? null : choice,
    ),
  };
}

/** The field a decided kind still can't do without, in words. */
export function missingField(drafts: readonly Draft[]) {
  for (const { matches } of drafts)
    for (const { kind, columns } of matches)
      if (!columns.includes(importNameField[kind]))
        return t("web.import.needsField", {
          kind: t(`web.import.kind.${kind}`),
          field: importFieldName(importNameField[kind], kind),
        });
  return null;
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

const isHumWord = (field: ImportChoiceField, value: string) =>
  importChoices[field].some((choice) => choice === value);

/** A cell as the file has it, and what Hum saves where that reads differently. */
export function cellText(
  line: SheetLine,
  matching: Matching,
  column: number,
): { file: string; hum: string | null; noMatch?: true } {
  const cell = line.cells[column] ?? "";
  const field = matching.columns[column];
  if (isSafetyField(field)) return { file: cell, hum: null };
  const file = cell.trim();
  const { outcome } = line;
  const rule = matching.rules?.find((r) => r.column === column);
  const mapped =
    rule && "matches" in rule
      ? rule.matches.find((m) => m.from === file)?.to
      : isDateField(field)
        ? importDate(file, rule && "order" in rule ? rule.order : null).iso
        : isChoiceField(field) && !isHumWord(field, file)
          ? undefined
          : null;
  if (file && (mapped === undefined || (isDateField(field) && !mapped)))
    return { file, hum: null, noMatch: true };
  const hum =
    outcome?.result !== "new"
      ? null
      : field === "parent" || field === "asset"
        ? outcome.parent
        : field === "location"
          ? outcome.location
          : mapped && isChoiceField(field)
            ? importChoiceName(field, mapped)
            : (mapped ?? null);
  return { file, hum: hum !== file ? hum : null };
}

/**
 * The error rows as a CSV: each row's number, why it can't come in, then its
 * own cells. Safety text goes back untouched, so a corrected file imports what
 * the first one held.
 */
export function errorRows(
  kind: ImportKind,
  headers: readonly string[],
  errors: readonly {
    outcome: ImportOutcome;
    cells: readonly (readonly string[])[];
  }[],
  sources?: readonly {
    name: string;
    headers: string[];
    mapping?: Pick<ImportMapping, "columns"> | null;
  }[],
): string {
  const sourced = errors.some((e) => e.outcome.origins);
  const bySource = new Map(sources?.map((s) => [s.name, s.headers]));
  const safety = new Set(
    sources?.flatMap(({ name, mapping }) =>
      (mapping?.columns ?? []).flatMap((field, column) =>
        isSafetyField(field) ? [`${column} ${name}`] : [],
      ),
    ),
  );
  const exact = new Set<string>();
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
      const own = cells[i] ?? [];
      const lead = [
        ...(sourced ? [source, t(`web.import.kind.${recordKind}`)] : []),
        String(row),
        why,
      ];
      own.forEach((_, column) => {
        if (safety.has(`${column} ${source}`))
          exact.add(`${rows.length} ${lead.length + column}`);
      });
      rows.push([...lead, ...own]);
    });
  }
  return overviewCsv(rows, (row, column) => exact.has(`${row} ${column}`));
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
  bins?: ImportBinChoice[];
  /** On the first file that holds people, for the people of every file. */
  people?: ImportPeopleChoice;
  source: ImportSource;
  upload: ImportUpload;
  table: ImportTable | null;
  matches: Matching[];
  /** The saved set it uses, null for none, undefined until the Admin says which of several. */
  saved?: SavedMatches | null;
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
  };
  return draft.table ? startFrom(draft, sets) : draft;
}

export function requestOf(drafts: Draft[]): ImportSet | null {
  const uploads = new Map<ImportUpload, ImportSet["files"][number]>();
  for (const draft of drafts) {
    const { table, upload, source, matches, split } = draft;
    const { placements, bins, people } = draft;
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
      ...(people ? { people } : {}),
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

/** The columns that no kind in their file brings in, for the person to see before the import. */
export const columnsLeftOut = (
  drafts: readonly Draft[],
): { draft: Draft; column: number }[] =>
  drafts.flatMap((draft) =>
    (draft.table?.headers ?? []).flatMap((_, column) =>
      draft.matches.length > 0 &&
      draft.split?.column !== column &&
      draft.matches.every((m) => choiceOf(m, column) === "left_out")
        ? [{ draft, column }]
        : [],
    ),
  );

/** Something still to decide in a file. `values` counts a column's own answers left. */
export interface SourceQuestion {
  kind: ImportKind;
  target: number | "identify" | "bin" | "unit" | "people" | "meter_kind";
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

/** What only a check can ask: the bins, stock units and meter kinds the files don't name. */
export function stockQuestions(
  drafts: readonly Draft[],
  preview: ImportPreview | null,
): (SourceQuestion & { d: Draft })[] {
  const ask = (
    target: "bin" | "unit" | "meter_kind",
    source: string | undefined,
    values: number,
  ) => {
    const d = drafts.find((d) => d.source.name === source);
    const kind: ImportKind = target === "meter_kind" ? "meter" : "part";
    return d ? [{ d, kind, target, values }] : [];
  };
  const waiting = preview?.parts?.places.filter((p) => !p.target) ?? [];
  const unitless = preview?.outcomes.find(
    (o) => o.reason?.code === "unit_missing",
  );
  const kindless = preview?.outcomes.find(
    ({ kind, reason }) =>
      kind === "meter" &&
      reason?.code === "blank" &&
      reason.field === "meter_kind",
  );
  return [
    ...ask("unit", unitless?.origins?.[0]?.source, 1),
    ...ask("bin", waiting[0]?.source, waiting.length),
    ...ask("meter_kind", kindless?.origins?.[0]?.source, 1),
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

/** What meters count, for every file's meters that don't say. */
export const chooseMeterKind = (
  drafts: Draft[],
  meter_kind: ImportMeterKind | null,
) =>
  drafts.map((d) => ({
    ...d,
    matches: d.matches.map((m) =>
      m.kind === "meter" ? { ...m, meter_kind } : m,
    ),
  }));

/** The answer for meters that don't say, when every file has the same. */
export function chosenMeterKind(drafts: readonly Draft[]) {
  const kinds = new Set(
    drafts.flatMap((d) =>
      d.matches.flatMap((m) => (m.kind === "meter" ? [m.meter_kind] : [])),
    ),
  );
  return kinds.size === 1 ? [...kinds][0] : undefined;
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

/** Answers a file from a saved set, or clears its answers for `None`. */
export function applySet(draft: Draft, saved: SavedMatches | null): Draft {
  const next: Draft = {
    ...draft,
    saved,
    columnTab: undefined,
    placements: undefined,
    bins: undefined,
    people: undefined,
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
  const choices = {
    headers: table.headers,
    mappings: mappings.map(companyMapping),
    ...(split ? { split: splitFor(table, split) } : {}),
  };
  return savesNobody(choices) ? choices : null;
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
}

/** What is worth saving, with files of one layout and the same choices together. */
export function saveOffers(drafts: readonly Draft[]): SaveOffer[] {
  const groups: (SaveOffer & { choices: MatchChoices })[] = [];
  for (const draft of drafts) {
    const choices = choicesOf(draft);
    const saved = draft.saved ?? null;
    if (!choices || (saved && sameChoices(saved, choices))) continue;
    let joined: MatchChoices | null = null;
    const group = groups.find((g) => {
      joined = g.saved === saved ? joinChoices(g.choices, choices) : null;
      return joined;
    });
    if (group && joined) {
      group.choices = joined;
      group.sources.push(draft.source.name);
    } else groups.push({ sources: [draft.source.name], saved, choices });
  }
  // One set can take one layout's changes, so the next is offered as new.
  return groups.map(({ sources, saved }, at) => ({
    sources,
    saved: groups.slice(0, at).some((g) => g.saved === saved) ? null : saved,
  }));
}

export function sameMapping(a: ImportMapping, b: ImportMapping) {
  if (
    a.kind !== b.kind ||
    a.identify !== b.identify ||
    a.stock_unit !== b.stock_unit ||
    a.meter_kind !== b.meter_kind ||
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
    if (isDateField(field)) {
      if (
        !(rule && "order" in rule && rule.order) &&
        table.rows.some(
          ({ cells }) => importDate(cells[column]?.trim() ?? "").day,
        )
      )
        pending.set(column, 1);
    } else if ((rule && "matches" in rule) || isChoiceField(field)) {
      const known = new Set<string>(
        rule && "matches" in rule
          ? rule.matches.map((match) => match.from)
          : isChoiceField(field)
            ? importChoices[field]
            : [],
      );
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
