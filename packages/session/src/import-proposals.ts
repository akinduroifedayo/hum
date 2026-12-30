import {
  type ImportError,
  type ImportKind,
  type ImportMapping,
  type ImportSplit,
  type ImportUpload,
  importFields,
} from "./import.ts";
import type { ImportFileProblem } from "./import-csv.ts";
import {
  amount,
  bool,
  list,
  object,
  str,
  strOrNull,
  unreadable,
} from "./parse.ts";

/** The systems a file may look like it came from (Import rules 9 and 23): the ones the spec names. */
// i18n-ignore: product names, the same in every language
export const importSystems = ["Atlas CMMS", "MaintainX", "UpKeep"] as const;
export type ImportSystem = (typeof importSystems)[number];

/** The system a file looks like it came from. `reason` is the AI's own words, as in `ImportProposalOf`. */
export interface ImportSystemHint {
  name: ImportSystem;
  reason: string;
}

/**
 * The kinds and fields Hum names to the AI, and all it may propose. An import
 * also takes meters and PMs, which a person maps (#1484). A kind added to
 * `importFields` stays out until it is named here.
 */
export const importAiFields = {
  location: importFields.location,
  asset: importFields.asset,
  part: importFields.part,
  person: importFields.person,
} as const satisfies Partial<Record<ImportKind, readonly string[]>>;
export type ImportAiKind = keyof typeof importAiFields;
export const importAiKinds = Object.keys(importAiFields) as ImportAiKind[];
export const isImportAiKind = (kind: string): kind is ImportAiKind =>
  importAiKinds.some((known) => known === kind);

/** A field with its kind, as a proposal names it: `asset.name`. */
export type ImportFieldWord = {
  [K in ImportAiKind]: `${K}.${(typeof importFields)[K][number]}`;
}[ImportAiKind];

/** Local review only. These words are never part of the provider vocabulary. */
export const pmScheduleWords = [
  "pm.title",
  "pm.asset",
  "pm.mode",
  "pm.interval_days",
  "pm.first_due",
  "pm.last_done_on",
  "pm.meter",
  "pm.meter_interval",
  "pm.last_done_reading",
] as const satisfies readonly `pm.${(typeof importFields.pm)[number]}`[];
export type PmScheduleWord = (typeof pmScheduleWords)[number];

/**
 * The fields whose words the AI may match to Hum's own, for a column a person
 * mapped to one. Each is a field `takesMatches` allows.
 */
export const importValueFields = [
  "part.stock_unit",
  "meter.meter_kind",
  "pm.mode",
  "pm.interval_days",
] as const;
export type ImportValueField = (typeof importValueFields)[number];

/** One word of a column, and what it means if the column fills `field`. */
export interface ImportProposedValue {
  group: "needs_a_look";
  field: ImportValueField;
  /** The cells that say it, each spelling once. */
  from: string[];
  to: string;
  reason: string;
}

/** A name with these words in it is of this type. Hum checks every row itself. */
export interface ImportProposedType {
  group: "needs_a_look";
  contains: string;
  type: { id: string; name: string };
  reason: string;
  /** The ids of the sheets it is for: those whose asset names have the word. */
  sheets: string[];
}

/** The column whose names or numbers show what each asset is part of. Hum finds the parents. */
export interface ImportProposedParents {
  group: "needs_a_look";
  column: number;
  reason: string;
}

/** One sheet of a file, with what the person has chosen for it so far. */
export interface ImportProposalSource {
  sheet: string | null;
  /** Null until they say which row holds the headings. */
  header_row: number | null;
  /** The kinds they confirmed. They win over the AI's. */
  kinds?: ImportAiKind[];
  /** Nothing of the sheet is sent. */
  skip?: "by_hand" | "left_out";
  /** The saved matches to use, which must fit the sheet's headings. Nothing of the sheet is sent. */
  matches?: string;
}

/** `POST /api/sites/:siteId/imports/proposals`: every sheet of every file, once each. */
export interface ImportProposalsRequest {
  /** Made on the client, so a request sent twice asks the AI once. */
  id: string;
  /** The `import_disclosure` of the AI settings the person was shown. */
  disclosure: string;
  /** What the page that showed it says is sent: its own `saidToSend("import_matching")`. */
  sends: [field: string, label: string][];
  files: (ImportUpload & { sources: ImportProposalSource[] })[];
}

/**
 * What a person decides about one proposal. Hum never says it is sure.
 * `reason` is the AI's own words. A screen shows it as plain text, marked as AI.
 */
export type ImportProposalOf<T> =
  | { group: "needs_a_look"; values: T[]; reason: string }
  | { group: "cant_place" };

/** A column whose every filled cell is a word for a kind of record, found by Hum itself. */
export interface ImportProposedSplit extends ImportSplit {
  group: "needs_a_look";
  /** Rows with no value there. An import needs the person's choice for them. */
  blank: number;
  /** Hum's own, not the AI's: the screen words it. */
  reason: "kind_words";
}

