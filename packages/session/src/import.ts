import type { ImportFileProblem, ImportTable } from "./import-csv.ts";
import type { ColumnRule } from "./import-values.ts";
import {
  amount,
  bool,
  isObject,
  isUuid,
  list,
  object,
  str,
  strOrNull,
  unreadable,
} from "./parse.ts";

export const importDependencies = {
  location: [],
  asset: ["location"],
} as const;
export type ImportKind = keyof typeof importDependencies;
export const importKinds = Object.keys(importDependencies) as ImportKind[];
export interface ImportOrigin {
  source: string;
  row: number;
}
export interface ImportUpload {
  file_name: string;
  file: string;
}
export type KindChoice = ImportKind | "left_out";
export interface ImportSplit {
  column: number;
  choices: readonly { value: string; kind: KindChoice }[];
}
export type PlacementTarget = ImportOrigin | { id: string } | "left_out";
export interface ImportPlacement {
  row: number;
  target: PlacementTarget;
}
interface SourceChoices {
  split?: ImportSplit;
  placements?: ImportPlacement[];
  /**
   * Which source the file is from, when the Admin says so: the id of an
   * earlier import from the same one, or null for a source of its own. Left
   * out, Hum goes by the file's columns, and refuses one they don't tie to
   * a single source once the kind has come in before. An import of several
   * sources, or of files whose columns don't tie, names the ones whose columns
   * the file has, and is refused as `source_unclear` where they don't tell.
   */
  continues?: string | null;
  /**
   * The column the Admin says holds the same IDs as the import `continues`
   * names, under a new heading: the answer to `identifier_unconfirmed`, and to
   * nothing else. It only goes with an import's id, never with null. It counts
   * for a mapping while it equals its `identify`; send none once that,
   * `continues`, the header row or the file changes.
   */
  confirmed_id_column?: number;
}
export interface ImportSelection extends SourceChoices {
  sheet: string | null;
  header_row: number;
  mappings: ImportMapping[];
}
export interface ImportSet {
  files: (ImportUpload & { sources: ImportSelection[] })[];
}
export interface ImportSourceInfo extends SourceChoices {
  name: string;
  header_row: number;
  headers: string[];
  mapping: ImportMapping | null;
  /**
   * The first import of the source Hum took this file to be from, null when it
   * was this one. Not there in an import from before Hum kept it. Files of one
   * import can be from several sources.
   */
  first_import?: string | null;
  /**
   * The file of that first import whose old numbers its own go with. Two old
   * systems can come in together for the first time, so a number is only sure
   * among files whose columns tie. Null where that import kept none.
   */
  first_file?: string | null;
  /** The kinds its links named by old number, which ties it to their source. */
  links_by_number?: ImportKind[];
}

/** A workbook contributes one source name per sheet, repeated for each mapped kind. */
export function importFileNames(batch: {
  file_name: string;
  sources?: readonly ImportSourceInfo[] | null;
}): string[] {
  if (!batch.sources?.length) return [batch.file_name];
  return [
    ...new Set(
      batch.sources.map(
        ({ name }) => /^(.+?\.xlsx) › /i.exec(name)?.[1] ?? name,
      ),
    ),
  ];
}

export const importFields = {
  location: ["name", "parent"],
  asset: [
    "name",
    "parent",
    "location",
    "serial_number",
    "make",
    "model",
    "installed_on",
  ],
} as const satisfies Record<ImportKind, readonly string[]>;

export type ImportField = (typeof importFields)[ImportKind][number];

/** What the Admin decided about a file. Columns go by position, since names can be empty or repeat. */
export interface ImportMapping {
  kind: ImportKind;
  /** One for each column of the file: the Hum field it fills, or null when it is left out. */
  columns: (ImportField | null)[];
  /** The column that identifies each record, or null for "None of these". */
  identify: number | null;
  rules?: ColumnRule[];
}

/** A record as a reason names it: its old number, its Hum code, or its row when it has neither. */
export type ImportRef =
  | { by: "source" | "code"; value: string }
  | { by: "row"; value: number; source?: string };

export type ImportLink = "parent" | "location";

export interface ImportDifference {
  field: ImportField;
  hum: string | null;
  file: string | null;
}

