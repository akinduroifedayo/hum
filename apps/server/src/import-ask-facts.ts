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

/** The review as the person has it: their files, their choices and what Hum plans. */
export interface ImportReview {
  uploads: readonly (ImportAiUpload & {
    /** For each source, the columns a person has settled, by index. */
    settled: readonly (readonly number[])[];
  })[];
  /** Null until the mapping is complete enough for one. */
  preview: ImportPreview | null;
}

export interface ImportRecordLink {
  /** Its place in the preview's or report's `outcomes`. */
  position: number;
  rows: { source: string | null; row: number }[];
  record_id: string | null;
}

export interface ImportDecisionLink {
  /** As `ImportSheetMatch.id`. */
  sheet: string;
  /** Null when the decision is about the sheet. */
  column: number | null;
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
      /** `by_hand`: columns Hum keeps from the AI. */
      about: "decisions";
      what: "all" | "header_row" | "kind" | "column" | "by_hand";
      /** A column's heading as #1486 masks it. */
      header: string | null;
      links: ImportDecisionLink[];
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

function recordsFact(
  records: readonly Counted[],
  { result, state = null, reason = null, kind = null }: Filter,
  required: boolean,
): Unnumbered<RecordsFact> {
  const found = records.filter(
    (record) =>
      record.result === result &&
      (state === null || record.state === state) &&
      (reason === null || record.reason === reason) &&
      (kind === null || record.kind === kind),
  );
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
  const states = result === "error" && state === null ? STATES : [];
  const parts = [
    ...states.map((each) =>
      recordsFact(records, { ...filter, state: each }, statesRequired),
    ),
    ...(kind === null && kinds.length > 1 ? kinds : []).map((each) =>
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

function decisionFacts(
  uploads: ImportReview["uploads"],
): Unnumbered<ImportFact>[] | null {
  const open: Unnumbered<ImportFact>[] = [];
  const byHand: ImportDecisionLink[] = [];
  const decision = (
    what: "header_row" | "kind" | "column",
    link: ImportDecisionLink,
    header: string | null = null,
  ) =>
    open.push({
      about: "decisions",
      what,
      header,
      count: 1,
      required: false,
      needs_person: true,
      links: [link],
    });

  const files: { sources: (ImportTable | null)[] }[] = [];
  for (const { sources, choices, settled } of uploads) {
    if (choices.length !== sources.length || settled.length !== sources.length)
      return null;
    const tables = sources.map((source, position) => {
      const { header_row = null, left_out, mapped } = choices[position] ?? {};
      if (left_out || mapped || source.problem || header_row === null)
        return null;
      if (
        !Number.isInteger(header_row) ||
        header_row < 1 ||
        header_row > IMPORT_HEADER_ROWS
      )
        return "bad";
      const table = importTable(source.rows, header_row);
      return "problem" in table ? null : table;
    });
    const read = tables.filter((table) => table !== "bad");
    if (read.length !== tables.length) return null;
    files.push({ sources: read });
  }
  const input = importAiInput(files, {});
  if (!input) return null;
  const headers = new Map(
    input.columns.map((id, at): [string, string] => [
      id,
      JSON.parse(input.data.columns[at] ?? "{}").header,
    ]),
  );

  for (const [file, { sources, choices, settled }] of uploads.entries())
    for (const [position, source] of sources.entries()) {
      const { header_row, kinds, left_out, mapped } = choices[position] ?? {};
      if (left_out || mapped || source.problem) continue;
      const sheet = sheetId(file, position);
      if (header_row === null) decision("header_row", { sheet, column: null });
      const table = files[file]?.sources[position];
      if (!table) continue;
      if (!kinds?.length) decision("kind", { sheet, column: null });
      const done = settled[position] ?? [];
      if (!done.every((at) => Object.hasOwn(table.headers, at))) return null;
      for (const column of table.headers.keys()) {
        if (done.includes(column)) continue;
        const header = headers.get(columnId(sheet, column));
        if (header === undefined) byHand.push({ sheet, column });
        else decision("column", { sheet, column }, header);
      }
    }
  const part = (
    what: "all" | "by_hand",
    links: ImportDecisionLink[],
  ): Unnumbered<ImportFact> => ({
    about: "decisions",
    what,
    header: null,
    count: links.length,
    required: true,
    needs_person: links.length > 0,
    links,
  });
  const all = [
    ...open.flatMap((fact) => (fact.about === "decisions" ? fact.links : [])),
    ...byHand,
  ];
  return [
    part("all", all),
    ...open,
    ...(byHand.length > 0 ? [part("by_hand", byHand)] : []),
  ];
}

/** The facts that answer a question. Empty when Hum has none, null when the review is malformed. */
export function reviewFacts(
  { uploads, preview }: ImportReview,
  question: ImportQuestion,
): ImportFact[] | null {
  if (question.ask === "decisions") {
    const facts = decisionFacts(uploads);
    return facts && numbered(facts);
  }
  if (!preview) return [];
  if (!isDeepStrictEqual(countImport(preview.outcomes), preview.counts))
    return null;
  const records = counted(preview.outcomes, null);
  if (question.ask === "row")
    return numbered(
      records
        .filter(({ link }) => link.rows.some(({ row }) => row === question.row))
        .map((record) => recordsFact([record], record, true)),
    );
  const { ask, kind } = question;
  if (ask === "all") return numbered(allFacts(records, kind));
  return numbered(
    ask === "blocked" || ask === "missing"
      ? resultFacts(records, { result: "error", state: ask, kind }, false)
      : resultFacts(records, { result: ask, kind }, false),
  );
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
          ...(fact.header !== null && { header: fact.header }),
        };
  return JSON.stringify({ id, about, ...what, count, required, needs_person });
}

/** The gateway's `ask_hum` fields for one of these two jobs. */
export const importAskPacket = (
  job: "import_summary" | `import_review.${ImportQuestion["ask"]}`,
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
