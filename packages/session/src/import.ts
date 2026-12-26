import type { ImportFileProblem, ImportTable } from "./import-csv.ts";
import type { ColumnRule } from "./import-values.ts";
import {
  amount,
  isObject,
  isUuid,
  list,
  object,
  str,
  strOrNull,
  unreadable,
} from "./parse.ts";
import {
  type PmDraftCheck,
  type PmField,
  type PmMeterField,
  pmFieldProblems,
  pmFields,
  pmMeterFieldProblems,
  pmMeterFields,
} from "./pms.ts";

export const importDependencies = {
  location: [],
  asset: ["location"],
  part: [],
  person: [],
  meter: ["asset"],
  pm: ["asset", "meter"],
} as const;
export type ImportKind = keyof typeof importDependencies;
export const importKinds = Object.keys(importDependencies) as ImportKind[];
/** Where else a row names a person: a work order's lead, or who completed it. */
export const personLinks = ["assigned_to", "completed_by"] as const;
export interface ImportOrigin {
  source: string;
  row: number;
  /** Only for a person that a row of another kind names. */
  field?: (typeof personLinks)[number];
  /** Their place in a cell that names several, from 0, which is left out. */
  index?: number;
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
/** A storeroom and bin as a file names them, blanks included. */
export interface BinWords {
  storeroom: string;
  bin: string;
}
/** Where the opening stock of every row with these words goes. */
export interface ImportBinChoice extends BinWords {
  target: { id: string } | "left_out";
}
/** What the Admin decided about the people in these files. They go by row, never by email. */
export interface ImportPeopleChoice {
  confirmed: boolean;
  /** Pairs that are one person, in the order they were merged. `keep` gives the name. */
  merges: { keep: ImportOrigin; other: ImportOrigin }[];
}
interface SourceChoices {
  split?: ImportSplit;
  placements?: ImportPlacement[];
  /** The Admin's own choices of bin. They belong to one site, so they are never saved for reuse. */
  bins?: ImportBinChoice[];
  /** On one people source, for the people of every file. */
  people?: ImportPeopleChoice;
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
  part: [
    "name",
    "description",
    "manufacturer",
    "manufacturer_part_number",
    "stock_unit",
    "storeroom",
    "bin",
    "quantity",
    "unit_cost",
  ],
  person: ["name", "email", "rate"],
  meter: ["name", "asset", "meter_kind", "unit", "latest_reading"],
  pm: [
    "title",
    "asset",
    "name",
    "mode",
    "interval_days",
    "first_due",
    "last_done_on",
    "meter",
    "meter_interval",
    "last_done_reading",
    "steps",
    "checklist",
    "procedure",
  ],
} as const satisfies Record<ImportKind, readonly string[]>;

export type ImportField = (typeof importFields)[ImportKind][number];

/** The field a file can't do without: what Hum calls the record. */
export const importNameField = {
  location: "name",
  asset: "name",
  part: "name",
  person: "name",
  meter: "name",
  pm: "title",
} as const satisfies Record<ImportKind, ImportField>;

/** The column behind each field of the PM form that can refuse a row. */
export function pmFormField(field: PmField | PmMeterField): ImportField {
  switch (field) {
    case "asset_id":
      return "asset";
    case "title":
      return "title";
    case "start_on":
      return "first_due";
    case "meter_id":
      return "meter";
    case "start_reading":
      return "last_done_reading";
    case "meter_interval":
    case "meter_lead_percent":
      return "meter_interval";
    case "interval_days":
    case "lead_days":
    case "estimated_hours":
    case "tolerance_share":
      return "interval_days";
  }
}

/** Safety text, which comes in exactly as the file has it (Import rule 25). */
const safetyFields = ["steps", "checklist", "procedure"] as const;
export const isSafetyField = (field: unknown): boolean =>
  safetyFields.some((f) => f === field);

const dateFields: readonly unknown[] = [
  "installed_on",
  "first_due",
  "last_done_on",
];
/** Fields read as a day, in the order the Admin confirms. */
export const isDateField = (field: unknown): boolean =>
  dateFields.includes(field);

/** The only values some fields take, which the Admin matches the file's words to. */
export const importChoices = {
  meter_kind: ["hours", "counter"],
  mode: ["fixed", "floating"],
} as const satisfies Partial<Record<ImportField, readonly string[]>>;
export type ImportChoiceField = keyof typeof importChoices;
export type ImportMeterKind = (typeof importChoices)["meter_kind"][number];

export const isChoiceField = (field: unknown): field is ImportChoiceField =>
  field === "meter_kind" || field === "mode";

/** What the Admin decided about a file. Columns go by position, since names can be empty or repeat. */
export interface ImportMapping {
  kind: ImportKind;
  /** One for each column of the file: the Hum field it fills, or null when it is left out. */
  columns: (ImportField | null)[];
  /** The column that identifies each record, or null for "None of these". */
  identify: number | null;
  rules?: ColumnRule[];
  /** The stock unit of parts whose row gives none, or null to leave them out. */
  stock_unit?: string | null;
  /** What meters whose row doesn't say count, or null to leave them out. */
  meter_kind?: ImportMeterKind | null;
}

export const MAX_STOCK_UNIT_LENGTH = 60;

/** The limits a part made by hand has. */
export const partTextLimits = {
  name: 200,
  description: 2000,
  manufacturer: 200,
  manufacturer_part_number: 120,
  stock_unit: MAX_STOCK_UNIT_LENGTH,
} as const satisfies Partial<Record<ImportField, number>>;

/** Fields whose values name something of one site. */
const siteFields: readonly unknown[] = ["storeroom", "bin", "asset", "meter"];

/** Whether the Admin can say what each value of this field's column becomes. */
export const takesMatches = (kind: ImportKind, field: ImportField): boolean =>
  // A person's values are emails and wages, which nothing saves for reuse.
  kind !== "person" &&
  !isSafetyField(field) &&
  (kind !== "part" || field === "stock_unit" || siteFields.includes(field));

/** The mapping as saved for the whole company, without what names one site's records. */
export function companyMapping({
  rules,
  ...mapping
}: ImportMapping): ImportMapping {
  const kept = rules?.filter(
    ({ column }) => !siteFields.includes(mapping.columns[column]),
  );
  return { ...mapping, ...(kept?.length ? { rules: kept } : {}) };
}

/** A record as a reason names it: its old number, its Hum code, or its row when it has neither. */
export type ImportRef =
  | { by: "source" | "code"; value: string }
  | { by: "row"; value: number; source?: string };

const links = ["parent", "location", "asset", "meter"] as const;
export type ImportLink = (typeof links)[number];

export interface ImportDifference {
  field: ImportField;
  hum: string | null;
  file: string | null;
  /** Set on safety text, which is never quoted in part: only that it isn't the same. */
  text?: true;
}

/** Why a record can't come in, or why Hum's own values stay. */
export type ImportReason =
  /** A value names the choice in its column that left the record out. */
  | { code: "left_out"; value?: string }
  | { code: "source_id_missing" }
  /** Rows with one old number that don't say the same. */
  | { code: "rows_differ"; rows: number[]; origins?: ImportOrigin[] }
  /** Two records already in Hum came from this old number. */
  | { code: "source_id_ambiguous"; matches: ImportRef[] }
  /** Only an opening balance has used this old number, which doesn't prove the file means its part. */
  | { code: "source_id_booked"; matches: ImportRef[] }
  | { code: "extra_cells" }
  | { code: "name_missing" }
  | { code: "too_long"; field: ImportField | "source_id" }
  | { code: "unplaced"; value: string }
  | { code: "bad_date"; value: string }
  | { code: "location_missing" }
  /** Opening stock whose words don't name one bin here. The Admin chooses. */
  | ({ code: "bin_unplaced" } & BinWords)
  /** The row gives no stock unit. The Admin chooses one for all such rows. */
  | { code: "unit_missing" }
  /** Stock with no cost. An explicit zero is a cost. */
  | { code: "missing_cost" }
  | { code: "invalid_quantity" | "invalid_cost"; value: string }
  | { code: "balance_out_of_range" }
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
  | { code: "blank"; field: ImportField }
  /**
   * The cell's exact text: Hum can't use it, or it doesn't fit what else the
   * row or Hum says of the record.
   */
  | { code: "invalid" | "conflict"; field: ImportField; value: string }
  /** The PM form's own refusals, by its fields. */
  | {
      code: "invalid_pm";
      problems: PmDraftCheck["problems"];
      meter_problems: PmDraftCheck["meterProblems"];
    }
  /** Its asset or meter is in the files and isn't coming in. */
  | {
      code: "link_error";
      field: ImportLink;
      parent: ImportRef;
      /** The other record's name, when the Admin left it out. */
      left_out?: string;
    }
  | { code: "asset_retired"; value: string }
  /** An undone import left it in Hum under this code, out of everyday lists. */
  | { code: "kept_undone"; value: string }
  | { code: "email_invalid" }
  /** Someone the Admin can't see here has this email, which says nothing of who or where. */
  | { code: "email_unavailable" }
  /** A name that is or holds an email address, which history would show to everyone. */
  | { code: "name_unusable" }
  /** Two people have this name, and the row has no email to tell them apart. */
  | { code: "name_ambiguous" }
  | { code: "rate_invalid" }
  | { code: "rates_differ" }
  /** Already in Hum with other values, which stay. */
  | { code: "differs"; differences: ImportDifference[] };

export const importResults = [
  "new",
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
  /** Its old number, or a person's email in a preview. A report never holds the email. */
  source_id: string | null;
  name: string;
  /** The labour rate a new person gets. Only a preview has it. */
  rate?: string | null;
  result: ImportResult;
  reason: ImportReason | null;
  /** The name of the parent and location it goes under, where Hum found them. A meter's or PM's parent is its asset. */
  parent: string | null;
  location: string | null;
}

export type ImportCounts = Record<ImportResult, number>;

/** Opening stock whose words don't name one bin at the site, asked about once. */
export interface ImportPlace extends BinWords {
  /** The file that first has these words, which carries the choice. */
  source: string;
  records: number;
  target: ImportBinChoice["target"] | null;
}

export interface ImportPartChoices {
  places: ImportPlace[];
  /** Every bin at the site, to choose from. */
  bins: { id: string; name: string; storeroom: string }[];
  /** How many new parts the unit for rows without one goes to, chosen or not. */
  no_unit: number;
}

/** `POST /api/sites/:siteId/imports/preview`: what an import would do. Nothing is saved. */
export interface ImportPreview {
  /** What parts wait for, or were given: absent when every bin and unit is in the file. */
  parts?: ImportPartChoices;
  /** Absent when every new meter's row says what it counts. */
  meters?: { no_kind: number };
  locations?: { id: string; name: string; code: string }[];
  outcomes: ImportOutcome[];
  counts: ImportCounts;
  /** Names exactly this plan. The import runs only if it still holds. */
  digest: string;
}

/** Why a mapped file as a whole is refused. */
export type ImportRefusal = {
  source?: string;
  kind?: ImportKind;
} & (
  | { error: "needs_identifying_column" }
  /** A file with these columns came in with no identifying column. */
  | { error: "imported_without_ids"; batch: number }
  /** A file with these columns came in by another identifying column. */
  | { error: "identified_by_other_column"; batch: number; column: number }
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
  /** What its undo left at the site, out of everyday lists. */
  kept: ImportKept[];
  /** The newest import still in Hum, when it isn't this one: that one is undone first. */
  undo_first: ImportBatchName | null;
}

export type ImportBatchName = Pick<ImportBatch, "id" | "number">;

/** A Retired asset, a record of the same import that a kept one links to, or a person invited since. */
export const importKeptReasons = ["retired", "linked", "invited"] as const;
export type ImportKeptReason = (typeof importKeptReasons)[number];

export interface ImportKept {
  /** The place the same undo kept with this asset. */
  location?: string;
  id: string;
  /** Null for a person. */
  code: string | null;
  name: string;
  reason: ImportKeptReason;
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
  "part_opening_balance",
  "part_bin",
  "part_transfer",
  "part_count",
  "part_vendor",
  "part_stock_target",
  "purchase",
  "serial_spare_repair",
  /** A role, crew, labour rate or work at another site. It counts and names the people. */
  "person_use",
  "meter_reading",
  "meter_decision",
  "pm_cycle_outcome",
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
      /** Meters and PMs are counted only when some go. */
      by_kind?: Record<"location" | "asset" | "part", number> &
        Partial<Record<ImportKind, number>> & { kept_locations: number };
      kept: Record<ImportKeptReason, number>;
    }
  | { state: "blocked"; dependents: ImportDependents[] }
  | { state: "later"; first: ImportBatchName }
  | { state: "undone" };

export const MAX_IMPORT_FILE_NAME = 200;

export const noImportCounts = (): ImportCounts => ({
  new: 0,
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

export const binKey = ({ storeroom, bin }: BinWords): string =>
  JSON.stringify([storeroom, bin]);

const isChoice = <F extends ImportChoiceField>(
  field: F,
  value: unknown,
): value is (typeof importChoices)[F][number] =>
  importChoices[field].some((choice) => choice === value);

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
  if (!used.has(importNameField[kind])) return null;
  // People are matched by email or name, never by an old number.
  if (kind === "person" && identify !== null) return null;
  const mapping: ImportMapping = { kind, columns: [...columns], identify };
  const { stock_unit } = value;
  if (stock_unit !== undefined) {
    if (kind !== "part" || !(stock_unit === null || isStockUnit(stock_unit)))
      return null;
    mapping.stock_unit = stock_unit;
  }
  const { meter_kind } = value;
  if (meter_kind !== undefined) {
    if (
      kind !== "meter" ||
      !(meter_kind === null || isChoice("meter_kind", meter_kind))
    )
      return null;
    mapping.meter_kind = meter_kind;
  }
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
      !takesMatches(kind, columns[column]) ||
      seen.has(column) ||
      Object.keys(rule).length !== 2
    )
      return null;
    seen.add(column);
    const field = columns[column];
    if (isDateField(field)) {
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
        if (to !== null && isChoiceField(field) && !isChoice(field, to))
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
    no_change: amount(counts.no_change, `${path}.no_change`),
    left_out: amount(counts.left_out ?? 0, path),
    skipped: amount(counts.skipped, `${path}.skipped`),
    error: amount(counts.error, `${path}.error`),
  };
}

const allFields = importKinds.flatMap((kind): readonly ImportField[] => [
  ...importFields[kind],
]);

function origins(value: unknown, path: string) {
  return value == null
    ? {}
    : {
        origins: list(value, path).map(
          (v) => readOrigin(v) ?? unreadable(path),
        ),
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

const parseWords = (value: Record<string, unknown>, path: string) => ({
  storeroom: str(value.storeroom, `${path}.storeroom`),
  bin: str(value.bin, `${path}.bin`),
});

function parsePartChoices(value: unknown): ImportPartChoices {
  const parts = object(value, "parts");
  return {
    places: list(parts.places, "places").map((v) => {
      const place = object(v, "places");
      return {
        ...parseWords(place, "places"),
        source: str(place.source, "source"),
        records: amount(place.records, "records"),
        target:
          place.target === null
            ? null
            : (readBinTarget(place.target) ?? unreadable("target")),
      };
    }),
    bins: list(parts.bins, "bins").map((v) => {
      const bin = object(v, "bins");
      return {
        id: recordId(bin.id, "id"),
        name: str(bin.name, "name"),
        storeroom: str(bin.storeroom, "storeroom"),
      };
    }),
    no_unit: amount(parts.no_unit, "no_unit"),
  };
}

/** One problem for each field that has one. */
function problemsOf<F extends string, P extends string>(
  fields: readonly F[],
  problems: readonly P[],
  value: unknown,
  path: string,
): Partial<Record<F, P>> {
  const found: Partial<Record<F, P>> = {};
  for (const [field, problem] of Object.entries(object(value, path)))
    found[oneOf(fields, field, path)] = oneOf(problems, problem, path);
  return found;
}

function parseReason(value: unknown, path: string): ImportReason | null {
  if (value === null) return null;
  const reason = object(value, path);
  const text = () => str(reason.value, `${path}.value`);
  const matches = () =>
    list(reason.matches, `${path}.matches`).map((m) =>
      parseRef(m, `${path}.matches`),
    );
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
    case "unit_missing":
    case "missing_cost":
    case "balance_out_of_range":
    case "email_invalid":
    case "email_unavailable":
    case "name_unusable":
    case "name_ambiguous":
    case "rate_invalid":
    case "rates_differ":
      return { code: reason.code };
    case "bin_unplaced":
      return { code: reason.code, ...parseWords(reason, path) };
    case "rows_differ":
      return {
        code: reason.code,
        ...origins(reason.origins, path),
        rows: list(reason.rows, `${path}.rows`).map((r) =>
          position(r, `${path}.rows`),
        ),
      };
    case "source_id_ambiguous":
    case "source_id_booked":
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
    case "blank":
      return {
        code: reason.code,
        field: oneOf(allFields, reason.field, `${path}.field`),
      };
    case "invalid":
    case "conflict":
      return {
        code: reason.code,
        field: oneOf(allFields, reason.field, `${path}.field`),
        value: text(),
      };
    case "invalid_pm":
      return {
        code: reason.code,
        problems: problemsOf(
          pmFields,
          pmFieldProblems,
          reason.problems,
          `${path}.problems`,
        ),
        meter_problems: problemsOf(
          pmMeterFields,
          pmMeterFieldProblems,
          reason.meter_problems,
          `${path}.meter_problems`,
        ),
      };
    case "link_error":
      return {
        code: reason.code,
        field: oneOf(links, reason.field, `${path}.field`),
        parent: parseRef(reason.parent, `${path}.parent`),
        ...(reason.left_out !== undefined && {
          left_out: str(reason.left_out, `${path}.left_out`),
        }),
      };
    case "unplaced":
    case "bad_date":
    case "invalid_quantity":
    case "invalid_cost":
    case "parent_loop":
    case "parent_retired":
    case "parent_elsewhere":
    case "asset_retired":
    case "kept_undone":
      return { code: reason.code, value: text() };
    case "differs":
      return {
        code: reason.code,
        differences: list(reason.differences, `${path}.differences`).map(
          (entry) => {
            const difference = object(entry, `${path}.differences`);
            return {
              field: oneOf(allFields, difference.field, `${path}.field`),
              hum: strOrNull(difference.hum, `${path}.hum`),
              file: strOrNull(difference.file, `${path}.file`),
              ...(difference.text === true && { text: true as const }),
            };
          },
        ),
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
    ...(outcome.rate === undefined
      ? {}
      : { rate: strOrNull(outcome.rate, `${path}.rate`) }),
    name: str(outcome.name, `${path}.name`),
    result: oneOf(importResults, outcome.result, `${path}.result`),
    reason: parseReason(outcome.reason, `${path}.reason`),
    parent: strOrNull(outcome.parent, `${path}.parent`),
    location: strOrNull(outcome.location, `${path}.location`),
  };
}

export function parseImportPreview(body: unknown): ImportPreview {
  const preview = object(body, "preview");
  return {
    ...(preview.parts ? { parts: parsePartChoices(preview.parts) } : {}),
    ...(preview.meters
      ? {
          meters: {
            no_kind: amount(
              object(preview.meters, "meters").no_kind,
              "meters.no_kind",
            ),
          },
        }
      : {}),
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
              ...(source.bins
                ? { bins: readBinChoices(source.bins) ?? unreadable(path) }
                : {}),
              ...(source.people
                ? {
                    people: readPeopleChoice(source.people) ?? unreadable(path),
                  }
                : {}),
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
    kept: list(report.kept, "kept").map((entry) => {
      const kept = object(entry, "kept");
      return {
        id: recordId(kept.id, "kept.id"),
        code: strOrNull(kept.code, "kept.code"),
        name: str(kept.name, "kept.name"),
        ...(kept.location !== undefined && {
          location: str(kept.location, "kept.location"),
        }),
        reason: oneOf(importKeptReasons, kept.reason, "kept.reason"),
      };
    }),
    undo_first:
      report.undo_first === null
        ? null
        : parseBatchName(report.undo_first, "undo_first"),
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
            part: amount(by.part, "part"),
            person: amount(by.person, "person"),
            ...(by.meter !== undefined && {
              meter: amount(by.meter, "meter"),
            }),
            ...(by.pm !== undefined && { pm: amount(by.pm, "pm") }),
            kept_locations: amount(by.kept_locations, "kept_locations"),
          },
        }),
        kept: {
          retired: amount(kept.retired, "kept.retired"),
          linked: amount(kept.linked, "kept.linked"),
          invited: amount(kept.invited, "kept.invited"),
        },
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
      (c.kind !== "left_out" && !isKind(c.kind))
    )
      return null;
    seen.add(c.value);
    choices.push({ value: c.value, kind: c.kind });
  }
  return { column: raw.column, choices };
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