/** What made the last edit to a record since it came in (Import rule 15). */
export const importEditors = [
  "person",
  "proposal",
  "agent",
  "integration",
  "automation_rule",
  "sensor_feed",
  "hum",
] as const;
export type ImportEditor = (typeof importEditors)[number];

export interface ImportEdit {
  by: ImportEditor;
  /** The name they had then. Null for a system actor. */
  name: string | null;
  at: string;
}

/** Why a record can't come in, why Hum's own values stay, or what a refresh changes. */
export type ImportReason =
  /** A value names the choice in its column that left the record out. */
  | { code: "left_out"; value?: string }
  | { code: "source_id_missing" }
  /** Rows with one old number that don't say the same. */
  | { code: "rows_differ"; rows: number[]; origins?: ImportOrigin[] }
  /** Two records already in Hum came from this old number. */
  | { code: "source_id_ambiguous"; matches: ImportRef[] }
  | { code: "extra_cells" }
  | { code: "name_missing" }
  | { code: "too_long"; field: ImportField | "source_id" }
  | { code: "unplaced"; value: string }
  | { code: "bad_date"; value: string }
  | { code: "location_missing" }
  | { code: "unknown"; field: ImportLink; value: string }
  | {
      code: "ambiguous";
      field: ImportLink;
      value: string;
      matches: ImportRef[];
    }
  | {
      code: "parent_error";
      value: string;
      parent: ImportRef;
      /** The parent's name, when it isn't coming in because the Admin left it out. */
      left_out?: string;
    }
  | { code: "parent_loop"; value: string }
  | { code: "parent_retired"; value: string }
  | { code: "parent_elsewhere"; value: string }
  /** An undone import left it in Hum under this code, out of everyday lists. */
  | { code: "kept_undone"; value: string }
  /** Already in Hum with other values, which stay. Only in reports from before refreshes. */
  | { code: "differs"; differences: ImportDifference[] }
  /** Nobody changed it in Hum since it came in. `revived` is one an undone import had kept. */
  | { code: "refreshed"; revived: boolean; differences: ImportDifference[] }
  /** Edited in Hum since it came in, so all of it stays. No differences when Hum and the file agree. */
  | ({ code: "edited"; differences: ImportDifference[] } & ImportEdit)
  /**
   * The old number is one from `batch`, and `value` is that record's code, but
   * nothing says the file is from the same source: `continues` does.
   */
  | { code: "source_unconfirmed"; value: string; batch: ImportBatchName }
  /** The asset under this code sits under it and stays where it is. */
  | { code: "child_elsewhere"; value: string };

export const importResults = [
  "new",
  "refreshed",
  "no_change",
  "skipped",
  "left_out",
  "error",
] as const;
export type ImportResult = (typeof importResults)[number];

/** One record of the file and what an import does with it. */
export interface ImportOutcome {
  kind?: ImportKind;
  origins?: ImportOrigin[];
  /** The spreadsheet rows that describe it. */
  rows: number[];
  source_id: string | null;
  name: string;
  result: ImportResult;
  reason: ImportReason | null;
  /** The name of the parent and location it goes under, where Hum found them. */
  parent: string | null;
  location: string | null;
}

export type ImportCounts = Record<ImportResult, number>;

/** A record of the files' source that they don't hold. It stays as it is, and is in no count. */
export interface ImportMissing {
  kind: ImportKind;
  id: string;
  code: string;
  name: string;
  source_id: string;
  /** An undone import kept it, out of everyday lists. */
  hidden: boolean;
}

/** `POST /api/sites/:siteId/imports/preview`: what an import would do. Nothing is saved. */
export interface ImportPreview {
  locations?: { id: string; name: string; code: string }[];
  outcomes: ImportOutcome[];
  counts: ImportCounts;
  missing: ImportMissing[];
  /** Names exactly this plan. The import runs only if it still holds. */
  digest: string;
}