export interface ImportProposalColumn {
  index: number;
  id: string;
  heading: string;
  proposal: ImportProposalOf<ImportFieldWord | PmScheduleWord> | null;
  /** Hum proposed this field locally and didn't dispatch the heading. */
  localOnly?: true;
  /** What its words mean, for each field a person may map it to. */
  values: ImportProposedValue[];
  /** Why Hum kept it from the AI. A person maps it. */
  manual: "procedure" | "unreadable" | null;
  /**
   * One of its cells holds an instruction, so nothing proposed uses it, as with
   * a `procedure` (Import rule 25).
   */
  held?: true;
}

export interface ImportProposalSheet {
  id: string;
  sheet: string | null;
  header_row: number | null;
  state: "asked" | "mapped" | "by_hand" | "left_out" | "unreadable";
  /** Set when `unreadable`. `no_header`: nobody chose a heading row. */
  problem: ImportFileProblem["problem"] | null;
  confirmed: ImportAiKind[];
  /** Null when Hum didn't ask, or the person had confirmed the kinds. */
  kinds: ImportProposalOf<ImportAiKind | "pm"> | null;
  split: ImportProposedSplit | null;
  /** For the assets of the sheet. */
  parents: ImportProposedParents | null;
  /** The saved matches, when `mapped`. */
  mapped: { mappings: ImportMapping[]; split?: ImportSplit } | null;
  /** Every column once, or none when Hum couldn't read the headings. */
  columns: ImportProposalColumn[];
}

export interface ImportProposalFile {
  id: string;
  /** A hint for reading the columns. It sets nothing. */
  system: ImportSystemHint | null;
  sheets: ImportProposalSheet[];
}

/** What a screen offers next. Both are false only when going on needs another file or access. */
export interface ImportProposalOffer {
  try_again: boolean;
  by_hand: boolean;
}

/**
 * Trying again won't help. Except `ai_off`, each says this request sent nothing,
 * and nothing about an earlier one with the same id: that may have been sent.
 */
export const importByHandReasons = [
  "ai_off",
  /** Where it goes or what is sent is no longer what the person was shown. */
  "changed",
  "nothing_to_send",
  "too_large",
  "malformed",
] as const;

/** No answer to use. Nothing is stored, so the same id can ask again. */
export const importTryAgainReasons = [
  "unavailable",
  "unreachable",
  "timed_out",
  "cancelled",
  "bad_status",
  "unreadable_reply",
  /** Another copy of this request was asking, and it got no answer. */
  "not_answered",
] as const;

export type ImportProposalsAnswer = {
  id: string;
  offer: ImportProposalOffer;
  /** Every file and sheet sent to Hum, whatever the outcome, so a person can go on by hand. */
  files: ImportProposalFile[];
  /** Rules for asset types, each for the sheets it names. None unless `outcome` is `proposals`. */
  types: ImportProposedType[];
} & (
  | {
      outcome: "proposals";
      why: null;
      /** Sent with the import, so Hum records what was decided about each. */
      proposals: string;
    }
  | {
      outcome: "by_hand";
      why: (typeof importByHandReasons)[number];
      proposals: null;
    }
  | {
      outcome: "try_again";
      why: (typeof importTryAgainReasons)[number];
      proposals: null;
    }
);

/** The sheets are left out when Hum couldn't read the files or the person lost access. */
export type ImportProposalsRefusal = Extract<
  ImportError,
  {
    error:
      | "bad_request"
      | "not_found"
      | "role_refused"
      | "file"
      | "matches_taken"
      | "id_taken";
  }
> & { offer: ImportProposalOffer; files: ImportProposalFile[] };

const oneOf = <T extends string>(
  known: readonly T[],
  value: unknown,
  path: string,
): T => known.find((word) => word === value) ?? unreadable(path);

const fieldWords = importAiKinds.flatMap((kind) =>
  importAiFields[kind].map((field) => `${kind}.${field}` as ImportFieldWord),
);

function proposalOf<T extends string>(
  value: unknown,
  known: readonly T[],
  path: string,
): ImportProposalOf<T> | null {
  if (value === null) return null;
  const { group, values, reason } = object(value, path);
  if (group === "cant_place") return { group };
  if (group !== "needs_a_look") return unreadable(path);
  return {
    group,
    values: list(values, path).map((word) => oneOf(known, word, path)),
    reason: str(reason, path),
  };
}

function splitOf(value: unknown): ImportProposedSplit | null {
  if (value === null) return null;
  const { group, column, choices, blank, reason } = object(value, "split");
  if (group !== "needs_a_look" || reason !== "kind_words")
    return unreadable("split");
  return {
    group,
    column: amount(column, "split.column"),
    choices: list(choices, "split.choices").map((choice) => {
      const { value: cell, kind } = object(choice, "split.choice");
      return {
        value: str(cell, "split.value"),
        kind: oneOf(importAiKinds, kind, "split.kind"),
      };
    }),
    blank: amount(blank, "split.blank"),
    reason,
  };
}

