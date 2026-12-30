import {
  type ImportKind,
  type ImportReason,
  type ImportResult,
  type ImportSelection,
  type ImportSupply,
  type ImportUpload,
  importKinds,
  importResults,
} from "./import.ts";
import {
  amount,
  bool,
  list,
  object,
  oneOf,
  str,
  strOrNull,
  unreadable,
} from "./parse.ts";

/** Why a record in error waits: on another record, or on something the file doesn't have. */
export const importErrorStates = ["blocked", "missing"] as const;
export type ImportErrorState = (typeof importErrorStates)[number];

/**
 * Each kind of decision an import can still wait for, and what it has to name.
 * `many`: one entry can stand for several of the page's own count.
 */
export const importDecisionNames = {
  header_row: { kind: false, column: false, many: false },
  /** Which saved matches to use. */
  matches: { kind: false, column: false, many: false },
  kind: { kind: false, column: false, many: false },
  /** The kind column, with a value that has no kind yet. */
  split: { kind: false, column: true, many: false },
  /** Which system the file is from. */
  source: { kind: false, column: false, many: false },
  /** Whether a renamed column still holds the same IDs. */
  same_ids: { kind: false, column: false, many: false },
  identify: { kind: true, column: false, many: false },
  column: { kind: true, column: true, many: false },
  date_order: { kind: true, column: true, many: false },
  /** A column's values with no match yet. */
  values: { kind: true, column: true, many: true },
  bin: { kind: true, column: false, many: true },
  unit: { kind: true, column: false, many: false },
  blanks: { kind: true, column: false, many: false },
  meter_kind: { kind: true, column: false, many: false },
  people: { kind: true, column: false, many: false },
  /** Rules for asset types, and assets that two rules fit. */
  types: { kind: true, column: false, many: true },
  parents: { kind: true, column: false, many: false },
} as const satisfies Record<
  string,
  { kind: boolean; column: boolean; many: boolean }
>;
export type ImportDecisionName = keyof typeof importDecisionNames;
export const importDecisionWhats = Object.keys(
  importDecisionNames,
) as ImportDecisionName[];

/** One decision the review page still asks for. It holds no word of a file. */
export type ImportOpenDecision = {
  [W in ImportDecisionName]: {
    /** `f2s1`: the first sheet of the second file, by their places in the request. */
    sheet: string;
    what: W;
    kind: (typeof importDecisionNames)[W]["kind"] extends true
      ? ImportKind
      : null;
    column: (typeof importDecisionNames)[W]["column"] extends true
      ? number
      : null;
    count: (typeof importDecisionNames)[W]["many"] extends true ? number : 1;
  };
}[ImportDecisionName];

export interface ImportRecordLink {
  /** Its place in the preview's or report's `outcomes`. */
  position: number;
  rows: { source: string | null; row: number }[];
  record_id: string | null;
}

/** The records that match every one of these that isn't null. */
export interface ImportRecordsCategory {
  about: "records";
  result: ImportResult;
  state: ImportErrorState | null;
  reason: ImportReason["code"] | null;
  kind: ImportKind | null;
}

/** `by_hand`: whatever is open on the columns Hum keeps from the AI. The other types leave those out. */
export interface ImportDecisionsCategory {
  about: "decisions";
  what: "all" | "by_hand" | ImportDecisionName;
}

/**
 * One thing Hum can count, in Hum's own names. This is all the AI gets, so
 * nothing here may depend on a file, a review or a report.
 */
export type ImportAskCategory = {
  /** Its names joined, as `error.missing`. */
  id: string;
  /** An answer that leaves it out would mislead. */
  required: boolean;
} & (ImportRecordsCategory | ImportDecisionsCategory);

/** What Hum adds to a category. It never goes to the AI. */
export type ImportFact = { count: number; needs_person: boolean } & (
  | (Extract<ImportAskCategory, { about: "records" }> & {
      /** At most the first 20. The page's own filter shows the rest. */
      links: ImportRecordLink[];
    })
  | (Extract<ImportAskCategory, { about: "decisions" }> & {
      links: ImportOpenDecision[];
    })
);

/** `POST /api/sites/:siteId/imports/ask`: a question about files not imported yet. */
export interface ImportAskRequest {
  question: string;
  /** The `import_disclosure` of the AI settings the person was shown. */
  disclosure: string;
  /** Every file still open. Hum reads them itself and sends nothing of them. */
  files: (ImportUpload & { sources: ImportAskSheet[] })[];
  /** Every decision the page still counts, once each. */
  open: ImportOpenDecision[];
  /** The preview on screen. Null while the choices are too few for one. */
  plan: ImportAskPlan | null;
}

export interface ImportAskSheet {
  sheet: string | null;
  /** Null until the person says which row holds the headings. */
  header_row: number | null;
  /** They match it themselves or with saved matches, so the AI saw none of it. */
  by_hand?: boolean;
}

