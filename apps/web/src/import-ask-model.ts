import { t } from "@hum/i18n/web";
import {
  type ImportAskPlan,
  type ImportAskRead,
  type ImportAskRequest,
  type ImportFact,
  type ImportKind,
  type ImportOpenDecision,
  type ImportOutcome,
  type ImportPreview,
  type ImportRecordLink,
  type ImportResult,
  type ImportSet,
  importResults,
  isDateField,
} from "@hum/session";
import { importWhy, importCopy as words } from "./import-copy.ts";
import {
  type Draft,
  type SourceQuestion,
  splitGroups,
} from "./import-model.ts";
import type { Sheets } from "./import-proposals-model.ts";

/** The files, choices and preview on the page, as one question about them goes out. */
export interface AskedReview {
  /** Changes with anything an answer could depend on. */
  key: string;
  request: Pick<ImportAskRequest, "files" | "open" | "plan">;
  /** The records on screen, which an answer's links point into. */
  outcomes: readonly ImportOutcome[];
  /** The page's own questions behind each open decision, by `decisionKey`. */
  questions: ReadonlyMap<string, DecisionLine>;
}
export interface DecisionLine {
  name: string;
  /** Its place in the page's own list. Null where the page asks it some other way. */
  at: number | null;
}

type Asked = SourceQuestion & { d: Draft };

export const decisionKey = ({
  sheet,
  what,
  kind,
  column,
}: Pick<ImportOpenDecision, "sheet" | "what" | "kind" | "column">) =>
  JSON.stringify([sheet, what, kind, column]);

/** What the server calls one of the page's questions. */
function decisionOf(sheet: string, asked: Asked): ImportOpenDecision {
  const { d, kind, target, values } = asked;
  const count = values ?? 1;
  if (typeof target === "number") {
    if (d.split?.column === target && !splitGroups(d))
      return { sheet, what: "split", kind: null, column: target, count: 1 };
    if (values === undefined)
      return { sheet, what: "column", kind, column: target, count: 1 };
    const field = d.matches.find((m) => m.kind === kind)?.columns[target];
    return isDateField(field)
      ? { sheet, what: "date_order", kind, column: target, count: 1 }
      : { sheet, what: "values", kind, column: target, count };
  }
  switch (target) {
    case "identify":
      return { sheet, what: "identify", kind, column: null, count: 1 };
    case "unit":
      return { sheet, what: "unit", kind, column: null, count: 1 };
    case "blanks":
      return { sheet, what: "blanks", kind, column: null, count: 1 };
    case "meter_kind":
      return { sheet, what: "meter_kind", kind, column: null, count: 1 };
    case "people":
      return { sheet, what: "people", kind, column: null, count: 1 };
    case "parents":
      return { sheet, what: "parents", kind, column: null, count: 1 };
    case "bin":
      return { sheet, what: "bin", kind, column: null, count };
    default:
      return { sheet, what: "types", kind, column: null, count };
  }
}

