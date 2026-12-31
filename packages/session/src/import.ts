import {
  type ImportParents,
  type ImportTypes,
  readImportParents,
  readImportTypes,
  reusableTypes,
} from "./import-assets.ts";
import type { ImportFileProblem, ImportTable } from "./import-csv.ts";
import type { SavedMatches } from "./import-matches.ts";
import { type ColumnRule, separators } from "./import-values.ts";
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
import {
  type PmDraftCheck,
  type PmField,
  type PmMeterField,
  pmFieldProblems,
  pmFields,
  pmMeterFieldProblems,
  pmMeterFields,
} from "./pms.ts";
import { urgencies } from "./work-order-priority.ts";
import { workTypes } from "./work-orders.ts";

export const importDependencies = {
  location: [],
  asset: ["location"],
  part: [],
  person: [],
  meter: ["asset"],
  pm: ["asset", "meter"],
  work_order: ["person", "location", "asset"],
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
  /**
   * The system a file is from: the id of an import that has files of it, or
   * null for one new to Hum. A system spans kinds. Once anything has come in
   * from an import, a file that doesn't say is refused as `sources_needed`:
   * Hum only ever suggests one.
   */
  continues?: string | null;
  /**
   * With an import's id: the file or sheet of that import it is another export
   * of. Left out, that import has to have one possible answer. For an import
   * from before Hum kept systems, null says that all its files are one.
   */
  continues_file?: string | null;
  /**
   * With `continues: null`: a key for the new system. Files with one key are
   * one system, and those with different keys never are, whatever they hold. It
   * means nothing outside its request. Once one new file has a key, or stands
   * beside another of its kind or beside a file that continues one, every new
   * file needs a key.
   */
  system?: string;
  /**
   * The column the Admin says holds the same IDs as the file `continues` and
   * `continues_file` name, under a new heading: the answer to
   * `identifier_unconfirmed`, and to nothing else. It only goes with an
   * import's id, never with null. It counts for a mapping while it equals its
   * `identify`; send none once that, the file it continues, the header row or
   * the file changes.
   */
  confirmed_id_column?: number;
  /** On one people source, for the people of every file. */
  people?: ImportPeopleChoice;
}
export interface ImportSelection extends SourceChoices {
  /** Empty to request bound ID questions. Echo each kind's context only
   * after confirming that sheet's column. Never stored in the report. */
  id_context?: Partial<Record<ImportKind, string>>;
  sheet: string | null;
  header_row: number;
  mappings: ImportMapping[];
}
export interface ImportSet {
  files: (ImportUpload & { sources: ImportSelection[] })[];
  attachments?: ImportSupply;
}
export interface ImportSourceInfo extends SourceChoices {
  name: string;
  header_row: number;
  headers: string[];
  mapping: ImportMapping | null;
  /**
   * The first import of the system Hum took this file to be from, null when it
   * was this one. Not there in an import from before Hum kept it. Files of one
   * import can be from several systems.
   */
  first_import?: string | null;
  /**
   * The file that heads its system in that first import, which can bring in
   * several: the first by name, whatever its kind. Null where nobody said, and
   * all that import's files are then one system. Not there in an import from
   * before Hum asked.
   */
  first_system?: string | null;
  /**
   * The file its own old numbers go with, in the import that first brought its
   * kind in from that system. A number is only sure among files whose columns
   * tie. Null where that import kept none.
   */
  first_file?: string | null;
  /** The kinds its links named by old number. */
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
  location: ["name", "parent", "attachments"],
  asset: [
    "name",
    "parent",
    "location",
    "serial_number",
    "make",
    "model",
    "installed_on",
    "attachments",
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
  /** Its name is its title. */
  work_order: [
    "name",
    "description",
    "asset",
    "location",
    "status",
    "priority",
    "work_type",
    "estimated_hours",
    "created_on",
    "due",
    "started_on",
    "completed_on",
    "closed_on",
    "assigned_to",
    "completed_by",
    "problem",
    "cause",
    "remedy",
    "time_taken",
    "parts_used",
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
  work_order: "name",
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

/** Fields the old system has its own words for, and what each word can become. */
const orderChoices = {
  // To plan is stored as approved.
  status: ["approved", "planned", "closed"],
  priority: urgencies,
  work_type: workTypes,
} as const satisfies Partial<Record<ImportField, readonly string[]>>;
export const importChoices = {
  ...orderChoices,
  meter_kind: ["hours", "counter"],
  mode: ["fixed", "floating"],
} as const;
export type ImportMeterKind = (typeof importChoices)["meter_kind"][number];
export type ImportChoiceField = keyof typeof importChoices;
export const importChoiceFields = Object.keys(
  orderChoices,
) as (keyof typeof orderChoices)[];
export const isChoiceField = (field: unknown): field is ImportChoiceField =>
  field === "meter_kind" ||
  field === "mode" ||
  importChoiceFields.some((f) => f === field);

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
  /** What a work order that gives none of a choice gets, or null to leave it out. */
  blanks?: Partial<Record<ImportChoiceField, string | null>>;
  /** The types of new assets. Without it they come in with none. */
  types?: ImportTypes;
  /** How new assets with no parent in the file get one. Without it they have none. */
  parents?: ImportParents;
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

export const isDateField = (field: unknown): boolean =>
  dateFields.includes(field);
const dateFields: readonly unknown[] = [
  "installed_on",
  "first_due",
  "last_done_on",
  "created_on",
  "due",
  "started_on",
  "completed_on",
  "closed_on",
];

/**
 * What the Admin can decide about this field's column: what each value
 * becomes, the order its dates are read in, or where its cells split.
 */
export function columnAnswer(
  kind: ImportKind,
  field: ImportField,
): "matches" | "choice" | "order" | "separator" | null {
  // A person's values are emails and wages, which nothing saves for reuse.
  if (kind === "person" || isSafetyField(field)) return null;
  if (dateFields.includes(field)) return "order";
  if (field === "attachments") return "separator";
  if (kind === "part")
    return field === "stock_unit" || siteFields.includes(field)
      ? "matches"
      : null;
  if (isChoiceField(field)) return "choice";
  if (kind !== "work_order") return "matches";
  if (personLinks.some((f) => f === field)) return "separator";
  return field === "asset" || field === "location" ? "matches" : null;
}

export const takesMatches = (kind: ImportKind, field: ImportField): boolean =>
  columnAnswer(kind, field) !== null;

/** The mapping as saved for the whole company, without what names one site's records. */
export function companyMapping({
  rules,
  types,
  parents,
  ...mapping
}: ImportMapping): ImportMapping {
  const kept = rules?.filter(
    ({ column }) => !siteFields.includes(mapping.columns[column]),
  );
  return {
    ...mapping,
    ...(kept?.length ? { rules: kept } : {}),
    ...(types?.rules.length ? { types: reusableTypes(types) } : {}),
    ...(parents ? { parents: { column: parents.column } } : {}),
  };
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
  /** Its name fits rules for several asset types. The Admin says which. */
  | { code: "type_unclear"; types: string[] }
  /** Its type is archived, or needs details an import can't give. A blank name is a type Hum doesn't have. */
  | { code: "type_unusable"; value: string }
  /** Its asset or meter is in the files and isn't coming in. */
  | {
      code: "link_error";
      field: ImportLink;
      parent: ImportRef;
      /** The other record's name, when the Admin left it out. */
      left_out?: string;
    }
  /** An undone import left it in Hum under this code, out of everyday lists. */
  | { code: "kept_undone"; value: string }
  | { code: "email_invalid" }
  /** Someone the Admin can't see here has this email, which says nothing of who or where. */
  | { code: "email_unavailable" }
  /** A name that is or holds an email address, which history would show to everyone. */
  | { code: "name_unusable" }
  /** Two people have this name, and the row has no email to tell them apart. */
  | { code: "name_ambiguous" }
  /** Only work orders that don't come in name this person. */
  | { code: "person_unused" }
  /** Someone a work order names can't come in. The people list says why. */
  | { code: "person_error"; field: (typeof personLinks)[number] }
  /** A cell that may name several people, and nobody has said where it splits. */
  | { code: "people_unsplit"; field: (typeof personLinks)[number] }
  /** A work order that gives no status, priority or work type. The Admin chooses one. */
  | { code: "choice_missing"; field: ImportChoiceField }
  /** A work order that names neither an asset nor a location. */
  | { code: "place_missing" }
  | { code: "asset_retired" | "asset_elsewhere"; value: string }
  | { code: "invalid_hours"; value: string }
  | { code: "rate_invalid" }
  | { code: "rates_differ" }
  /** Already in Hum with other values, which stay. Only in reports from before refreshes. */
  | { code: "differs"; differences: ImportDifference[] }
  /** Nobody changed it in Hum since it came in. `revived` is one an undone import had kept. */
  | { code: "refreshed"; revived: boolean; differences: ImportDifference[] }
  /** Edited in Hum since it came in, so all of it stays. No differences when Hum and the file agree. */
  | ({ code: "edited"; differences: ImportDifference[] } & ImportEdit)
  /**
   * The old number is one from `batch`, and `value` is that record's code, but
   * another list of the same system gave it, or a file nobody has said is one.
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

/** The files an Admin supplied beside the import, held on the server until it runs. */
export interface ImportSupply {
  id: string;
  /** How many were sent, so files Hum has lost since are never passed over. */
  files: number;
}

/** A file name a record's row gives, by the record's place in `outcomes`. */
export interface ImportFileRef {
  outcome: number;
  name: string;
}

export const importFileRefusals = [
  "invalid",
  "empty",
  "file_too_large",
  "unsupported",
  "unreadable",
] as const;
export type ImportFileRefusal = (typeof importFileRefusals)[number];

/** What came of the photos and documents (Import rule 22). None of it stops the import. */
export interface ImportAttachments {
  max_file_bytes: number;
  matched: ImportFileRef[];
  /** Named by a row and not supplied, or not a name a file can have. */
  missing: (ImportFileRef & { invalid?: true })[];
  /** Supplied but left out because the row was held or the content was already present. */
  not_new: ImportFileRef[];
  links: ImportFileRef[];
  extra: { path: string; size: number }[];
  ambiguous: { name: string; files: string[]; outcomes: number[] }[];
  rejected: {
    path: string;
    size: number;
    reason: ImportFileRefusal;
    outcomes: number[];
  }[];
}

/** Why the supplied files can't be used as they are. */
export const importSupplyProblems = [
  /** Hum no longer holds what was sent: they are sent again. */
  "gone",
  "too_large",
  /** Other imports hold all the room there is. */
  "full",
  /** Not a ZIP Hum can open. */
  "unreadable",
] as const;
export type ImportSupplyProblem = (typeof importSupplyProblems)[number];

/** `PUT /api/sites/:siteId/imports/attachments/:id`: one file of the supply. */
export interface ImportFileSent {
  max_file_bytes: number;
  /** Only its size was sent, and it fits, so Hum wants its bytes. */
  send: boolean;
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
  missing: ImportMissing[];
  /** What each file was read as. Not there for the one-file request, which can't say. */
  read_as?: ImportReadAs[];
  /** Only with files supplied, or a column that names them. */
  attachments?: ImportAttachments;
  /** Names exactly this plan. The import runs only if it still holds. */
  digest: string;
}

/** The system one file or sheet was read as, for the Admin to see before it comes in. */
export interface ImportReadAs {
  source: string;
  kinds: ImportKind[];
  /** The import and file it continues, as the Admin said. Null for a system new to Hum. */
  continues: { import: ImportBatchName; file: string | null } | null;
  /**
   * That system's files: those Hum already has, oldest import first, or for a
   * new one those that came with it, this one too.
   */
  files: string[];
}

/** A system, and where it has several the list of one, that a file could be from. */
export interface ImportSourceOption {
  import: ImportBatchName;
  /** To send as `continues_file`. Null stands for all of an earlier import's files as one system. */
  file: string | null;
  /** Every file Hum has from that system, oldest import first. */
  files: string[];
  /** What Hum has from it. A system can still get its first records of another kind. */
  kinds: ImportKind[];
  /** Whether the file's columns are those of one it already has. */
  fits: boolean;
}

export interface ImportSourceQuestion {
  source: string;
  kinds: ImportKind[];
  /** If it is new to Hum, it needs a `system`: it isn't the only file that could start one. */
  group: boolean;
  /** The only one its columns fit. Hum never uses it unasked. */
  suggested: { import: ImportBatchName; file: string | null } | null;
  could_be: ImportSourceOption[];
}

/**
 * The files that have to say which system they are from, or whose answer
 * doesn't work any more, by name. Nothing was planned or saved.
 */
export interface ImportSourcesNeeded {
  error: "sources_needed";
  files: ImportSourceQuestion[];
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
  /** No longer sent: `sources_needed` took its place. It goes once the web drops it. */
  | { error: "source_unclear"; batches: ImportBatchName[] }
  /**
   * The file it is said to continue has none of its old numbers, and other
   * columns. Under a new ID heading, only files of that source with the same
   * ID column count.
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
      /** The selected import stays in batch. This is where heading was read. */
      previous?: NonNullable<ImportReadAs["continues"]>;
      context?: string;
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
  | ImportSourcesNeeded
  | { error: "attachments"; problem: ImportSupplyProblem }
  /** The site changed since the preview, so this is the new one. Nothing was saved. */
  | { error: "preview_changed"; preview: ImportPreview }
  | { error: "nothing_new" }
  /** The name for these saved matches is used. Nothing was saved. */
  | { error: "matches_taken"; name?: string }
  /** The set to update changed since it was read: as it is now, or null when it is gone. Nothing was saved. */
  | { error: "matches_changed"; id: string; set: SavedMatches | null }
  /** The proposals named don't belong to these files at this site. Nothing was saved. */
  | { error: "proposals_mismatch" }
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
  attachments?: ImportAttachments;
  outcomes: ImportBatchOutcome[];
  missing: ImportMissing[];
  /** As its preview said. Not there for an import from before Hum asked. */
  read_as?: ImportReadAs[];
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

/** A Retired asset, a record of the same import that a kept one links to, a person invited since, or a Cancelled work order. */
export const importKeptReasons = [
  "retired",
  "linked",
  "invited",
  "cancelled",
] as const;
export type ImportKeptReason = (typeof importKeptReasons)[number];

export interface ImportKept {
  kind?: ImportKind;
  /** The place the same undo kept with this asset. */
  location?: string;
  id: string;
  /** Null for a person. */
  code: string | null;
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
  "pm_coverage_exception",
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
  "machine_signal",
  "meter_reading",
  "meter_decision",
  "pm_cycle_outcome",
  /** Work, comments or anything else recorded on an imported work order. It counts and names the orders. */
  "work_order_use",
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
      /** Photos and documents it attached that nobody has changed since. */
      attachments?: number;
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
/** Room for the name of a file and its sheet. */
export const MAX_IMPORT_SYSTEM_KEY = 300;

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
  const { blanks } = value;
  if (blanks !== undefined) {
    if (kind !== "work_order" || !isObject(blanks)) return null;
    mapping.blanks = {};
    for (const [field, to] of Object.entries(blanks)) {
      if (
        !isChoiceField(field) ||
        !importChoiceFields.some((f) => f === field) ||
        !(to === null || isChoice(field, to))
      )
        return null;
      mapping.blanks[field] = to;
    }
  }
  if (value.types !== undefined) {
    const types = kind === "asset" ? readImportTypes(value.types) : null;
    if (!types) return null;
    mapping.types = types;
  }
  if (value.parents !== undefined) {
    const parents =
      kind === "asset" ? readImportParents(value.parents, mapping) : null;
    if (!parents) return null;
    mapping.parents = parents;
  }
  if (value.rules === undefined) return mapping;
  if (!Array.isArray(value.rules)) return null;
  const rules: ColumnRule[] = [];
  const seen = new Set<number>();
  for (const rule of value.rules) {
    if (!isObject(rule)) return null;
    const { column, order, matches, separator } = rule;
    if (
      !isPosition(column) ||
      !columns[column] ||
      seen.has(column) ||
      Object.keys(rule).length !== 2
    )
      return null;
    seen.add(column);
    const field = columns[column];
    const answer = columnAnswer(kind, field);
    if (answer === null) return null;
    if (answer === "separator") {
      const known = separators.find((s) => s === separator);
      if (!known) return null;
      rules.push({ column, separator: known });
    } else if (answer === "order") {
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
    refreshed: amount(counts.refreshed ?? 0, `${path}.refreshed`),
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
  const differences = () =>
    list(reason.differences, `${path}.differences`).map((entry) => {
      const difference = object(entry, `${path}.differences`);
      return {
        field: oneOf(allFields, difference.field, `${path}.field`),
        hum: strOrNull(difference.hum, `${path}.hum`),
        file: strOrNull(difference.file, `${path}.file`),
        ...(difference.text === true && { text: true as const }),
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
    case "unit_missing":
    case "missing_cost":
    case "balance_out_of_range":
    case "email_invalid":
    case "email_unavailable":
    case "name_unusable":
    case "name_ambiguous":
    case "rate_invalid":
    case "rates_differ":
    case "person_unused":
    case "place_missing":
      return { code: reason.code };
    case "person_error":
    case "people_unsplit":
      return {
        code: reason.code,
        field: oneOf(personLinks, reason.field, `${path}.field`),
      };
    case "choice_missing":
      return {
        code: reason.code,
        field: oneOf(importChoiceFields, reason.field, `${path}.field`),
      };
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
    case "type_unclear":
      return { code: reason.code, types: texts(reason.types, `${path}.types`) };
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
    case "child_elsewhere":
    case "asset_elsewhere":
    case "invalid_hours":
    case "type_unusable":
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
function parseAttachments(value: unknown): ImportAttachments {
  const path = "attachments";
  const report = object(value, path);
  const refs = (value: unknown) =>
    list(value, path).map((entry) => {
      const ref = object(entry, path);
      return {
        outcome: position(ref.outcome, path),
        name: str(ref.name, path),
        ...(ref.invalid === true && { invalid: true as const }),
      };
    });
  const outcomes = (value: unknown) =>
    list(value, path).map((at) => position(at, path));
  const file = (entry: unknown) => {
    const { path: name, size } = object(entry, path);
    return { path: str(name, path), size: amount(size, path) };
  };
  return {
    max_file_bytes: amount(report.max_file_bytes, path),
    matched: refs(report.matched),
    missing: refs(report.missing),
    not_new: refs(report.not_new ?? []),
    links: refs(report.links),
    extra: list(report.extra, path).map(file),
    ambiguous: list(report.ambiguous, path).map((entry) => {
      const group = object(entry, path);
      return {
        name: str(group.name, path),
        files: texts(group.files, path),
        outcomes: outcomes(group.outcomes),
      };
    }),
    rejected: list(report.rejected, path).map((entry) => {
      const refused = object(entry, path);
      return {
        ...file(entry),
        reason: oneOf(importFileRefusals, refused.reason, path),
        outcomes: outcomes(refused.outcomes),
      };
    }),
  };
}

const attachmentsOf = ({ attachments }: Record<string, unknown>) =>
  attachments == null ? {} : { attachments: parseAttachments(attachments) };

export function parseImportFileSent(body: unknown): ImportFileSent {
  const sent = object(body, "sent");
  return {
    max_file_bytes: amount(sent.max_file_bytes, "max_file_bytes"),
    send: sent.send === true,
  };
}

/** Reads the supply an import names: undefined for none, null when it isn't one. */
export function readImportSupply(
  value: unknown,
): ImportSupply | null | undefined {
  if (value === undefined) return undefined;
  if (!isObject(value) || Object.keys(value).length !== 2) return null;
  const { id, files } = value;
  return isUuid(id) && isPosition(files) && files > 0
    ? { id: id.toLowerCase(), files }
    : null;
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
    missing: parseMissing(preview.missing ?? []),
    ...readAs(preview.read_as),
    ...attachmentsOf(preview),
    digest: str(preview.digest, "digest"),
  };
}

const parseKinds = (value: unknown, path: string): ImportKind[] =>
  list(value, path).map((kind) => oneOf(importKinds, kind, path));

/** An import, and which of its files. */
export function parseImportFile(value: unknown, path: string) {
  const at = object(value, path);
  return {
    import: parseBatchName(at.import, `${path}.import`),
    file: strOrNull(at.file, `${path}.file`),
  };
}

const readAs = (value: unknown): { read_as?: ImportReadAs[] } =>
  value === undefined
    ? {}
    : {
        read_as: list(value, "read_as").map((entry) => {
          const file = object(entry, "read_as");
          return {
            source: str(file.source, "read_as.source"),
            kinds: parseKinds(file.kinds, "read_as.kinds"),
            continues:
              file.continues === null
                ? null
                : parseImportFile(file.continues, "read_as.continues"),
            files: texts(file.files, "read_as.files"),
          };
        }),
      };

/** Reads a `sources_needed` refusal. */
export function parseImportSourcesNeeded(body: unknown): ImportSourcesNeeded {
  const refusal = object(body, "refusal");
  return {
    error: oneOf(["sources_needed"], refusal.error, "error"),
    files: list(refusal.files, "files").map((entry) => {
      const file = object(entry, "files");
      return {
        source: str(file.source, "files.source"),
        kinds: parseKinds(file.kinds, "files.kinds"),
        group: bool(file.group, "files.group"),
        suggested:
          file.suggested === null
            ? null
            : parseImportFile(file.suggested, "files.suggested"),
        could_be: list(file.could_be, "could_be").map((option) => {
          const its = object(option, "could_be");
          return {
            ...parseImportFile(its, "could_be"),
            files: texts(its.files, "could_be.files"),
            kinds: parseKinds(its.kinds, "could_be.kinds"),
            fits: bool(its.fits, "could_be.fits"),
          };
        }),
      };
    }),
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
              ...(readSystemChoice(source) ?? unreadable(path)),
              ...(source.first_import === undefined
                ? {}
                : {
                    first_import:
                      source.first_import === null
                        ? null
                        : recordId(source.first_import, path),
                  }),
              ...(source.first_system === undefined
                ? {}
                : {
                    first_system: strOrNull(source.first_system, path),
                  }),
              ...(source.first_file === undefined
                ? {}
                : {
                    first_file: strOrNull(source.first_file, path),
                  }),
              ...(source.links_by_number === undefined
                ? {}
                : {
                    links_by_number: parseKinds(source.links_by_number, path),
                  }),
              ...(source.confirmed_id_column === undefined
                ? {}
                : {
                    confirmed_id_column:
                      readConfirmedIdColumn(source, headers.length) ??
                      unreadable(path),
                  }),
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
    ...attachmentsOf(report),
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
    ...readAs(report.read_as),
    kept: list(report.kept, "kept").map((entry) => {
      const kept = object(entry, "kept");
      return {
        ...(kept.kind !== undefined && {
          kind: oneOf(importKinds, kept.kind, "kept.kind"),
        }),
        id: recordId(kept.id, "kept.id"),
        code: strOrNull(kept.code, "kept.code"),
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
        ...(undo.attachments !== undefined && {
          attachments: amount(undo.attachments, "attachments"),
        }),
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
            ...(by.work_order !== undefined && {
              work_order: amount(by.work_order, "work_order"),
            }),
            kept_locations: amount(by.kept_locations, "kept_locations"),
          },
        }),
        kept: {
          retired: amount(kept.retired, "kept.retired"),
          linked: amount(kept.linked, "kept.linked"),
          invited: amount(kept.invited, "kept.invited"),
          cancelled: amount(kept.cancelled, "kept.cancelled"),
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

/**
 * What a source's choices say of its system, or null when they contradict each
 * other: a file goes with an import's id, and a key with `continues: null`.
 */
export function readSystemChoice(
  choice: Record<string, unknown>,
): Pick<SourceChoices, "continues" | "continues_file" | "system"> | null {
  const { continues, continues_file, system } = choice;
  if (continues !== undefined && continues !== null && !isUuid(continues))
    return null;
  if (
    continues_file !== undefined &&
    !(
      typeof continues === "string" &&
      (continues_file === null ||
        (typeof continues_file === "string" && continues_file !== ""))
    )
  )
    return null;
  if (
    system !== undefined &&
    !(
      continues === null &&
      typeof system === "string" &&
      system.trim() !== "" &&
      [...system].length <= MAX_IMPORT_SYSTEM_KEY &&
      !system.includes("\0")
    )
  )
    return null;
  return {
    ...(continues === undefined ? {} : { continues }),
    ...(continues_file === undefined ? {} : { continues_file }),
    ...(system === undefined ? {} : { system }),
  };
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