function readBinTarget(raw: unknown): ImportBinChoice["target"] | null {
  if (raw === "left_out") return raw;
  return isObject(raw) && isUuid(raw.id) && Object.keys(raw).length === 1
    ? { id: raw.id.toLowerCase() }
    : null;
}

/** Reads bin choices sent with a file, or null when one is unreadable or repeats. */
export function readBinChoices(raw: unknown): ImportBinChoice[] | null {
  if (!Array.isArray(raw)) return null;
  const choices = new Map<string, ImportBinChoice>();
  for (const choice of raw) {
    if (!isObject(choice) || Object.keys(choice).length !== 3) return null;
    const { storeroom, bin } = choice;
    const target = readBinTarget(choice.target);
    if (!isWord(storeroom) || !isWord(bin) || !target) return null;
    const key = binKey({ storeroom, bin });
    if (choices.has(key)) return null;
    choices.set(key, { storeroom, bin, target });
  }
  return [...choices.values()];
}

/** Whether a text is or holds an email address. */
export const holdsEmail = (text: string) => /[^\s@<>]+@[^\s@<>]+/.test(text);

/** One key for each place a file names a person. */
export const personKey = ({ source, row, field, index }: ImportOrigin) =>
  JSON.stringify([source, row, field ?? null, index ?? 0]);