/** Why a mapped file as a whole is refused. */
export type ImportRefusal = {
  source?: string;
  kind?: ImportKind;
} & (
  | { error: "needs_identifying_column" }
  /** A file with these columns, or the source it is said to continue, came in with no identifying column. */
  | { error: "imported_without_ids"; batch: number }
  /**
   * An import of its source used another identifying column: the one at
   * `column` in this file, or one it called `heading` that isn't here.
   */
  | { error: "identified_by_other_column"; batch: number; column: number }
  | {
      error: "identified_by_other_column";
      batch: number;
      column: null;
      heading: string;
    }
  /**
   * Its columns don't tie it to one source, or to one export of it. These
   * imports are one of each it could be: `continues` names one, or null for a
   * source of its own. Exports that only came in together share an import.
   */
  | { error: "source_unclear"; batches: ImportBatchName[] }
  /**
   * The import it is said to continue has none of its old numbers. Under a
   * new ID heading, only files of that source with the same ID column count.
   */
  | { error: "no_shared_ids"; batch: number }
  /**
   * No file of the source it continues had its identifying column, which was
   * `heading` then, and that source never gave the number `value`: a new
   * record, or a number of another sort. `confirmed_id_column` says the
   * column still holds the source's IDs.
   */
  | {
      error: "identifier_unconfirmed";
      batch: number;
      heading: string;
      value: string;
    }
);

export type ImportError =
  | { error: "bad_request" }
  | { error: "not_found" }
  | { error: "role_refused" }
  | ({ error: "file"; source?: string } & ImportFileProblem)
  | ImportRefusal
  /** The site changed since the preview, so this is the new one. Nothing was saved. */
  | { error: "preview_changed"; preview: ImportPreview }
  | { error: "nothing_new" }
  /** The name for these saved matches is used, or the set to update is gone. Nothing was saved. */
  | { error: "matches_taken"; name?: string }
  /** The batch id already names another import. */
  | { error: "id_taken" }
  /** The undo isn't what the person confirmed any more. Nothing was changed. */
  | { error: "undo_changed"; undo: ImportUndo };

/** One line of the site's past imports. */
export interface ImportBatch {
  sources?: ImportSourceInfo[];
  id: string;
  /** Counts up from 1 at each site, as in "Import 3". */
  number: number;
  kind: ImportKind;
  file_name: string;
  created_at: string;
  created_by: string;
  counts: ImportCounts;
  undone: { at: string; by: string } | null;
}

export interface ImportBatchOutcome extends ImportOutcome {
  /** The record in Hum, for one that came in or already was there. */
  record_id: string | null;
  code: string | null;
  /** The file's own cells, one list for each row, kept for a record in error. */
  cells: string[][] | null;
}

/** What a preview and an import both send. */
export interface ImportRequest {
  file_name: string;
  /** The file's bytes in base64. */
  file: string;
  mapping: ImportMapping;
}

/** `POST /api/sites/:siteId/imports`: runs the import the preview named. */
export interface RunImportRequest extends ImportRequest {
  /** Made on the client, so an import sent twice runs once. */
  id: string;
  digest: string;
}

/** `GET /api/sites/:siteId/imports/:id`, and the answer to an import: the report. */
export interface ImportReport extends ImportBatch {
  headers: string[];
  outcomes: ImportBatchOutcome[];
  missing: ImportMissing[];
  /** What its undo left at the site, out of everyday lists. */
  kept: ImportKept[];
  /** Once undone, what became of the records it refreshed. Absent when it refreshed none. */
  refreshes?: ImportRefreshesUndone;
  /** Known to predate the last restore. Older servers omit this. */
  before_restore?: boolean;
  /** The newest import still in Hum, when it isn't this one: that one is undone first. */
  undo_first: ImportBatchName | null;
}

export type ImportBatchName = Pick<ImportBatch, "id" | "number">;

/** A Retired asset, or a record of the same import that a kept one links to. */
export const importKeptReasons = ["retired", "linked"] as const;
export type ImportKeptReason = (typeof importKeptReasons)[number];

export interface ImportKept {
  /** The place the same undo kept with this asset. */
  location?: string;
  id: string;
  code: string;
  name: string;
  reason: ImportKeptReason;
}

/** What undoing a refresh does with the records it refreshed (Import rule 16). */
export interface ImportRefreshesUndone {
  /** How many go back to what they were. */
  restored: number;
  /** Changed in Hum after the refresh, so left alone. */
  edited: ImportLeftAlone[];
}

export interface ImportLeftAlone {
  kind: ImportKind;
  id: string;
  code: string;
  name: string;
}

/** What can be made on an imported record later, and so stop its undo. */
export const importDependentKinds = [
  "work_order",
  "pm",
  "asset",
  "location",
  "request",
  "equipment_flag",
  "document",
  "meter",
  "asset_downtime",
  "comment",
  "asset_part",
  "part_movement",
  "pm_ai_draft",
  "agent_proposal",
  "approval_rule",
] as const;
export type ImportDependentKind = (typeof importDependentKinds)[number];