/** What the page shows about one import, as Ask Hum is asked about it. Null while no file is open. */
export function reviewOf({
  drafts,
  sheets,
  questions,
  nameOf,
  sources = {},
  set,
  preview,
}: {
  drafts: readonly Draft[];
  sheets: Sheets;
  /** What the page counts as left, in its order. */
  questions: readonly Asked[];
  nameOf: (question: Asked) => string;
  /** The files that must say where they are from, or confirm their ID column. */
  sources?: { source?: string; same_ids?: string };
  /** What an import would send now, and its preview. */
  set: ImportSet | null;
  preview: ImportPreview | null;
}): AskedReview | null {
  const uploads = [...new Set(drafts.map((d) => d.upload))];
  if (!uploads.length) return null;
  const sheetOf = (d: Draft) =>
    `f${uploads.indexOf(d.upload) + 1}s${(sheets.get(d.upload) ?? []).indexOf(d.source.sheet) + 1}`;
  const lines = new Map<string, DecisionLine>();
  const open = new Map<string, ImportOpenDecision>();
  const add = (decision: ImportOpenDecision, line: DecisionLine) => {
    const key = decisionKey(decision);
    const was = open.get(key);
    // Every type rule of a sheet is one entry, which counts them all.
    open.set(
      key,
      was && (was.what === "types" || was.what === "values")
        ? { ...was, count: was.count + decision.count }
        : (was ?? decision),
    );
    if (!was) lines.set(key, line);
  };
  for (const d of drafts) {
    const bare = { kind: null, column: null, count: 1 } as const;
    const sheet = sheetOf(d);
    if (!d.table)
      add(
        { sheet, what: "header_row", ...bare },
        { name: t("web.import.headerAsk", { file: d.source.name }), at: null },
      );
    else if (d.saved === undefined)
      add(
        { sheet, what: "matches", ...bare },
        { name: `${d.source.name} · ${t("web.import.matches")}`, at: null },
      );
    else if (!d.matches.length && !d.split)
      add(
        { sheet, what: "kind", ...bare },
        { name: t("web.import.kindTitle", { file: d.source.name }), at: null },
      );
    for (const what of ["source", "same_ids"] as const)
      if (sources[what] === d.source.name)
        add(
          { sheet, what, ...bare },
          {
            name: `${d.source.name} · ${t(
              what === "source"
                ? "web.import.from.say"
                : "web.import.from.check",
            )}`,
            at: null,
          },
        );
  }
  // The request groups rules and type clashes under one count per sheet.
  // Locally, keep the targets in page order so an old link can't change rules.
  const typeTargets: [string, number, SourceQuestion["target"]][] = [];
  for (const [at, question] of questions.entries()) {
    const decision = decisionOf(sheetOf(question.d), question);
    if (decision.what === "types")
      typeTargets.push([decision.sheet, at, question.target]);
    add(decision, { name: nameOf(question), at });
  }

  const files = uploads.map((upload) => ({
    ...upload,
    sources: drafts
      .filter((d) => d.upload === upload)
      .map((d) => ({
        sheet: d.source.sheet,
        header_row: d.table?.header_row ?? null,
        ...(d.saved && { by_hand: true }),
      })),
  }));
  const plan: ImportAskPlan | null = preview &&
    set && {
      digest: preview.digest,
      sources: set.files.map(({ sources }) => sources),
      ...(set.attachments && { attachments: set.attachments }),
    };
  const decisions = [...open.values()];
  return {
    key: JSON.stringify([
      files.map(({ file_name, sources }) => [file_name, sources]),
      decisions,
      typeTargets,
      plan,
    ]),
    request: { files, open: decisions, plan },
    outcomes: preview?.outcomes ?? [],
    questions: lines,
  };
}

/** The questions Hum can answer now, in the words its server reads. */
export function importStarters(
  review: Pick<AskedReview, "request" | "outcomes">,
  last?: string,
): string[] {
  const has = (result: ImportResult) =>
    review.outcomes.some((o) => o.result === result);
  return [
    ...(review.request.open.length || !review.request.plan
      ? [t("web.import.ask.starter.decide")]
      : []),
    ...(review.request.plan ? [t("web.import.ask.starter.all")] : []),
    ...(has("error") ? [t("web.import.ask.starter.error")] : []),
    ...(has("skipped") ? [t("web.import.ask.starter.skipped")] : []),
  ].filter((question) => question !== last);
}

/** Where a line of an answer goes on the page. */
export type AnswerTarget =
  | { to: "decision"; at: number | null }
  | {
      to: "records";
      kind: ImportKind | null;
      result: ImportResult;
      /** The file its row is in, for one record. */
      source: string | null;
    };
export interface AnswerLine {
  key: string;
  title: string;
  /** Said under the title, apart. */
  meta: string[];
  target: AnswerTarget;
}
export interface AnswerWords {
  /** Hum's own sentence. */
  text: string;
  lines: AnswerLine[];
}

type RecordsFact = Extract<ImportFact, { about: "records" }>;
type DecisionsFact = Extract<ImportFact, { about: "decisions" }>;
const isRecords = (fact: ImportFact): fact is RecordsFact =>
  fact.about === "records";
const isDecisions = (fact: ImportFact): fact is DecisionsFact =>
  fact.about === "decisions";
/** What a fact counts apart from its result and kind. */
const isTotal = (fact: RecordsFact) => !fact.state && !fact.reason;

