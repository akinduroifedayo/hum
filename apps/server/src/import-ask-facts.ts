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

/** What each reason goes with. A blocked or missing record is in error. */
const REASON_OF: Record<
  ImportReason["code"],
  ErrorState | "error" | "skipped" | "left_out"
> = {
  parent_error: "blocked",
  source_id_missing: "missing",
  name_missing: "missing",
  location_missing: "missing",
  unknown: "missing",
  rows_differ: "error",
  source_id_ambiguous: "error",
  extra_cells: "error",
  too_long: "error",
  unplaced: "error",
  bad_date: "error",
  ambiguous: "error",
  parent_loop: "error",
  parent_retired: "error",
  parent_elsewhere: "error",
  kept_undone: "error",
  differs: "skipped",
  left_out: "left_out",
};
const REASONS = Object.keys(REASON_OF) as ImportReason["code"][];
const STATES = ["blocked", "missing"] as const satisfies ErrorState[];

const stateOf = (reason: ImportReason["code"]): ErrorState | null =>
  STATES.find((state) => state === REASON_OF[reason]) ?? null;
const resultOf = (reason: ImportReason["code"]): ImportResult =>
  importResults.find((result) => result === REASON_OF[reason]) ?? "error";

type RecordsAsked = ImportResult | ErrorState | "all";

/** All that Hum takes from a typed question. The question itself never leaves Hum. */
export type ImportQuestion =
  | { ask: RecordsAsked; kind: ImportKind | null }
  | { ask: "decisions" }
  /** Hum answers neither of these. It shows what it has on them, and asks no AI. */
  | { ask: "row"; row: number }
  | { ask: "several"; about: (RecordsAsked | "decisions")[] };

type AskedOfAi = Exclude<ImportQuestion["ask"], "row" | "several">;

// i18n-ignore: words matched in what a person types, never shown
const TOPICS: readonly [RegExp, RecordsAsked | "decisions"][] = [
  [/\bleft (?:for (?:me|us)|to decide)\b/g, "decisions"],
  // "Decide the new assets" asks Hum to act, so "decide" alone isn't read.
  [/\bdecisions? (?:are|is) left\b/g, "decisions"],
  [/\b(?:to decide|decisions?|undecided)\b/g, "decisions"],
  [/\b(?:come|comes|coming|came) in\b/g, "all"],
  // "Which records need a new location?" isn't about new records.
  [/(?<!\b(?:an?|have|has) )\bnew\b/g, "new"],
  [/\b(?:no change|unchanged)\b/g, "no_change"],
  [/\bskipped\b/g, "skipped"],
  [/\bleft out\b/g, "left_out"],
  [/\b(?:errors?|fail(?:s|ed)?)\b/g, "error"],
  [/\bblocked\b/g, "blocked"],
  // "Which assets are missing?" can mean ones not in this file, so it isn't answered.
  [/\bmissing (?:something|details|values?)\b/g, "missing"],
];
/** "Which errors need a location?" isn't about locations. */
const KIND_WORDS: Record<ImportKind, RegExp> = {
  location: /(?<!\ban? )\blocations?\b/g,
  asset: /(?<!\ban? )\bassets?\b/g,
};
/** "Import" alone asks Hum to act. */
const THIS_IMPORT = /\b(?:my|the|this) import\b/g;
// i18n-ignore: words matched in what a person types, never shown
const FILLER = new Set(
  `a an and any anything are be did do does had happened has have how i in is
  list many me need needs of records rows show still the there this to was we
  were what what's which why will with`.split(/\s+/),
);