export interface ImportDependents {
  kind: ImportDependentKind;
  count: number;
  /** How many of the import's records they depend on. */
  on: number;
  /** The first of them, up to `MAX_IMPORT_DEPENDENTS`. One without a name of its own goes by the record it is on. */
  records: ImportDependent[];
}

export interface ImportDependent {
  id: string;
  code: string | null;
  name: string;
  /** Only on a record that an undone import kept, out of everyday lists. */
  kept?: ImportKeptReason;
}

export const MAX_IMPORT_DEPENDENTS = 100;

/** `GET /api/sites/:siteId/imports/:id/undo`: what undoing it now would do. */
export type ImportUndo =
  | {
      state: "ready";
      /** Names exactly these records. The undo runs only if it still holds. */
      digest: string;
      removed: number;
      by_kind?: { asset: number; location: number; kept_locations: number };
      kept: Record<ImportKeptReason, number>;
      /** Absent when it refreshed none. */
      refreshes?: ImportRefreshesUndone;
    }
  | { state: "blocked"; dependents: ImportDependents[] }
  | { state: "later"; first: ImportBatchName }
  /** Missing or ineligible records also prevent undo. Only the marker establishes a restore. */
  | { state: "unavailable"; before_restore?: boolean }
  | { state: "undone" };

export const MAX_IMPORT_FILE_NAME = 200;

export const noImportCounts = (): ImportCounts => ({
  new: 0,
  refreshed: 0,
  no_change: 0,
  skipped: 0,
  left_out: 0,
  error: 0,
});

export function countImport(
  outcomes: readonly Pick<ImportOutcome, "result">[],
): ImportCounts {
  const counts = noImportCounts();
  for (const { result } of outcomes) counts[result]++;
  return counts;
}

export const importTotal = (counts: ImportCounts): number =>
  importResults.reduce((sum, result) => sum + counts[result], 0);

const isKind = (value: unknown): value is ImportKind =>
  importKinds.some((kind) => kind === value);

const isPosition = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

/** Reads a mapping sent for a file with these columns, or null when it doesn't fit them. */
export function readImportMapping(
  value: unknown,
  columnCount: number,
): ImportMapping | null {
  if (!isObject(value)) return null;
  const { kind, columns, identify } = value;
  if (!isKind(kind) || !Array.isArray(columns)) return null;
  if (columns.length !== columnCount) return null;
  if (identify !== null && !(isPosition(identify) && identify < columns.length))
    return null;
  const used = new Set<unknown>();
  for (const field of columns) {
    if (field === null) continue;
    if (!importFields[kind].some((f) => f === field) || used.has(field))
      return null;
    used.add(field);
  }
  if (!used.has("name")) return null;
  const mapping: ImportMapping = { kind, columns: [...columns], identify };
  if (value.rules === undefined) return mapping;
  if (!Array.isArray(value.rules)) return null;
  const rules: ColumnRule[] = [];
  const seen = new Set<number>();
  for (const rule of value.rules) {
    if (!isObject(rule)) return null;
    const { column, order, matches } = rule;
    if (
      !isPosition(column) ||
      !columns[column] ||
      seen.has(column) ||
      Object.keys(rule).length !== 2
    )
      return null;
    seen.add(column);
    if (columns[column] === "installed_on") {
      if (order !== null && order !== "day" && order !== "month") return null;
      rules.push({ column, order });
    } else {
      if (!Array.isArray(matches)) return null;
      const targets = new Map<string, string | null>();
      for (const match of matches) {
        if (!isObject(match)) return null;
        const { from, to } = match;
        if (!token(from) || targets.has(from) || (to !== null && !token(to)))
          return null;
        targets.set(from, to);
      }
      rules.push({
        column,
        matches: Array.from(targets, ([from, to]) => ({ from, to })),
      });
    }
  }
  return { ...mapping, rules };
}

/** How often a column is empty or repeats a value, over every row, with two of its values. */
export function importColumnFacts(table: ImportTable, column: number) {
  const seen = new Map<string, number>();
  let empty = 0;
  for (const { cells } of table.rows) {
    const value = (cells[column] ?? "").trim();
    if (value === "") empty++;
    else seen.set(value, (seen.get(value) ?? 0) + 1);
  }
  let repeated = 0;
  for (const count of seen.values()) if (count > 1) repeated += count;
  return { samples: [...seen.keys()].slice(0, 2), empty, repeated };
}

