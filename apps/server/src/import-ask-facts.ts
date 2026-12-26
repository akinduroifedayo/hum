import { isDeepStrictEqual } from "node:util";
import {
  countImport,
  IMPORT_HEADER_ROWS,
  type ImportKind,
  type ImportOutcome,
  type ImportPreview,
  type ImportReason,
  type ImportReport,
  type ImportResult,
  type ImportTable,
  importKinds,
  importResults,
  importTable,
} from "@hum/session";
import { columnId, importAiInput, sheetId } from "./import-ai-input.ts";
import type { ImportAiUpload } from "./import-ai-sources.ts";

const MAX_QUESTION_CHARS = 300;
const MAX_LINKS = 20;

/** Why a record in error waits: on another record, or on something the file doesn't have. */
type ErrorState = "blocked" | "missing";

/** Every reason code that may leave Hum. */
const REASON_STATE: Record<ImportReason["code"], ErrorState | null> = {
  parent_error: "blocked",
  source_id_missing: "missing",
  name_missing: "missing",
  location_missing: "missing",
  unknown: "missing",
  left_out: null,
  rows_differ: null,
  source_id_ambiguous: null,
  extra_cells: null,
  too_long: null,
  unplaced: null,
  bad_date: null,
  ambiguous: null,
  parent_loop: null,
  parent_retired: null,
  parent_elsewhere: null,
  kept_undone: null,
  differs: null,
};

type RecordsAsked = ImportResult | ErrorState | "all";

/** All that Hum takes from a typed question. The question itself never leaves Hum. */
export type ImportQuestion =
  | { ask: RecordsAsked; kind: ImportKind | null }
  | { ask: "decisions" }
  | { ask: "row"; row: number };

// i18n-ignore: words matched in what a person types, never shown
const TOPICS: readonly [RegExp, RecordsAsked | "decisions"][] = [
  [/\bleft for (?:me|us)\b/g, "decisions"],
  [/\b(?:decide|decisions?|undecided)\b/g, "decisions"],
  [/\bleft out\b/g, "left_out"],
  [/\b(?:no change|unchanged)\b/g, "no_change"],
  [/\b(?:come|comes|coming|came) in\b/g, "all"],
  [/\bnew\b/g, "new"],
  [/\bskipped\b/g, "skipped"],
  [/\bblocked\b/g, "blocked"],
  // "Which assets are missing?" can mean ones not in this file, so it isn't answered.
  [/\bmissing (?:something|details|values?)\b/g, "missing"],
  [/\b(?:errors?|failed)\b/g, "error"],
];
const KIND_WORDS: Record<ImportKind, RegExp> = {
  location: /\blocations?\b/g,
  asset: /\bassets?\b/g,
};
// i18n-ignore: words matched in what a person types, never shown
const FILLER = new Set(
  `a an and any are be did do does had happened has have how i import in is many me
  need needs records rows show still the there this to was we were what which
  why will with`.split(/\s+/),
);

