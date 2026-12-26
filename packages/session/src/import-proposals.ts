import type {
  ImportError,
  ImportKind,
  ImportMapping,
  ImportSplit,
  ImportUpload,
  importFields,
} from "./import.ts";
import type { ImportFileProblem } from "./import-csv.ts";

/** The systems a file may look like it came from (Import rules 9 and 23): the ones the spec names. */
// i18n-ignore: product names, the same in every language
export const importSystems = ["Atlas CMMS", "MaintainX", "UpKeep"] as const;
export type ImportSystem = (typeof importSystems)[number];

/** The system a file looks like it came from. `reason` is the AI's own words, as in `ImportProposalOf`. */
export interface ImportSystemHint {
  name: ImportSystem;
  reason: string;
}

/** A field with its kind, as a proposal names it: `asset.name`. */
export type ImportFieldWord = {
  [K in ImportKind]: `${K}.${(typeof importFields)[K][number]}`;
}[ImportKind];

/** One sheet of a file, with what the person has chosen for it so far. */
export interface ImportProposalSource {
  sheet: string | null;
  /** Null until they say which row holds the headings. */
  header_row: number | null;
  /** The kinds they confirmed. They win over the AI's. */
  kinds?: ImportKind[];
  /** Nothing of the sheet is sent. */
  skip?: "by_hand" | "left_out";
  /** The saved matches to use, which must fit the sheet's headings. Nothing of the sheet is sent. */
  matches?: string;
}

/** `POST /api/sites/:siteId/imports/proposals`: every sheet of every file, once each. */
export interface ImportProposalsRequest {
  /** Made on the client, so a request sent twice asks the AI once. */
  id: string;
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
  /** Null when Hum didn't ask about it. */
  proposal: ImportProposalOf<ImportFieldWord> | null;
  /** Why Hum kept it from the AI. A person maps it. */
  manual: "procedure" | "unreadable" | null;
}

export interface ImportProposalSheet {
  id: string;
  sheet: string | null;
  header_row: number | null;
  state: "asked" | "mapped" | "by_hand" | "left_out" | "unreadable";
  /** Set when `unreadable`. `no_header`: nobody chose a heading row. */
  problem: ImportFileProblem["problem"] | null;
  confirmed: ImportKind[];
  /** Null when Hum didn't ask, or the person had confirmed the kinds. */
  kinds: ImportProposalOf<ImportKind> | null;
  split: ImportProposedSplit | null;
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

/** Nothing was sent, and trying again won't change that. */
export const importByHandReasons = [
  "ai_off",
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