const position = (value: unknown, path: string): number =>
  isPosition(value) ? value : unreadable(path);

function oneOf<T extends string>(
  values: readonly T[],
  value: unknown,
  path: string,
): T {
  return values.find((v) => v === value) ?? unreadable(path);
}

function parseCounts(value: unknown, path: string): ImportCounts {
  const counts = object(value, path);
  return {
    new: amount(counts.new, `${path}.new`),
    refreshed: amount(counts.refreshed ?? 0, `${path}.refreshed`),
    no_change: amount(counts.no_change, `${path}.no_change`),
    left_out: amount(counts.left_out ?? 0, path),
    skipped: amount(counts.skipped, `${path}.skipped`),
    error: amount(counts.error, `${path}.error`),
  };
}

const allFields = importFields.asset;
const links = ["parent", "location"] as const;

function origins(value: unknown, path: string) {
  return value == null
    ? {}
    : {
        origins: list(value, path).map((v) => {
          const o = object(v, path);
          return { source: str(o.source, path), row: position(o.row, path) };
        }),
      };
}
function parseRef(value: unknown, path: string): ImportRef {
  const ref = object(value, path);
  return ref.by === "row"
    ? {
        by: "row",
        ...(ref.source ? { source: str(ref.source, path) } : {}),
        value: position(ref.value, `${path}.value`),
      }
    : {
        by: oneOf(["source", "code"], ref.by, `${path}.by`),
        value: str(ref.value, `${path}.value`),
      };
}

function parseReason(value: unknown, path: string): ImportReason | null {
  if (value === null) return null;
  const reason = object(value, path);
  const text = () => str(reason.value, `${path}.value`);
  const matches = () =>
    list(reason.matches, `${path}.matches`).map((m) =>
      parseRef(m, `${path}.matches`),
    );
  const differences = () =>
    list(reason.differences, `${path}.differences`).map((entry) => {
      const difference = object(entry, `${path}.differences`);
      return {
        field: oneOf(allFields, difference.field, `${path}.field`),
        hum: strOrNull(difference.hum, `${path}.hum`),
        file: strOrNull(difference.file, `${path}.file`),
      };
    });
  switch (reason.code) {
    case "left_out":
      return {
        code: reason.code,
        ...(reason.value === undefined ? {} : { value: text() }),
      };
    case "source_id_missing":
    case "extra_cells":
    case "name_missing":
    case "location_missing":
      return { code: reason.code };
    case "rows_differ":
      return {
        code: reason.code,
        ...origins(reason.origins, path),
        rows: list(reason.rows, `${path}.rows`).map((r) =>
          position(r, `${path}.rows`),
        ),
      };
    case "source_id_ambiguous":
      return { code: reason.code, matches: matches() };
    case "too_long":
      return {
        code: reason.code,
        field: oneOf(
          [...allFields, "source_id"],
          reason.field,
          `${path}.field`,
        ),
      };
    case "unknown":
      return {
        code: reason.code,
        field: oneOf(links, reason.field, `${path}.field`),
        value: text(),
      };
    case "ambiguous":
      return {
        code: reason.code,
        field: oneOf(links, reason.field, `${path}.field`),
        value: text(),
        matches: matches(),
      };
    case "parent_error":
      return {
        code: reason.code,
        value: text(),
        parent: parseRef(reason.parent, `${path}.parent`),
        ...(reason.left_out !== undefined && {
          left_out: str(reason.left_out, `${path}.left_out`),
        }),
      };
    case "unplaced":
    case "bad_date":
    case "parent_loop":
    case "parent_retired":
    case "parent_elsewhere":
    case "kept_undone":
    case "child_elsewhere":
      return { code: reason.code, value: text() };
    case "source_unconfirmed":
      return {
        code: reason.code,
        value: text(),
        batch: parseBatchName(reason.batch, `${path}.batch`),
      };
    case "differs":
      return { code: reason.code, differences: differences() };
    case "refreshed":
      return {
        code: reason.code,
        revived: bool(reason.revived, `${path}.revived`),
        differences: differences(),
      };
    case "edited":
      return {
        code: reason.code,
        by: oneOf(importEditors, reason.by, `${path}.by`),
        name: strOrNull(reason.name, `${path}.name`),
        at: str(reason.at, `${path}.at`),
        differences: differences(),
      };
    default:
      return unreadable(path);
  }
}

