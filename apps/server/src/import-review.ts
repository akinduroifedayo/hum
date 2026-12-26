import type { ActorTx } from "@hum/db";
import {
  type DateOrder,
  dateHints,
  type ImportDateProposal,
  type ImportKind,
  type ImportMapping,
  type ImportNotYet,
  type ImportReviewAnswer,
  type ImportReviewed,
  type ImportReviewRefusal,
  type ImportTable,
  importKinds,
  importVerdicts,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import type { AiReceiptGateway } from "./ai.ts";
import { importRefusal } from "./import-ai.ts";
import {
  columnId,
  type ImportAiFile,
  projectHeading,
  sheetId,
} from "./import-ai-input.ts";
import type {
  ImportDecision,
  ImportProposal,
  ImportQuestion,
  ImportVerdict,
} from "./import-ai-proposals.ts";
import { ImportReview, type ImportReviewSheet } from "./import-ai-review.ts";
import { filesTaken } from "./import-decisions.ts";
import { importNotYet, procedureColumns } from "./import-not-yet.ts";
import { askOnce } from "./import-once.ts";
import { digestOf, hasOnly, isObject, isUuid } from "./import-proposals.ts";
import {
  type ChosenSheet,
  type ReadSet,
  readRequest,
} from "./import-sources.ts";

/** As `proposeImportMatches` has it: shorter than the gateway's own limit. */
const REPLY_LIMIT_MS = 55_000;
const TARGET = /^f[1-9]\d*s[1-9]\d*c[1-9]\d*$/;

/** One column of dates as `import_review_set` keeps it, in Hum's own words. */
interface StoredColumn {
  id: string;
  heading: string;
  /** Null when the AI couldn't tell. */
  order: { value: DateOrder; reason: string } | null;
}

interface StoredFile {
  sha256: string;
  sheets: { id: string; header_row: number; columns: StoredColumn[] }[];
}

/** One decision as `import_review_decision` keeps it. No value of the file is in it. */
export interface ReviewDecision {
  set_id: string | null;
  target: string;
  field: string;
  heading: string | null;
  match: number | null;
  proposed: DateOrder | null;
  decided: DateOrder | "matched" | "left_out" | null;
  outcome: ImportDecision["outcome"];
  by_hand: boolean;
  row_count: number;
}

/** What a set of files becomes once every decision about its values is in. */
export interface ConvertedSet {
  /** The same files with the mappings that the review gave, for the importer to run. */
  file: ReadSet;
  decisions: ReviewDecision[];
  not_yet: ImportNotYet[];
}

const idOf = ({ upload, position }: ChosenSheet) => sheetId(upload, position);
const columnOf = (id: string) => Number(/c(\d+)$/.exec(id)?.[1]) - 1;
const datesOf = (column: string) => `${column}:dates`;

const tableOf = (sheet: ChosenSheet, kind: ImportKind): ImportTable => ({
  headers: sheet.headers,
  header_row: sheet.header_row,
  rows: sheet.groups ? (sheet.groups.get(kind) ?? []) : sheet.rows,
});

const ruleOf = (mapping: ImportMapping, column: number) =>
  mapping.rules?.find((rule) => rule.column === column);

function orderOf(mapping: ImportMapping, column: number): DateOrder | null {
  const rule = ruleOf(mapping, column);
  return rule && "order" in rule ? rule.order : null;
}

/** The request's own matches of one column, by the value in the file. */
function matchesOf(mapping: ImportMapping, column: number) {
  const rule = ruleOf(mapping, column);
  return new Map(
    rule && "matches" in rule
      ? rule.matches.map(({ from, to }, at) => [from, { to, match: at + 1 }])
      : [],
  );
}

const isMatched = (mapping: ImportMapping, column: number) => {
  const rule = ruleOf(mapping, column);
  return !!rule && "matches" in rule;
};

const reviewSheet = (id: string, mapping: ImportMapping): ImportReviewSheet => {
  const { kind, columns, identify } = mapping;
  return {
    id,
    mapping: { kind, columns, identify },
    values: columns.flatMap((field, column) =>
      field && isMatched(mapping, column)
        ? [
            {
              column,
              field: `${kind}.${field}`,
              // A person types what each value becomes, so each has its own answer.
              options: new Map(
                Array.from(matchesOf(mapping, column), ([from, { to }]) => [
                  from,
                  to === null ? [] : [to],
                ]),
              ),
            },
          ]
        : [],
    ),
  };
};

interface KindReview {
  kind: ImportKind;
  review: ImportReview;
  /** By sheet id. */
  sheets: Map<string, { sheet: ChosenSheet; mapping: ImportMapping }>;
}

/**
 * One review for each kind of record, over that kind's own rows. A sheet keeps
 * its place in the files in each. Null when Hum can't review them.
 */
function openReviews({ chosen, hashes }: ReadSet): KindReview[] | null {
  const reviews: KindReview[] = [];
  for (const kind of importKinds) {
    const files: { sources: (ImportTable | null)[] }[] = hashes.map(() => ({
      sources: [],
    }));
    const sheets: KindReview["sheets"] = new Map();
    for (const sheet of chosen) {
      const mapping = sheet.mappings.find((m) => m.kind === kind);
      const sources = files[sheet.upload]?.sources;
      if (!mapping || !sources) continue;
      while (sources.length <= sheet.position) sources.push(null);
      sources[sheet.position] = tableOf(sheet, kind);
      sheets.set(idOf(sheet), { sheet, mapping });
    }
    if (!sheets.size) continue;
    const review = ImportReview.open(
      files satisfies ImportAiFile[],
      Array.from(sheets, ([id, { mapping }]) => reviewSheet(id, mapping)),
    );
    if (!(review instanceof ImportReview)) return null;
    reviews.push({ kind, review, sheets });
  }
  return reviews;
}

/** What `review` in a preview or an import says, null when it is malformed. */
export function readReviewed(body: unknown): ImportReviewed | null | undefined {
  if (!isObject(body) || body.review === undefined) return undefined;
  const { review } = body;
  if (
    !isObject(review) ||
    !hasOnly(review, ["id", "verdicts"]) ||
    !isUuid(review.id) ||
    !Array.isArray(review.verdicts)
  )
    return null;
  const verdicts: ImportReviewed["verdicts"] = [];
  const seen = new Set<string>();
  for (const item of review.verdicts) {
    if (!isObject(item) || !hasOnly(item, ["target", "verdict"])) return null;
    const { target } = item;
    const verdict = importVerdicts.find((word) => word === item.verdict);
    if (
      typeof target !== "string" ||
      !TARGET.test(target) ||
      !verdict ||
      seen.has(target)
    )
      return null;
    seen.add(target);
    verdicts.push({ target, verdict });
  }
  return { id: review.id.toLowerCase(), verdicts };
}

type Shown = Map<
  string,
  { verdict: ImportReviewed["verdicts"][number]["verdict"] } & NonNullable<
    StoredColumn["order"]
  >
>;

/** The stored proposals a person answered, by column of this request. Null when one doesn't fit it. */
async function shownFor(
  db: Pool | PoolClient,
  site: string,
  { hashes, chosen }: ReadSet,
  { id, verdicts }: ImportReviewed,
): Promise<Shown | null> {
  const found = await db.query<{ files: StoredFile[] }>(
    "SELECT files FROM import_review_set WHERE id = $1 AND site_id = $2",
    [id, site],
  );
  const files = found.rows[0]?.files;
  const taken = files && filesTaken(files, hashes);
  if (!files || !taken) return null;
  const shown: Shown = new Map();
  for (const { target, verdict } of verdicts) {
    const sheet = chosen.find(
      ({ upload, position }) =>
        target.replace(/c\d+$/, "") ===
        sheetId(taken.get(upload) ?? -1, position),
    );
    const stored = files
      .flatMap(({ sheets }) => sheets)
      .find(({ columns }) => columns.some((column) => column.id === target));
    const order = stored?.columns.find((c) => c.id === target)?.order;
    if (!sheet || !order || stored?.header_row !== sheet.header_row)
      return null;
    shown.set(columnId(idOf(sheet), columnOf(target)), { verdict, ...order });
  }
  return shown;
}

/** A stored proposal, checked against this review as if it had just come in. */
function proposalFor(
  review: ImportReview,
  question: ImportQuestion,
  { value, reason }: NonNullable<StoredColumn["order"]>,
): ImportProposal | null {
  const proposal = review.read([question], {
    proposals: [{ target: question.id, values: [`dates:${value}`], reason }],
  })?.proposals[0];
  return proposal?.group === "needs_a_look" ? proposal : null;
}

/**
 * Turns the choices of a request into what the importer runs. A preview and an
 * import both come through here. Every decision is made again on the server
 * from the files, the stored proposals and what the person did, and nothing
 * runs unless all of them convert and say what the request's mappings say.
 */
export async function convertSet(
  db: Pool | PoolClient,
  site: string,
  file: ReadSet,
  reviewed: ImportReviewed | undefined,
): Promise<ConvertedSet | { error: "review_mismatch" }> {
  const mismatch = { error: "review_mismatch" } as const;
  const shown = reviewed && (await shownFor(db, site, file, reviewed));
  const reviews = openReviews(file);
  if (shown === null || !reviews) return mismatch;
  const answered = new Set<string>();
  const decisions: ReviewDecision[] = [];
  const converted = new Map<ImportMapping, ImportMapping>();
  const parents = new Map<ChosenSheet, ImportNotYet["parents"]>();

  for (const { kind, review, sheets } of reviews) {
    const live: ImportDecision[] = [];
    for (const question of review.questions) {
      const { id, job, column: target, about, rows } = question;
      const { sheet, mapping } = sheets.get(question.sheet) ?? {};
      if (!sheet || !mapping || rows.length === 0) continue;
      if (job === "hierarchy") {
        parents.set(sheet, { ...parents.get(sheet), [kind]: rows.length });
        continue;
      }
      const column = columnOf(target);
      const field = `${kind}.${mapping.columns[column]}`;
      const { header, masked } = projectHeading(sheet.headers[column] ?? "");
      const decide = (
        proposal: ImportProposal | null,
        verdict: ImportVerdict,
        said: Pick<ReviewDecision, "match" | "decided">,
      ): ImportDecision | null => {
        const decision = review.decide(question, proposal, verdict);
        if ("refused" in decision) return null;
        const by_hand = decision.manual;
        decisions.push({
          set_id: by_hand ? null : (reviewed?.id ?? null),
          target,
          field,
          heading: masked || !header ? null : header,
          proposed: by_hand
            ? null
            : decision.proposed === "dates:day"
              ? "day"
              : "month",
          outcome: decision.outcome,
          by_hand,
          row_count: decision.row_count,
          ...said,
        });
        return decision;
      };

      if (id !== datesOf(target)) {
        const answer = matchesOf(mapping, column).get(about);
        // Its records are errors in the preview until someone places it.
        if (!answer) continue;
        const { to, match } = answer;
        const decision = decide(
          null,
          to === null ? "leave_out" : { edit: `${field}:${to}` },
          { match, decided: to === null ? "left_out" : "matched" },
        );
        if (!decision) return mismatch;
        live.push(decision);
        continue;
      }

      const order = orderOf(mapping, column);
      const seen = shown?.get(target);
      if (!order) continue;
      const said = { match: null, decided: order };
      let decision: ImportDecision | null;
      if (seen) {
        answered.add(target);
        const proposal = proposalFor(review, question, seen);
        if (!proposal || (seen.verdict === "accept" && seen.value !== order))
          return mismatch;
        if (
          seen.verdict === "reject" &&
          !decide(proposal, "reject", { match: null, decided: null })
        )
          return mismatch;
        decision =
          seen.verdict === "reject"
            ? decide(null, { edit: `dates:${order}` }, said)
            : decide(
                proposal,
                seen.verdict === "accept"
                  ? "accept"
                  : { edit: `dates:${order}` },
                said,
              );
      } else decision = decide(null, { edit: `dates:${order}` }, said);
      if (!decision) return mismatch;
      live.push(decision);
    }

    const result = review.convert(live);
    if (result.outcome !== "converted") return mismatch;
    for (const part of result.sheets) {
      const { mapping } = sheets.get(part.sheet) ?? {};
      // A partial mapping would drop what this importer has no field for.
      if (!mapping || part.runs !== "alone" || !part.mapping) return mismatch;
      converted.set(mapping, part.mapping);
    }
  }
  if ([...(shown?.keys() ?? [])].some((target) => !answered.has(target)))
    return mismatch;
  return {
    file: {
      ...file,
      files: file.files.map((source) => ({
        ...source,
        mapping: converted.get(source.mapping) ?? source.mapping,
      })),
    },
    decisions,
    not_yet: importNotYet(file.chosen, parents),
  };
}

export async function writeReviewDecisions(
  tx: ActorTx,
  site: string,
  batch: string,
  decisions: readonly ReviewDecision[],
): Promise<void> {
  await tx.client.query(
    `INSERT INTO import_review_decision (site_id, batch_id, set_id, target,
       field, heading, match, proposed, decided, outcome, by_hand, row_count)
     SELECT $1, $2, d.set_id, d.target, d.field, d.heading, d.match,
            d.proposed, d.decided, d.outcome, d.by_hand, d.row_count
     FROM jsonb_to_recordset($3::jsonb)
       AS d (position integer, set_id uuid, target text, field text,
             heading text, match integer, proposed text, decided text,
             outcome text, by_hand boolean, row_count integer)
     ORDER BY d.position`,
    [
      site,
      batch,
      JSON.stringify(decisions.map((d, position) => ({ ...d, position }))),
    ],
  );
}

type Asked = ImportReviewAnswer | ImportReviewRefusal;
type Refusal = ImportReviewRefusal extends infer R
  ? R extends unknown
    ? Omit<R, "offer">
    : never
  : never;

export const refuseReview = (refusal: Refusal): ImportReviewRefusal =>
  ({
    ...refusal,
    offer: {
      try_again: refusal.error === "id_taken",
      by_hand: refusal.error === "id_taken" || refusal.error === "bad_request",
    },
  }) as ImportReviewRefusal;

/** The shared reader passes over keys it doesn't know. Here one is refused. */
const knownKeys = (files: unknown): boolean =>
  Array.isArray(files) &&
  files.every(
    (file) =>
      isObject(file) &&
      hasOnly(file, ["file_name", "file", "sources"]) &&
      Array.isArray(file.sources) &&
      file.sources.every(
        (source) =>
          isObject(source) &&
          hasOnly(source, [
            "sheet",
            "header_row",
            "mappings",
            "split",
            "placements",
          ]) &&
          Array.isArray(source.mappings) &&
          source.mappings.every(
            (mapping) =>
              isObject(mapping) &&
              hasOnly(mapping, ["kind", "columns", "identify", "rules"]),
          ),
      ),
  );

interface DateQuestion {
  question: ImportQuestion;
  sheet: ChosenSheet;
}

/**
 * The columns of dates still to answer where the AI's answer could stand: some
 * can be read two ways, and the rest of the column says which. A column with
 * steps or safety text in any row is never sent, whichever kind that row is.
 */
function dateQuestions({ review, sheets }: KindReview): DateQuestion[] {
  const procedures = procedureColumns(
    Array.from(sheets.values(), ({ sheet }) => sheet),
  );
  return review.questions.flatMap((question) => {
    const { id, column: target, kept, rows } = question;
    const { sheet, mapping } = sheets.get(question.sheet) ?? {};
    const column = columnOf(target);
    return sheet &&
      mapping &&
      id === datesOf(target) &&
      kept === null &&
      rows.length > 0 &&
      !orderOf(mapping, column) &&
      !procedures.get(sheet)?.has(column) &&
      dateHints(tableOf(sheet, mapping.kind), column, null).length === 1
      ? [{ question, sheet }]
      : [];
  });
}

export interface ImportReviewService {
  /** Asks the site's AI about the values of an import, once for each request id. */
  ask(
    person: string,
    site: string,
    body: unknown,
    signal?: AbortSignal,
  ): Promise<Asked>;
}

export function createImportReview({
  pool,
  gateway,
  limitMs = REPLY_LIMIT_MS,
}: {
  pool: Pool;
  /** Null when this Hum has no AI: every answer is by hand. */
  gateway: AiReceiptGateway | null;
  limitMs?: number;
}): ImportReviewService {
  return {
    async ask(person, site, body, signal) {
      if (
        !isObject(body) ||
        !hasOnly(body, ["id", "files"]) ||
        !isUuid(body.id) ||
        !knownKeys(body.files)
      )
        return refuseReview({ error: "bad_request" });
      const id = body.id.toLowerCase();
      const file = await readRequest({ files: body.files });
      if ("error" in file)
        return refuseReview(
          file.error === "file" ? file : { error: "bad_request" },
        );
      const byHand = (
        why: Extract<ImportReviewAnswer, { outcome: "by_hand" }>["why"],
      ): Asked => ({
        id,
        outcome: "by_hand",
        why,
        review: null,
        offer: { try_again: false, by_hand: true },
        dates: [],
      });
      const tryAgain = (
        why: Extract<ImportReviewAnswer, { outcome: "try_again" }>["why"],
      ): Asked => ({
        id,
        outcome: "try_again",
        why,
        review: null,
        offer: { try_again: true, by_hand: true },
        dates: [],
      });
      const reviews = openReviews(file);
      if (!reviews) return byHand("malformed");
      // Only assets have a date.
      const assets = reviews.find(({ kind }) => kind === "asset");
      const asked = assets ? dateQuestions(assets) : [];
      if (!assets || asked.length === 0) return byHand("nothing_to_send");

      const answered = async (files: StoredFile[]): Promise<Asked> => {
        const lost = await importRefusal(pool, person, site);
        if (lost) return refuseReview(lost);
        if (!(await gateway?.ready(site, "import_matching")))
          return byHand("ai_off");
        const stored = new Map(
          files.flatMap(({ sheets }) =>
            sheets.flatMap(({ columns }) => columns.map((c) => [c.id, c])),
          ),
        );
        return {
          id,
          outcome: "proposals",
          why: null,
          review: id,
          offer: { try_again: false, by_hand: true },
          dates: asked.map(({ question, sheet }): ImportDateProposal => {
            const order = stored.get(question.column)?.order;
            return {
              target: question.column,
              file: sheet.upload,
              sheet: sheet.sheet,
              header_row: sheet.header_row,
              column: columnOf(question.column),
              rows: question.rows.length,
              proposal:
                order && proposalFor(assets.review, question, order)
                  ? {
                      group: "needs_a_look",
                      values: [order.value],
                      reason: order.reason,
                    }
                  : { group: "cant_place" },
            };
          }),
        };
      };

      return askOnce<StoredFile[], Asked>(
        {
          pool,
          gateway,
          person,
          site,
          id,
          // An id already used for the matching route's question fits none of these.
          digest: digestOf([
            "review",
            site,
            person,
            file.hashes,
            asked.map(({ question, sheet }) => [
              question.id,
              sheet.header_row,
              tableOf(sheet, "asset").rows.map(({ row }) => row),
            ]),
          ]),
          table: "import_review_set",
          ...(signal && { signal }),
        },
        {
          stored: answered,
          taken: () => refuseReview({ error: "id_taken" }),
          notAnswered: () => tryAgain("not_answered"),
          off: () => byHand("ai_off"),
          async ask(ai, keep) {
            const limit = AbortSignal.timeout(limitMs);
            const answer = await assets.review.ask(
              { pool, gateway: ai },
              {
                person,
                site,
                questions: asked.map(({ question }) => question),
                signal: signal ? AbortSignal.any([signal, limit]) : limit,
              },
            );
            if ("error" in answer)
              return refuseReview({
                error:
                  answer.error === "bad_request" ? "bad_request" : answer.error,
              });
            if (answer.outcome === "by_hand") return byHand(answer.why);
            if (answer.outcome === "try_again")
              return tryAgain(
                answer.why === "cancelled" && !signal?.aborted
                  ? "timed_out"
                  : answer.why,
              );
            const proposals = new Map(
              answer.proposals.map((proposal) => [proposal.target, proposal]),
            );
            const files = file.hashes.map(
              (sha256, upload): StoredFile => ({
                sha256,
                sheets: file.chosen.flatMap((sheet) => {
                  const columns = asked
                    .filter((q) => q.sheet === sheet && sheet.upload === upload)
                    .map(({ question }): StoredColumn => {
                      const p = proposals.get(question.id);
                      return {
                        id: question.column,
                        heading: projectHeading(question.about).header,
                        order:
                          p?.group === "needs_a_look"
                            ? {
                                value:
                                  p.option === "dates:day" ? "day" : "month",
                                reason: p.reason,
                              }
                            : null,
                      };
                    });
                  return columns.length
                    ? [
                        {
                          id: idOf(sheet),
                          header_row: sheet.header_row,
                          columns,
                        },
                      ]
                    : [];
                }),
              }),
            );
            const refused = await keep(files, answer.receipt);
            if (refused === "ai_off") return byHand("ai_off");
            return refused ? refuseReview(refused) : answered(files);
          },
        },
      );
    },
  };
}