function readOrigin(raw: unknown): ImportOrigin | null {
  if (!isObject(raw)) return null;
  const { source, row, index } = raw;
  const field = personLinks.find((f) => f === raw.field);
  if (typeof source !== "string" || !isPosition(row)) return null;
  if (raw.field !== undefined && !field) return null;
  if (index !== undefined && !(field && isPosition(index) && index > 0))
    return null;
  return {
    source,
    row,
    ...(field && { field }),
    ...(index !== undefined && { index }),
  };
}

/** Reads what was decided about people, or null when it isn't readable. */
export function readPeopleChoice(raw: unknown): ImportPeopleChoice | null {
  if (
    !isObject(raw) ||
    Object.keys(raw).length !== 2 ||
    typeof raw.confirmed !== "boolean" ||
    !Array.isArray(raw.merges)
  )
    return null;
  const merges: ImportPeopleChoice["merges"] = [];
  for (const pair of raw.merges) {
    if (!isObject(pair) || Object.keys(pair).length !== 2) return null;
    const keep = readOrigin(pair.keep);
    const other = readOrigin(pair.other);
    if (!keep || !other || personKey(keep) === personKey(other)) return null;
    merges.push({ keep, other });
  }
  return { confirmed: raw.confirmed, merges };
}

const isWord = (value: unknown): value is string =>
  value === "" || token(value);

export const isStockUnit = (value: unknown): value is string =>
  token(value) && value.length <= MAX_STOCK_UNIT_LENGTH;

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