const factName = ({ result, state, kind }: RecordsFact) =>
  [
    state ? t(`web.import.ask.state.${state}`) : words.filter(result),
    ...(kind ? [t(`web.import.kind.${kind}`)] : []),
  ].join(" · ");

type Held = Pick<ImportOutcome, "result" | "reason" | "name"> & {
  kind?: ImportKind;
};

/**
 * The rows these facts link to, with a line for each file that holds the
 * record. Each line opens its own file; the counts still have the record once.
 */
function recordLines(
  facts: readonly RecordsFact[],
  outcomes: readonly Held[],
  only: ImportKind | null,
): AnswerLine[] {
  const linked = new Map<number, ImportRecordLink>();
  for (const { links } of facts)
    for (const link of links) linked.set(link.position, link);
  const inOrder = [...linked.values()].sort((a, b) => a.position - b.position);
  return inOrder.flatMap(({ position, rows }) => {
    const outcome = outcomes[position];
    if (!outcome) return [];
    const kind = outcome.kind ?? only;
    const inFile = new Map<string | null, number[]>();
    for (const { source, row } of rows)
      inFile.set(source, [...(inFile.get(source) ?? []), row]);
    return [...inFile].map(([source, held]) => ({
      key: JSON.stringify(["row", position, source]),
      title: outcome.name || t("web.import.blank"),
      meta: [
        `${source ? `${source} · ` : ""}${t("web.import.row")} ${held.map(words.number).join(", ")}`,
        ...(kind ? [importWhy(outcome, kind)] : []),
      ],
      target: {
        to: "records" as const,
        kind,
        result: outcome.result,
        source,
      },
    }));
  });
}

/** The one kind all of a count's records have, or null where they have several. */
function kindOf(
  { kind, result, count, links }: RecordsFact,
  outcomes: readonly Held[],
): ImportKind | null {
  if (kind) return kind;
  // The links stop at 20, so past them any record of the result may count.
  const behind =
    links.length === count
      ? links.map(({ position }) => outcomes[position])
      : outcomes.filter((outcome) => outcome.result === result);
  const [first, ...others] = new Set(behind.map((outcome) => outcome?.kind));
  return others.length ? null : (first ?? null);
}

/** One count, which opens the records behind it: a kind's list, or the whole import for several kinds. */
const countLine = (
  fact: RecordsFact,
  outcomes: readonly Held[],
): AnswerLine => ({
  key: fact.id,
  title: factName(fact),
  meta: [words.recordCount(fact.count)],
  target: {
    to: "records",
    kind: kindOf(fact, outcomes),
    result: fact.result,
    source: null,
  },
});

const sentenceOf = (totals: readonly RecordsFact[]): string => {
  const counts = Object.fromEntries(
    importResults.map((result) => [
      result,
      totals
        .filter((fact) => fact.result === result)
        .reduce((most, { count }) => Math.max(most, count), 0),
    ]),
  ) as Record<ImportResult, number>;
  const sum = importResults.reduce((all, result) => all + counts[result], 0);
  const [first] = totals;
  if (sum > 0 || !first) return words.sum(counts, sum);
  // None of one kind, or none waiting, isn't none at all.
  return first.kind || first.state
    ? t("web.import.ask.none", { name: factName(first) })
    : t(`web.import.none.${first.result}`);
};