function parseOutcome(value: unknown, path: string): ImportOutcome {
  const outcome = object(value, path);
  return {
    ...(outcome.kind ? { kind: oneOf(importKinds, outcome.kind, path) } : {}),
    ...origins(outcome.origins, path),
    rows: list(outcome.rows, `${path}.rows`).map((r) =>
      position(r, `${path}.rows`),
    ),
    source_id: strOrNull(outcome.source_id, `${path}.source_id`),
    name: str(outcome.name, `${path}.name`),
    result: oneOf(importResults, outcome.result, `${path}.result`),
    reason: parseReason(outcome.reason, `${path}.reason`),
    parent: strOrNull(outcome.parent, `${path}.parent`),
    location: strOrNull(outcome.location, `${path}.location`),
  };
}

const parseMissing = (value: unknown): ImportMissing[] =>
  list(value, "missing").map((entry) => {
    const missing = object(entry, "missing");
    return {
      kind: oneOf(importKinds, missing.kind, "missing.kind"),
      id: recordId(missing.id, "missing.id"),
      code: str(missing.code, "missing.code"),
      name: str(missing.name, "missing.name"),
      source_id: str(missing.source_id, "missing.source_id"),
      hidden: bool(missing.hidden, "missing.hidden"),
    };
  });

export function parseImportPreview(body: unknown): ImportPreview {
  const preview = object(body, "preview");
  return {
    ...(preview.locations
      ? {
          locations: list(preview.locations, "locations").map((v) => {
            const l = object(v, "location");
            return {
              id: str(l.id, "id"),
              name: str(l.name, "name"),
              code: str(l.code, "code"),
            };
          }),
        }
      : {}),
    outcomes: list(preview.outcomes, "outcomes").map((o) =>
      parseOutcome(o, "outcomes"),
    ),
    counts: parseCounts(preview.counts, "counts"),
    missing: parseMissing(preview.missing ?? []),
    digest: str(preview.digest, "digest"),
  };
}

const recordId = (value: unknown, path: string): string =>
  isUuid(value) ? value : unreadable(path);

function parseBatchName(value: unknown, path: string): ImportBatchName {
  const batch = object(value, path);
  return {
    id: recordId(batch.id, `${path}.id`),
    number: position(batch.number, `${path}.number`),
  };
}

function parseUndone(value: unknown, path: string): ImportBatch["undone"] {
  if (value === null) return null;
  const undone = object(value, path);
  return { at: str(undone.at, `${path}.at`), by: str(undone.by, `${path}.by`) };
}

function parseBatch(value: unknown, path: string): ImportBatch {
  const batch = object(value, path);
  return {
    ...parseBatchName(batch, path),
    ...(batch.sources
      ? {
          sources: list(batch.sources, path).map((v) => {
            const source = object(v, path);
            const headers = texts(source.headers, path);
            return {
              name: str(source.name, path),
              header_row: position(source.header_row, path),
              headers,
              ...(source.split
                ? {
                    split:
                      readImportSplit(source.split, headers.length) ??
                      unreadable(path),
                  }
                : {}),
              ...(source.placements
                ? {
                    placements:
                      readPlacements(source.placements) ?? unreadable(path),
                  }
                : {}),
              ...(source.continues === undefined
                ? {}
                : {
                    continues:
                      source.continues === null
                        ? null
                        : recordId(source.continues, path),
                  }),
              ...(source.first_import === undefined
                ? {}
                : {
                    first_import:
                      source.first_import === null
                        ? null
                        : recordId(source.first_import, path),
                  }),
              ...(source.first_file === undefined
                ? {}
                : {
                    first_file: strOrNull(source.first_file, path),
                  }),
              ...(source.links_by_number === undefined
                ? {}
                : {
                    links_by_number: list(source.links_by_number, path).map(
                      (kind) => oneOf(importKinds, kind, path),
                    ),
                  }),
              ...(source.confirmed_id_column === undefined
                ? {}
                : {
                    confirmed_id_column:
                      readConfirmedIdColumn(source, headers.length) ??
                      unreadable(path),
                  }),
              mapping:
                source.mapping === null && source.split
                  ? null
                  : (readImportMapping(source.mapping, headers.length) ??
                    unreadable(path)),
            };
          }),
        }
      : {}),
    kind: oneOf(importKinds, batch.kind, `${path}.kind`),
    file_name: str(batch.file_name, `${path}.file_name`),
    created_at: str(batch.created_at, `${path}.created_at`),
    created_by: str(batch.created_by, `${path}.created_by`),
    counts: parseCounts(batch.counts, `${path}.counts`),
    undone: parseUndone(batch.undone, `${path}.undone`),
  };
}