/** What a typed question asks of the import, or null rather than a guess. */
export function readImportQuestion(question: string): ImportQuestion | null {
  if (question.length > MAX_QUESTION_CHARS) return null;
  let rest = question.toLowerCase();
  const take = (words: RegExp): string[] => {
    const found = rest.match(words) ?? [];
    rest = rest.replace(words, " ");
    return found;
  };
  const rows = take(/\brow \d{1,7}\b/g).map((text) => Number(text.slice(4)));
  const asked = new Set(
    TOPICS.flatMap(([words, ask]) => (take(words).length > 0 ? [ask] : [])),
  );
  const kinds = importKinds.filter((kind) => take(KIND_WORDS[kind]).length > 0);
  const words = rest.match(/[\p{L}\p{M}\p{N}'’]+/gu) ?? [];
  if (!words.every((word) => FILLER.has(word))) return null;

  const [row] = rows;
  if (row !== undefined)
    // "Why is row 4 skipped?" may be wrong about row 4, so it isn't answered.
    return rows.length === 1 && asked.size === 0 && kinds.length === 0
      ? { ask: "row", row }
      : null;
  const [ask] = asked;
  const [kind = null] = kinds;
  if (!ask || asked.size > 1 || kinds.length > 1) return null;
  if (ask !== "decisions") return { ask, kind };
  return kind === null ? { ask } : null;
}

/** One decision the review page still asks for. */
export type ImportOpenDecision = {
  /** As `ImportSheetMatch.id`. */
  sheet: string;
} & (
  | {
      what: "header_row" | "unreadable" | "kind";
      kind: null;
      column: null;
      count: 1;
    }
  /** `column` is the kind column, with a value that has no kind yet. */
  | { what: "split"; kind: null; column: number; count: 1 }
  | { what: "identify"; kind: ImportKind; column: null; count: 1 }
  | {
      what: "column" | "date_order";
      kind: ImportKind;
      column: number;
      count: 1;
    }
  /** `count`: the column's values with no match yet. */
  | { what: "values"; kind: ImportKind; column: number; count: number }
);

/** What each decision has to name. The review comes from outside, so its type proves nothing. */
const DECISION_NAMES: Record<
  ImportOpenDecision["what"],
  { kind: boolean; column: boolean }
> = {
  header_row: { kind: false, column: false },
  unreadable: { kind: false, column: false },
  kind: { kind: false, column: false },
  split: { kind: false, column: true },
  identify: { kind: true, column: false },
  column: { kind: true, column: true },
  date_order: { kind: true, column: true },
  values: { kind: true, column: true },
};

/** The review as the person has it: their files, their choices and what Hum plans. */
export interface ImportReview {
  uploads: readonly ImportAiUpload[];
  /** Every decision the review page still counts, once each. Hum adds none of its own. */
  open: readonly ImportOpenDecision[];
  /** Null until the mapping is complete enough for one. */
  preview: ImportPreview | null;
}

export interface ImportRecordLink {
  /** Its place in the preview's or report's `outcomes`. */
  position: number;
  rows: { source: string | null; row: number }[];
  record_id: string | null;
}

/** One thing Hum counted, with links to what it counted. Only `sourceOf` decides what of it is sent. */
export type ImportFact = {
  id: string;
  count: number;
  /** An answer that leaves it out would mislead. */
  required: boolean;
  needs_person: boolean;
} & (
  | {
      /** The records that match every one of these that isn't null. */
      about: "records";
      result: ImportResult;
      state: ErrorState | null;
      reason: ImportReason["code"] | null;
      kind: ImportKind | null;
      /** At most the first 20. The filter above opens the rest. */
      links: ImportRecordLink[];
    }
  | {
      /** `by_hand`: whatever is open on the columns Hum keeps from the AI. */
      about: "decisions";
      what: "all" | "by_hand" | ImportOpenDecision["what"];
      kind: ImportKind | null;
      /** A column's heading as #1486 masks it. */
      header: string | null;
      links: ImportOpenDecision[];
    }
);

type RecordsFact = Extract<ImportFact, { about: "records" }>;
type Unnumbered<T> = T extends unknown ? Omit<T, "id"> : never;

const numbered = (facts: Unnumbered<ImportFact>[]): ImportFact[] =>
  facts.map((fact, at) => ({ id: `n${at + 1}`, ...fact }));

type Outcome = ImportOutcome & { record_id?: string | null };

interface Counted {
  result: ImportResult;
  state: ErrorState | null;
  reason: ImportReason["code"] | null;
  kind: ImportKind | null;
  link: ImportRecordLink;
}

function counted(
  outcomes: readonly Outcome[],
  only: ImportKind | null,
): Counted[] {
  return outcomes.map((outcome, position) => {
    const code = outcome.reason?.code;
    const reason = code && Object.hasOwn(REASON_STATE, code) ? code : null;
    return {
      result: outcome.result,
      state: outcome.result === "error" && reason ? REASON_STATE[reason] : null,
      reason,
      kind: outcome.kind ?? only,
      link: {
        position,
        rows:
          outcome.origins?.map(({ source, row }) => ({ source, row })) ??
          outcome.rows.map((row) => ({ source: null, row })),
        record_id: outcome.record_id ?? null,
      },
    };
  });
}

type Filter = Pick<RecordsFact, "result"> &
  Partial<Pick<RecordsFact, "state" | "reason" | "kind">>;

const fits = (
  record: Counted,
  { result, state = null, reason = null, kind = null }: Filter,
): boolean =>
  record.result === result &&
  (state === null || record.state === state) &&
  (reason === null || record.reason === reason) &&
  (kind === null || record.kind === kind);

function recordsFact(
  records: readonly Counted[],
  filter: Filter,
  required: boolean,
): Unnumbered<RecordsFact> {
  const { result, state = null, reason = null, kind = null } = filter;
  const found = records.filter((record) => fits(record, filter));
  return {
    about: "records",
    result,
    state,
    reason,
    kind,
    count: found.length,
    required,
    needs_person:
      found.length > 0 && (result === "error" || result === "skipped"),
    links: found.slice(0, MAX_LINKS).map(({ link }) => link),
  };
}

const STATES = ["blocked", "missing"] as const satisfies ErrorState[];
const REASONS = Object.keys(REASON_STATE) as ImportReason["code"][];

/** A total, then what it is made of. The parts are left out at zero. */
function resultFacts(
  records: readonly Counted[],
  filter: Filter,
  statesRequired: boolean,
): Unnumbered<ImportFact>[] {
  const { result, state = null, kind = null } = filter;
  const kinds = importKinds.filter((each) =>
    records.some((record) => record.kind === each),
  );
  // A count by kind would mislead beside records whose kind Hum doesn't know.
  const byKind =
    kind === null &&
    kinds.length > 1 &&
    !records.some((record) => record.kind === null && fits(record, filter));
  const states = result === "error" && state === null ? STATES : [];
  const parts = [
    ...states.map((each) =>
      recordsFact(records, { ...filter, state: each }, statesRequired),
    ),
    ...(byKind ? kinds : []).map((each) =>
      recordsFact(records, { ...filter, kind: each }, false),
    ),
    ...REASONS.filter((reason) => reason !== result).map((reason) =>
      recordsFact(records, { ...filter, reason }, false),
    ),
  ];
  return [
    recordsFact(records, filter, true),
    ...parts.filter(({ count }) => count > 0),
  ];
}

/** Every result with a record, and always what comes in. */
const allFacts = (
  records: readonly Counted[],
  kind: ImportKind | null,
): Unnumbered<ImportFact>[] =>
  importResults.flatMap((result) => {
    const facts = resultFacts(records, { result, kind }, true);
    return result === "new" || facts[0]?.count ? facts : [];
  });

/** Each sheet's rows under its heading row, null where it has none. Null when the choices don't fit. */
function tablesOf(
  uploads: ImportReview["uploads"],
): { sources: (ImportTable | null)[] }[] | null {
  const files: { sources: (ImportTable | null)[] }[] = [];
  for (const { sources, choices } of uploads) {
    if (choices.length !== sources.length) return null;
    const tables: (ImportTable | null)[] = [];
    for (const [position, source] of sources.entries()) {
      const { header_row = null, left_out } = choices[position] ?? {};
      if (
        header_row !== null &&
        !(
          Number.isInteger(header_row) &&
          header_row >= 1 &&
          header_row <= IMPORT_HEADER_ROWS
        )
      )
        return null;
      const table =
        left_out || source.problem || header_row === null
          ? null
          : importTable(source.rows, header_row);
      tables.push(table && !("problem" in table) ? table : null);
    }
    files.push({ sources: tables });
  }
  return files;
}

/** Whether every decision is on a sheet and column that are there and not left out, once. */
function isOpenList(
  { uploads, open }: ImportReview,
  files: readonly { sources: readonly (ImportTable | null)[] }[],
): boolean {
  if (!Array.isArray(open)) return false;
  const sheets = new Map(
    uploads.flatMap(({ choices }, file) =>
      choices.flatMap(({ left_out }, position) =>
        left_out
          ? []
          : [
              [
                sheetId(file, position),
                files[file]?.sources[position]?.headers.length ?? 0,
              ] as const,
            ],
      ),
    ),
  );
  const seen = new Set<string>();
  return open.every((decision: unknown) => {
    if (!isObject(decision)) return false;
    const { sheet, what, kind, column, count } = decision;
    if (typeof what !== "string" || !Object.hasOwn(DECISION_NAMES, what))
      return false;
    const names = DECISION_NAMES[what as ImportOpenDecision["what"]];
    const width = typeof sheet === "string" ? sheets.get(sheet) : undefined;
    const key = JSON.stringify([sheet, what, kind, column]);
    if (width === undefined || seen.has(key)) return false;
    seen.add(key);
    return (
      (names.kind
        ? importKinds.some((each) => each === kind)
        : kind === null) &&
      (names.column
        ? isWhole(column) && column >= 0 && column < width
        : column === null) &&
      isWhole(count) &&
      (what === "values" ? count >= 1 : count === 1)
    );
  });
}

const isWhole = (value: unknown): value is number => Number.isInteger(value);

function decisionFacts(review: ImportReview): Unnumbered<ImportFact>[] | null {
  const files = tablesOf(review.uploads);
  if (!files || !isOpenList(review, files)) return null;
  const input = importAiInput(files, {});
  if (!input) return null;
  const headers = new Map(
    input.columns.map((id, at): [string, string] => [
      id,
      JSON.parse(input.data.columns[at] ?? "{}").header,
    ]),
  );
  const { open } = review;
  const headerOf = ({ sheet, column }: ImportOpenDecision) =>
    column === null ? null : headers.get(columnId(sheet, column));
  const total = (
    what: "all" | "by_hand",
    links: ImportOpenDecision[],
  ): Unnumbered<ImportFact> => ({
    about: "decisions",
    what,
    kind: null,
    header: null,
    count: links.reduce((sum, { count }) => sum + count, 0),
    required: true,
    needs_person: links.length > 0,
    links,
  });
  const byHand = open.filter((decision) => headerOf(decision) === undefined);
  return [
    total("all", [...open]),
    ...open.flatMap((decision): Unnumbered<ImportFact>[] => {
      const header = headerOf(decision);
      if (header === undefined) return [];
      const { what, kind, count } = decision;
      return [
        {
          about: "decisions",
          what,
          kind,
          header,
          count,
          required: false,
          needs_person: true,
          links: [decision],
        },
      ];
    }),
    ...(byHand.length > 0 ? [total("by_hand", byHand)] : []),
  ];
}

/** The two jobs Ask Hum has in an import. */
export type ImportAskJob =
  | "import_summary"
  | `import_review.${Exclude<ImportQuestion["ask"], "row">}`;

/** Facts for the AI to answer from, or the nearest Hum has, to show without asking it. */
export type ReviewFacts =
  | { job: ImportAskJob; facts: ImportFact[] }
  | { show: ImportFact[] };

/** What Hum has on a question. Null when the review is malformed. */
export function reviewFacts(
  review: ImportReview,
  question: ImportQuestion,
): ReviewFacts | null {
  if (question.ask === "decisions") {
    const facts = decisionFacts(review);
    return facts && { job: "import_review.decisions", facts: numbered(facts) };
  }
  const { preview } = review;
  if (!preview) return { show: [] };
  if (!isDeepStrictEqual(countImport(preview.outcomes), preview.counts))
    return null;
  const records = counted(preview.outcomes, null);
  if (question.ask === "row")
    // One row's result isn't a count, so rule 24 keeps it in Hum.
    return {
      show: numbered(
        records
          .filter(({ link }) =>
            link.rows.some(({ row }) => row === question.row),
          )
          .map((record) => recordsFact([record], record, true)),
      ),
    };
  const { ask, kind } = question;
  const filter: Filter | null =
    ask === "all"
      ? null
      : ask === "blocked" || ask === "missing"
        ? { result: "error", state: ask }
        : { result: ask };
  const factsFor = (only: ImportKind | null) =>
    filter
      ? resultFacts(records, { ...filter, kind: only }, false)
      : allFacts(records, only);
  // A record a person left out by its kind column has no kind, so a count for one kind could miss it.
  if (
    kind !== null &&
    records.some(
      (record) => record.kind === null && (!filter || fits(record, filter)),
    )
  )
    return {
      show: numbered(factsFor(null).filter(({ required }) => required)),
    };
  return { job: `import_review.${ask}`, facts: numbered(factsFor(kind)) };
}

/** What a finished import did. Null when its report doesn't add up. */
export function summaryFacts(report: ImportReport): ImportFact[] | null {
  if (!isDeepStrictEqual(countImport(report.outcomes), report.counts))
    return null;
  // An import of one file names its kind once, not on each record.
  const only = report.sources ? null : report.kind;
  return numbered(allFacts(counted(report.outcomes, only), null));
}

/** All of a fact that may leave Hum: its links stay here. */
function sourceOf(fact: ImportFact): string {
  const { id, about, count, required, needs_person } = fact;
  const what =
    fact.about === "records"
      ? {
          result: fact.result,
          ...(fact.state && { state: fact.state }),
          ...(fact.reason && { reason: fact.reason }),
          ...(fact.kind && { kind: fact.kind }),
        }
      : {
          what: fact.what,
          ...(fact.kind && { kind: fact.kind }),
          ...(fact.header !== null && { header: fact.header }),
        };
  return JSON.stringify({ id, about, ...what, count, required, needs_person });
}

/** The gateway's `ask_hum` fields for a job. */
export const importAskPacket = (
  job: ImportAskJob,
  facts: readonly ImportFact[],
) => ({ question: job, sources: facts.map(sourceOf) });

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The facts a reply cites, in its order. The reply is untrusted: it is null
 * unless each statement names one fact sent, once, with Hum's own count, and
 * no required fact is left out. A reply that cites nothing is an empty list.
 */
export function readImportAskReply(
  facts: readonly ImportFact[],
  reply: unknown,
): ImportFact[] | null {
  if (
    !isObject(reply) ||
    Object.keys(reply).join() !== "statements" ||
    !Array.isArray(reply.statements)
  )
    return null;
  const cited = new Set<ImportFact>();
  for (const statement of reply.statements) {
    if (
      !isObject(statement) ||
      Object.keys(statement).sort().join() !== "count,fact"
    )
      return null;
    const fact = facts.find(({ id }) => id === statement.fact);
    if (!fact || cited.has(fact) || fact.count !== statement.count) return null;
    cited.add(fact);
  }
  return cited.size === 0 ||
    facts.every((fact) => !fact.required || cited.has(fact))
    ? [...cited]
    : null;
}