/** One answer in Hum's own words. Every count and link is Hum's, and none is the AI's. */
export function answerWords(
  shown: readonly ImportFact[],
  /** Above zero and not in the AI's choice, so they come last. */
  others: readonly ImportFact[],
  {
    outcomes,
    questions,
  }: { outcomes: readonly Held[]; questions?: AskedReview["questions"] },
): AnswerWords {
  const decisions = shown.filter(isDecisions);
  const all = decisions.find(({ what }) => what === "all");
  const lines: AnswerLine[] = [];
  const said: string[] = [];
  if (all) {
    said.push(words.decisions(all.count));
    const byHand = new Set(
      decisions
        .find(({ what }) => what === "by_hand")
        ?.links.map((link) => decisionKey(link)),
    );
    for (const link of all.links) {
      const key = decisionKey(link);
      const line = questions?.get(key);
      if (line)
        lines.push({
          key,
          title: line.name,
          meta: [
            ...(link.what === "values" ? [words.valueCount(link.count)] : []),
            ...(byHand.has(key) ? [t("web.import.ai.by_hand")] : []),
          ],
          target: { to: "decision", at: line.at },
        });
    }
  }
  const records = shown.filter(isRecords);
  if (records.length) {
    // Asked about one kind or one state, every total has it.
    const totals = records.filter(
      ({ required, reason }) => required && !reason,
    );
    const plain = totals.filter((fact) => isTotal(fact) && !inertPart(fact));
    said.push(sentenceOf(plain.length ? plain : totals));
    // About one result, the records themselves come before its smaller counts,
    // and the sentence has its total already.
    const single = new Set(totals.map(({ result }) => result)).size === 1;
    const counted = [...records, ...others.filter(isRecords)]
      .filter(
        (fact) =>
          fact.count > 0 &&
          !fact.reason &&
          !(single && fact.required && isTotal(fact) && !fact.kind),
      )
      .map((fact) => countLine(fact, outcomes));
    // About one result, every row it has, whichever reasons the AI named.
    const reasons = records.filter(({ reason }) => reason);
    const rows = recordLines(
      reasons.length && !single ? reasons : records,
      outcomes,
      null,
    );
    lines.push(...(single ? [...rows, ...counted] : [...counted, ...rows]));
  }
  return { text: said.join(" "), lines };
}

/** `new.pm` and `new.person` are part of the new ones, which `new` counts already. */
const inertPart = ({ result, kind, required }: RecordsFact) =>
  required && result === "new" && (kind === "pm" || kind === "person");

/** The summary of an import that ran: what came in, what didn't and what needs a person. */
export function summaryWords(
  shown: readonly ImportFact[],
  outcomes: readonly Held[],
  /** The kind of an import of one file, which names it once. */
  only: ImportKind | null,
): { sentences: string[]; lines: AnswerLine[] } {
  const facts = shown.filter(isRecords);
  const countOf = (result: ImportResult, kind: ImportKind | null = null) =>
    facts.find(
      (fact) => isTotal(fact) && fact.result === result && fact.kind === kind,
    )?.count ?? 0;
  const parts = (results: readonly ImportResult[]) =>
    results.flatMap((result) => {
      const count = countOf(result);
      return count ? [words.sumPart(result, count)] : [];
    });
  const came = parts(["new", "refreshed"]);
  const stayed = parts(["no_change", "skipped", "left_out", "error"]);
  const people = countOf("new", "person");
  const pms = countOf("new", "pm");
  const waiting = facts.filter(({ needs_person }) => needs_person);
  const needs = [
    ...parts(["error", "skipped"]),
    ...(people ? [words.uninvited(people)] : []),
    ...(pms ? [words.switchedOff(pms)] : []),
  ];
  return {
    sentences: [
      came.length
        ? t("web.import.summary.in", { parts: words.andList(came) })
        : t("web.import.summary.none"),
      ...(stayed.length
        ? [t("web.import.summary.out", { parts: words.andList(stayed) })]
        : []),
      ...(needs.length
        ? [t("web.import.summary.needs", { parts: words.andList(needs) })]
        : []),
    ],
    // Whatever the AI picked, each error and skipped record has its rows. The
    // records that came in and still wait are a count, as the page lists them.
    lines: [
      ...recordLines(
        waiting.filter(({ result }) => result !== "new"),
        outcomes,
        only,
      ),
      ...waiting
        .filter(({ result, links }) => result === "new" && links.length > 0)
        .map((fact) => countLine(fact, outcomes)),
    ],
  };
}

/** What Hum says when it has no answer, and whether asking again can help. */
export function noAnswer(
  read: Exclude<ImportAskRead, { outcome: "answered" | "unsupported" }>,
): { text: string; again: boolean } {
  switch (read.outcome) {
    case "ai_off":
      return { text: t("web.import.ask.off"), again: false };
    case "not_disclosed":
      return { text: t("web.import.ai.changedBody"), again: false };
    case "changed":
      return { text: t("web.import.ask.changed"), again: true };
    case "undone":
      return { text: t("web.import.ask.undone"), again: false };
    case "try_again":
      return { text: t("web.import.ask.failed"), again: true };
  }
}