export interface ImportAskPlan {
  /** The preview's own. An answer about any other preview is never given. */
  digest: string;
  /** For each file, in order, what an import of it would send. */
  sources: ImportSelection[][];
  attachments?: ImportSupply;
}

export type ImportAskRead =
  /** The AI chose which facts, and their order. Hum counted them, and the page words them. */
  | {
      outcome: "answered";
      written_by: "ai";
      facts: ImportFact[];
      /** What else is above zero. The page says so, or the answer could mislead. */
      not_chosen: ImportFact[];
    }
  /** `show`: the nearest facts Hum has, with their links. Empty when it has none. */
  | { outcome: "unsupported"; show: ImportFact[] }
  /** AI, Ask Hum or import matching is off at the site, or no provider is ready. */
  | { outcome: "ai_off" }
  /** The provider or what goes to it isn't what the person was shown. Nothing was sent. */
  | { outcome: "not_disclosed" }
  /** The import, or the site's records behind it, isn't what the page showed. */
  | { outcome: "changed" }
  /** The import was undone, so its counts no longer say what is in Hum. */
  | { outcome: "undone" }
  /** No usable answer. Only the person asks again. */
  | { outcome: "try_again"; why: ImportAskFailure };

export const importAskFailures = [
  "unreachable",
  "timed_out",
  "cancelled",
  "bad_status",
  /** Also a reply with anything but ids Hum sent, or without a required one. */
  "unreadable_reply",
] as const;
export type ImportAskFailure = (typeof importAskFailures)[number];

export type ImportAskError = {
  error: "bad_request" | "not_found" | "role_refused";
};

const orNull = <T>(value: unknown, read: (value: unknown) => T): T | null =>
  value === null ? null : read(value);

const isWhole = (value: unknown): value is number => Number.isInteger(value);

/** One open decision, or null when it names what its type doesn't have. */
export function readOpenDecision(value: unknown): ImportOpenDecision | null {
  if (typeof value !== "object" || value === null) return null;
  const { sheet, what, kind, column, count } = value as Record<string, unknown>;
  if (
    typeof sheet !== "string" ||
    typeof what !== "string" ||
    !Object.hasOwn(importDecisionNames, what)
  )
    return null;
  const names = importDecisionNames[what as ImportDecisionName];
  return (names.kind ? importKinds.some((k) => k === kind) : kind === null) &&
    (names.column ? isWhole(column) && column >= 0 : column === null) &&
    isWhole(count) &&
    (names.many ? count >= 1 : count === 1)
    ? ({ sheet, what, kind, column, count } as ImportOpenDecision)
    : null;
}

function parseFact(value: unknown): ImportFact {
  const fact = object(value, "fact");
  const shared = {
    id: str(fact.id, "fact.id"),
    required: bool(fact.required, "fact.required"),
    count: amount(fact.count, "fact.count"),
    needs_person: bool(fact.needs_person, "fact.needs_person"),
  };
  if (fact.about === "decisions")
    return {
      ...shared,
      about: "decisions",
      what: oneOf(
        fact.what,
        ["all", "by_hand", ...importDecisionWhats],
        "fact.what",
      ),
      links: list(fact.links, "fact.links").map(
        (link) => readOpenDecision(link) ?? unreadable("fact.links"),
      ),
    };
  if (fact.about !== "records") return unreadable("fact.about");
  return {
    ...shared,
    about: "records",
    result: oneOf(fact.result, importResults, "fact.result"),
    state: orNull(fact.state, (v) => oneOf(v, importErrorStates, "fact.state")),
    // A page words only the codes it knows.
    reason: strOrNull(fact.reason, "fact.reason") as ImportReason["code"],
    kind: orNull(fact.kind, (v) => oneOf(v, importKinds, "fact.kind")),
    links: list(fact.links, "fact.links").map((value) => {
      const link = object(value, "fact.link");
      return {
        position: amount(link.position, "link.position"),
        rows: list(link.rows, "link.rows").map((value) => {
          const row = object(value, "link.row");
          return {
            source: strOrNull(row.source, "link.source"),
            row: amount(row.row, "link.row"),
          };
        }),
        record_id: strOrNull(link.record_id, "link.record_id"),
      };
    }),
  };
}

export function parseImportAsk(body: unknown): ImportAskRead {
  const read = object(body, "ask");
  const facts = (value: unknown) => list(value, "facts").map(parseFact);
  switch (read.outcome) {
    case "answered":
      if (read.written_by !== "ai") return unreadable("written_by");
      return {
        outcome: "answered",
        written_by: "ai",
        facts: facts(read.facts),
        not_chosen: facts(read.not_chosen),
      };
    case "unsupported":
      return { outcome: "unsupported", show: facts(read.show) };
    case "try_again":
      return {
        outcome: "try_again",
        why: oneOf(read.why, importAskFailures, "why"),
      };
    case "ai_off":
    case "not_disclosed":
    case "changed":
    case "undone":
      return { outcome: read.outcome };
    default:
      return unreadable("outcome");
  }
}