const proposed = (value: unknown, path: string) => {
  const found = object(value, path);
  return found.group === "needs_a_look"
    ? {
        found,
        said: {
          group: "needs_a_look" as const,
          reason: str(found.reason, path),
        },
      }
    : unreadable(path);
};

/** An answer from before Hum proposed values and parents has none. */
const valuesOf = (value: unknown): ImportProposedValue[] =>
  list(value ?? [], "column.values").map((v) => {
    const { found, said } = proposed(v, "column.values");
    const { field, from, to } = found;
    return {
      ...said,
      field: oneOf(importValueFields, field, "values.field"),
      from: list(from, "values.from").map((cell) => str(cell, "values.from")),
      to: str(to, "values.to"),
    };
  });

function parentsOf(value: unknown): ImportProposedParents | null {
  if (value === null || value === undefined) return null;
  const { found, said } = proposed(value, "sheet.parents");
  return { ...said, column: amount(found.column, "parents.column") };
}

const typesOf = (value: unknown): ImportProposedType[] =>
  list(value ?? [], "types").map((v) => {
    const { found, said } = proposed(v, "types");
    const { id, name } = object(found.type, "types.type");
    return {
      ...said,
      contains: str(found.contains, "types.contains"),
      type: { id: str(id, "type.id"), name: str(name, "type.name") },
      sheets: list(found.sheets, "types.sheets").map((id) =>
        str(id, "types.sheets"),
      ),
    };
  });

/** What a screen reads of a sheet. `mapped` stays out: the screen sent those matches itself. */
export type ImportProposedSheet = Omit<
  ImportProposalSheet,
  "mapped" | "problem" | "confirmed"
>;

function sheetOf(value: unknown): ImportProposedSheet {
  const sheet = object(value, "sheet");
  return {
    id: str(sheet.id, "sheet.id"),
    sheet: strOrNull(sheet.sheet, "sheet.sheet"),
    header_row:
      sheet.header_row === null
        ? null
        : amount(sheet.header_row, "sheet.header_row"),
    state: oneOf(
      ["asked", "mapped", "by_hand", "left_out", "unreadable"] as const,
      sheet.state,
      "sheet.state",
    ),
    kinds: proposalOf(
      sheet.kinds,
      [...importAiKinds, "pm"] as const,
      "sheet.kinds",
    ),
    split: splitOf(sheet.split),
    parents: parentsOf(sheet.parents),
    columns: list(sheet.columns, "sheet.columns").map((v) => {
      const column = object(v, "column");
      return {
        index: amount(column.index, "column.index"),
        id: str(column.id, "column.id"),
        heading: str(column.heading, "column.heading"),
        proposal: proposalOf(
          column.proposal,
          [...fieldWords, ...pmScheduleWords],
          "column.proposal",
        ),
        ...(column.localOnly === true && { localOnly: true as const }),
        values: valuesOf(column.values),
        manual:
          column.manual === null
            ? null
            : oneOf(
                ["procedure", "unreadable"] as const,
                column.manual,
                "column.manual",
              ),
        ...(column.held === true && { held: true as const }),
      };
    }),
  };
}

const systemOf = (value: unknown): ImportSystemHint | null => {
  if (value === null) return null;
  const { name, reason } = object(value, "system");
  return {
    name: oneOf(importSystems, name, "system.name"),
    reason: str(reason, "system.reason"),
  };
};

export function parseImportProposalOffer(value: unknown): ImportProposalOffer {
  const { try_again, by_hand } = object(value, "offer");
  return {
    try_again: bool(try_again, "offer.try_again"),
    by_hand: bool(by_hand, "offer.by_hand"),
  };
}

export interface ImportProposalsRead {
  id: string;
  offer: ImportProposalOffer;
  outcome: ImportProposalsAnswer["outcome"];
  why: ImportProposalsAnswer["why"];
  /** Sent with the import. Null unless `outcome` is `proposals`. */
  proposals: string | null;
  files: {
    /** Its place in the answer. Sent with the import, beside `proposals`. */
    id: string;
    system: ImportSystemHint | null;
    sheets: ImportProposedSheet[];
  }[];
  types: ImportProposedType[];
}

export function parseImportProposals(body: unknown): ImportProposalsRead {
  const answer = object(body, "answer");
  const outcome = oneOf(
    ["proposals", "by_hand", "try_again"] as const,
    answer.outcome,
    "outcome",
  );
  const proposals = strOrNull(answer.proposals, "proposals");
  if ((outcome === "proposals") !== (proposals !== null))
    return unreadable("proposals");
  return {
    id: str(answer.id, "id"),
    offer: parseImportProposalOffer(answer.offer),
    outcome,
    why:
      outcome === "proposals"
        ? null
        : oneOf(
            outcome === "by_hand" ? importByHandReasons : importTryAgainReasons,
            answer.why,
            "why",
          ),
    proposals,
    files: list(answer.files, "files").map((v) => {
      const file = object(v, "file");
      return {
        id: str(file.id, "file.id"),
        system: systemOf(file.system),
        sheets: list(file.sheets, "sheets").map(sheetOf),
      };
    }),
    types: typesOf(answer.types),
  };
}