export function parseImportBatches(body: unknown): ImportBatch[] {
  return list(object(body, "imports").imports, "imports").map((b) =>
    parseBatch(b, "imports"),
  );
}

const texts = (value: unknown, path: string) =>
  list(value, path).map((cell) => str(cell, path));

export function parseImportReport(body: unknown): ImportReport {
  const report = object(body, "report");
  return {
    ...parseBatch(report, "report"),
    headers: texts(report.headers, "headers"),
    outcomes: list(report.outcomes, "outcomes").map((entry) => {
      const outcome = object(entry, "outcomes");
      return {
        ...parseOutcome(outcome, "outcomes"),
        record_id: strOrNull(outcome.record_id, "record_id"),
        code: strOrNull(outcome.code, "code"),
        cells:
          outcome.cells === null
            ? null
            : list(outcome.cells, "cells").map((row) => texts(row, "cells")),
      };
    }),
    missing: parseMissing(report.missing ?? []),
    kept: list(report.kept, "kept").map((entry) => {
      const kept = object(entry, "kept");
      return {
        id: recordId(kept.id, "kept.id"),
        code: str(kept.code, "kept.code"),
        name: str(kept.name, "kept.name"),
        ...(kept.location !== undefined && {
          location: str(kept.location, "kept.location"),
        }),
        reason: oneOf(importKeptReasons, kept.reason, "kept.reason"),
      };
    }),
    ...(report.refreshes !== undefined && {
      refreshes: parseRefreshes(report.refreshes),
    }),
    ...(report.before_restore !== undefined && {
      before_restore: bool(report.before_restore, "before_restore"),
    }),
    undo_first:
      report.undo_first === null
        ? null
        : parseBatchName(report.undo_first, "undo_first"),
  };
}

function parseRefreshes(value: unknown): ImportRefreshesUndone {
  const { restored, edited } = object(value, "refreshes");
  return {
    restored: amount(restored, "refreshes.restored"),
    edited: list(edited, "refreshes.edited").map((entry) => {
      const record = object(entry, "refreshes.edited");
      return {
        kind: oneOf(importKinds, record.kind, "refreshes.kind"),
        id: recordId(record.id, "refreshes.id"),
        code: str(record.code, "refreshes.code"),
        name: str(record.name, "refreshes.name"),
      };
    }),
  };
}

export function parseImportUndo(body: unknown): ImportUndo {
  const undo = object(body, "undo");
  switch (undo.state) {
    case "ready": {
      const kept = object(undo.kept, "kept");
      const by =
        undo.by_kind === undefined ? null : object(undo.by_kind, "by_kind");
      return {
        state: undo.state,
        digest: str(undo.digest, "digest"),
        removed: amount(undo.removed, "removed"),
        ...(by && {
          by_kind: {
            asset: amount(by.asset, "asset"),
            location: amount(by.location, "location"),
            kept_locations: amount(by.kept_locations, "kept_locations"),
          },
        }),
        kept: {
          retired: amount(kept.retired, "kept.retired"),
          linked: amount(kept.linked, "kept.linked"),
        },
        ...(undo.refreshes !== undefined && {
          refreshes: parseRefreshes(undo.refreshes),
        }),
      };
    }
    case "blocked":
      return {
        state: undo.state,
        dependents: list(undo.dependents, "dependents").map((entry) => {
          const group = object(entry, "dependents");
          return {
            kind: oneOf(importDependentKinds, group.kind, "dependents.kind"),
            count: amount(group.count, "dependents.count"),
            on: amount(group.on, "dependents.on"),
            records: list(group.records, "dependents.records").map((value) => {
              const record = object(value, "dependents.records");
              return {
                id: recordId(record.id, "dependents.id"),
                code: strOrNull(record.code, "dependents.code"),
                name: str(record.name, "dependents.name"),
                ...(record.kept !== undefined && {
                  kept: oneOf(
                    importKeptReasons,
                    record.kept,
                    "dependents.kept",
                  ),
                }),
              };
            }),
          };
        }),
      };
    case "later":
      return { state: undo.state, first: parseBatchName(undo.first, "first") };
    case "unavailable":
      return {
        state: undo.state,
        ...(undo.before_restore !== undefined && {
          before_restore: bool(undo.before_restore, "before_restore"),
        }),
      };
    case "undone":
      return { state: undo.state };
    default:
      return unreadable("state");
  }
}