/** What a typed question asks of the import, or null rather than a guess. */
export function readImportQuestion(question: string): ImportQuestion | null {
  if (question.length > MAX_QUESTION_CHARS) return null;
  let rest = question
    .toLowerCase()
    .replaceAll("’", "'")
    .replace(THIS_IMPORT, " ");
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
  const words = rest.match(/[\p{L}\p{M}\p{N}']+/gu) ?? [];
  if (!words.every((word) => FILLER.has(word))) return null;

  const [row] = rows;
  if (row !== undefined) return rows.length === 1 ? { ask: "row", row } : null;
  const about = [...asked];
  const [ask] = about;
  const [kind = null] = kinds;
  if (!ask) return null;
  if (about.length > 1 || kinds.length > 1) return { ask: "several", about };
  if (ask !== "decisions") return { ask, kind };
  return kind === null ? { ask } : { ask: "several", about };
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

/** The records that match every one of these that isn't null. */
interface RecordsCategory {
  about: "records";
  result: ImportResult;
  state: ErrorState | null;
  reason: ImportReason["code"] | null;
  kind: ImportKind | null;
}

/** `by_hand`: whatever is open on the columns Hum keeps from the AI. The other types leave those out. */
interface DecisionsCategory {
  about: "decisions";
  what: "all" | "by_hand" | ImportOpenDecision["what"];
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
} & (RecordsCategory | DecisionsCategory);

/** What Hum adds to a category. It never leaves Hum. */
export type ImportFact = { count: number; needs_person: boolean } & (
  | (Extract<ImportAskCategory, { about: "records" }> & {
      /** At most the first 20. The category opens the rest. */
      links: ImportRecordLink[];
    })
  | (Extract<ImportAskCategory, { about: "decisions" }> & {
      links: ImportOpenDecision[];
    })
);

/** The two jobs Ask Hum has in an import. */
export type ImportAskJob = "import_summary" | `import_review.${AskedOfAi}`;

function recordsCategory(
  of: Pick<RecordsCategory, "result"> & Partial<RecordsCategory>,
  required: boolean,
) {
  const { result, state = null, reason = null, kind = null } = of;
  return {
    id: [result, state, reason, kind].filter((part) => part !== null).join("."),
    about: "records" as const,
    result,
    state,
    reason,
    kind,
    required,
  };
}

/** A total, then every way it can break down. */
function breakdown(
  result: ImportResult,
  state: ErrorState | null,
  kind: ImportKind | null,
) {
  const total = { result, state, kind };
  return [
    recordsCategory(total, true),
    ...(result === "error" && state === null ? STATES : []).map((each) =>
      recordsCategory({ ...total, state: each }, true),
    ),
    ...(kind === null ? importKinds : []).map((each) =>
      recordsCategory({ ...total, kind: each }, false),
    ),
    ...REASONS.filter(
      (reason) =>
        reason !== result &&
        resultOf(reason) === result &&
        (state === null || stateOf(reason) === state),
    ).map((reason) => recordsCategory({ ...total, reason }, false)),
  ];
}

const recordsCatalogue = (
  ask: RecordsAsked,
  kind: ImportKind | null,
): Extract<ImportAskCategory, { about: "records" }>[] =>
  ask === "all"
    ? importResults.flatMap((result) => breakdown(result, null, kind))
    : ask === "blocked" || ask === "missing"
      ? breakdown("error", ask, kind)
      : breakdown(ask, null, kind);

const DECISIONS_CATALOGUE = [
  "all" as const,
  "by_hand" as const,
  ...(Object.keys(DECISION_NAMES) as ImportOpenDecision["what"][]),
].map((what) => ({
  id: `decisions.${what}`,
  about: "decisions" as const,
  what,
  required: what === "all" || what === "by_hand",
}));

/** All an answer may choose from. The first is the total asked about. */
export function importAskCatalogue(
  job: ImportAskJob,
  kind: ImportKind | null,
): readonly ImportAskCategory[] {
  if (job === "import_summary") return recordsCatalogue("all", kind);
  const ask = job.slice("import_review.".length) as AskedOfAi;
  return ask === "decisions"
    ? DECISIONS_CATALOGUE
    : recordsCatalogue(ask, kind);
}

/** The gateway's `ask_hum` fields for a job. It takes no file, review or report. */
export const importAskPacket = (
  job: ImportAskJob,
  kind: ImportKind | null,
) => ({
  question: job,
  sources: importAskCatalogue(job, kind).map((category) =>
    JSON.stringify(category, (_, value) => value ?? undefined),
  ),
});

type Outcome = ImportOutcome & { record_id?: string | null };

type Counted = Omit<RecordsCategory, "about"> & { link: ImportRecordLink };

function counted(
  outcomes: readonly Outcome[],
  only: ImportKind | null,
): Counted[] {
  return outcomes.map(
    ({ result, reason, kind, origins, rows, record_id }, position) => {
      const code =
        reason && Object.hasOwn(REASON_OF, reason.code) ? reason.code : null;
      return {
        result,
        state: result === "error" && code ? stateOf(code) : null,
        reason: code,
        kind: kind ?? only,
        link: {
          position,
          rows:
            origins?.map(({ source, row }) => ({ source, row })) ??
            rows.map((row) => ({ source: null, row })),
          record_id: record_id ?? null,
        },
      };
    },
  );
}

type RecordsFact = Extract<ImportFact, { about: "records" }>;

/** Null when the category names a kind and some of its records have none, as ones left out by a split. */
function recordsFact(
  records: readonly Counted[],
  category: Extract<ImportAskCategory, { about: "records" }>,
): RecordsFact | null {
  const { result, state, reason, kind } = category;
  const alike = records.filter(
    (record) =>
      record.result === result &&
      (state === null || record.state === state) &&
      (reason === null || record.reason === reason),
  );
  if (kind !== null && alike.some((record) => record.kind === null))
    return null;
  const found = alike.filter((record) => kind === null || record.kind === kind);
  return {
    ...category,
    count: found.length,
    needs_person:
      found.length > 0 && (result === "error" || result === "skipped"),
    links: found.slice(0, MAX_LINKS).map(({ link }) => link),
  };
}

/** All that Hum names about one record. */
const ownCategory = ({ result, state, reason, kind }: Counted) =>
  recordsCategory(
    { result, state, reason: reason === result ? null : reason, kind },
    true,
  );

const recordsFacts = (
  records: readonly Counted[],
  ask: RecordsAsked,
  kind: ImportKind | null,
): RecordsFact[] =>
  recordsCatalogue(ask, kind).flatMap(
    (category) => recordsFact(records, category) ?? [],
  );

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

function decisionFacts(review: ImportReview): ImportFact[] | null {
  const files = tablesOf(review.uploads);
  if (!files || !isOpenList(review, files)) return null;
  const kept = importAiInput(files, {})?.manual.map(({ id }) => id);
  if (!kept) return null;
  const byHand = review.uploads.flatMap(({ choices }, file) =>
    choices.flatMap(({ by_hand }, position) =>
      by_hand ? [sheetId(file, position)] : [],
    ),
  );
  const isByHand = ({ sheet, column }: ImportOpenDecision) =>
    column !== null &&
    (byHand.includes(sheet) || kept.includes(columnId(sheet, column)));
  return DECISIONS_CATALOGUE.map((category) => {
    const { what } = category;
    const links = review.open.filter(
      (decision) =>
        what === "all" ||
        (isByHand(decision) ? what === "by_hand" : what === decision.what),
    );
    return {
      ...category,
      count: links.reduce((sum, { count }) => sum + count, 0),
      needs_person: links.length > 0,
      links,
    };
  });
}

/** A job with Hum's count for every category it can count, or the nearest facts, to show without asking the AI. */
export type ReviewFacts =
  | { job: ImportAskJob; kind: ImportKind | null; facts: ImportFact[] }
  | { show: ImportFact[] };

/** What Hum has on a question. Null when the review is malformed. */
export function reviewFacts(
  review: ImportReview,
  question: ImportQuestion,
): ReviewFacts | null {
  if (question.ask === "decisions") {
    const facts = decisionFacts(review);
    return facts && { job: "import_review.decisions", kind: null, facts };
  }
  const { preview } = review;
  if (
    preview &&
    !isDeepStrictEqual(countImport(preview.outcomes), preview.counts)
  )
    return null;
  const records = counted(preview?.outcomes ?? [], null);
  if (question.ask === "several") {
    const decisions = question.about.includes("decisions")
      ? decisionFacts(review)
      : [];
    if (!decisions) return null;
    const totals = question.about.flatMap((ask) =>
      ask === "decisions"
        ? totalsOf(decisions)
        : preview
          ? totalsOf(recordsFacts(records, ask, null))
          : [],
    );
    return {
      show: [...new Map(totals.map((fact) => [fact.id, fact])).values()],
    };
  }
  if (!preview) return { show: [] };
  if (question.ask === "row") {
    // One row's result is only for the person, so rule 24 keeps it in Hum.
    const alike = new Map<string, Counted[]>();
    for (const record of records)
      if (record.link.rows.some(({ row }) => row === question.row)) {
        const { id } = ownCategory(record);
        alike.set(id, [...(alike.get(id) ?? []), record]);
      }
    return {
      show: [...alike.values()].flatMap((group) =>
        group[0] ? (recordsFact(group, ownCategory(group[0])) ?? []) : [],
      ),
    };
  }
  const { ask, kind } = question;
  const facts = recordsFacts(records, ask, kind);
  // Hum can't count for one kind beside records whose kind it doesn't know.
  if (kind !== null && facts.length < recordsCatalogue(ask, kind).length)
    return { show: totalsOf(recordsFacts(records, ask, null)) };
  return { job: `import_review.${ask}`, kind, facts };
}

/** What a finished import did. Null when its report doesn't add up. */
export function summaryFacts(report: ImportReport): ImportFact[] | null {
  if (!isDeepStrictEqual(countImport(report.outcomes), report.counts))
    return null;
  // An import of one file names its kind once, not on each record.
  const only = report.sources ? null : report.kind;
  return recordsFacts(counted(report.outcomes, only), "all", null);
}

/**
 * The totals chosen, in Hum's order so none is buried, then the details in the
 * AI's. The others above zero go beside them, so a page can say what an answer
 * leaves out. A zero stays only for the total asked about.
 */
export function chooseFacts(
  facts: readonly ImportFact[],
  ids: readonly string[],
): { facts: ImportFact[]; not_chosen: ImportFact[] } {
  const worth = facts.filter(({ count }, at) => at === 0 || count > 0);
  return {
    facts: [
      ...worth.filter(({ id, required }) => required && ids.includes(id)),
      ...ids.flatMap(
        (id) => worth.find((fact) => !fact.required && fact.id === id) ?? [],
      ),
    ],
    not_chosen: worth.filter(({ id }) => !ids.includes(id)),
  };
}

/** The facts no answer may leave out. */
export const totalsOf = (facts: readonly ImportFact[]): ImportFact[] =>
  chooseFacts(
    facts,
    facts.filter(({ required }) => required).map(({ id }) => id),
  ).facts;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The categories a reply chooses, in its order. The reply is untrusted: it is
 * null unless it is only a list of ids sent, each once, with every required
 * one. An empty list says the AI found no support.
 */
export function readImportAskReply(
  catalogue: readonly ImportAskCategory[],
  reply: unknown,
): string[] | null {
  if (
    !isObject(reply) ||
    Object.keys(reply).join() !== "facts" ||
    !Array.isArray(reply.facts)
  )
    return null;
  const ids: unknown[] = reply.facts;
  const chosen = catalogue.filter(({ id }) => ids.includes(id));
  return chosen.length === ids.length &&
    (ids.length === 0 ||
      catalogue.every(({ id, required }) => !required || ids.includes(id)))
    ? (ids as string[])
    : null;
}