export function parseImportSources(body: unknown) {
  return list(object(body, "read").sources, "sources").map((v) => {
    const source = object(v, "source");
    return {
      name: str(source.name, "name"),
      sheet: strOrNull(source.sheet, "sheet"),
      ...(source.problem === undefined
        ? {}
        : {
            problem: oneOf(
              ["sheet", "too_many_rows", "too_many_columns"] as const,
              source.problem,
              "problem",
            ),
          }),
      rows: list(source.rows, "rows").map((r) => {
        const row = object(r, "row");
        return {
          row: position(row.row, "row"),
          cells: texts(row.cells, "cells"),
        };
      }),
    };
  });
}

// Meter and PM rows must never reach a different kind’s writer.
export function unsupportedKind(value: string) {
  const label = value.trim().toLowerCase().replace(/s$/, "");
  return (
    (label === "meter" || label === "pm") &&
    !importKinds.some((k) => String(k) === label)
  );
}

export function readImportSplit(
  raw: unknown,
  width: number,
): ImportSplit | null {
  if (
    !isObject(raw) ||
    !isPosition(raw.column) ||
    raw.column >= width ||
    !Array.isArray(raw.choices)
  )
    return null;
  const choices: { value: string; kind: KindChoice }[] = [];
  const seen = new Set<string>();
  for (const c of raw.choices) {
    if (
      !isObject(c) ||
      typeof c.value !== "string" ||
      seen.has(c.value) ||
      (c.kind !== "left_out" && (!isKind(c.kind) || unsupportedKind(c.value)))
    )
      return null;
    seen.add(c.value);
    choices.push({ value: c.value, kind: c.kind });
  }
  return { column: raw.column, choices };
}

/** The column a source's choices confirm, or null when they can't: it needs the import it continues. */
export function readConfirmedIdColumn(
  choice: Record<string, unknown>,
  width: number,
): number | null {
  const column = choice.confirmed_id_column;
  return isPosition(column) &&
    column < width &&
    typeof choice.continues === "string"
    ? column
    : null;
}

export function readPlacements(raw: unknown): ImportPlacement[] | null {
  if (!Array.isArray(raw)) return null;
  const placements: ImportPlacement[] = [];
  const seen = new Set<number>();
  for (const p of raw) {
    if (!isObject(p) || !isPosition(p.row) || !p.row || seen.has(p.row))
      return null;
    seen.add(p.row);
    const t = p.target;
    if (t === "left_out") placements.push({ row: p.row, target: t });
    else if (isObject(t) && isUuid(t.id) && !("source" in t || "row" in t))
      placements.push({ row: p.row, target: { id: t.id } });
    else if (
      isObject(t) &&
      !("id" in t) &&
      typeof t.source === "string" &&
      isPosition(t.row) &&
      t.row
    )
      placements.push({ row: p.row, target: { source: t.source, row: t.row } });
    else return null;
  }
  return placements;
}

export function splitRows(table: ImportTable, split: ImportSplit) {
  const decisions = new Map(split.choices.map((c) => [c.value, c.kind]));
  const seen = new Set<string>();
  const groups = new Map<KindChoice, ImportTable["rows"]>();
  for (const row of table.rows) {
    const value = (row.cells[split.column] ?? "").trim();
    const kind = decisions.get(value);
    if (!kind) return null;
    seen.add(value);
    const rows = groups.get(kind) ?? [];
    rows.push(row);
    groups.set(kind, rows);
  }
  return seen.size === decisions.size ? groups : null;
}

function token(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value !== "" &&
    value.trim() === value &&
    !value.includes("\0")
  );
}
