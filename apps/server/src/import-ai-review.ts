import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  type CellField,
  type ImportMapping,
  type ImportTable,
  readImportMapping,
} from "@hum/session";
import type { Pool } from "pg";
import type { AiReceipt, AiReceiptGateway } from "./ai.ts";
import { type ImportMatches, importRefusal } from "./import-ai.ts";
import {
  type ImportTypeRules,
  parentQuestion,
  typeQuestions,
  uncoveredWords,
} from "./import-ai-assets.ts";
import {
  convertedSheet,
  convertSheet,
  type ImportConversion,
  type ImportConversionRefusal,
} from "./import-ai-convert.ts";
import {
  type ImportAiFile,
  type ImportAiInput,
  type RefusedImportAiProposal,
  readImportAiReply,
} from "./import-ai-input.ts";
import {
  type ImportPmColumns,
  intervalQuestions,
  modeQuestions,
  PM_DATES,
  PM_FIELDS,
} from "./import-ai-pms.ts";
import {
  type ImportDecision,
  type ImportProposal,
  type ImportQuestion,
  type ImportQuestionDraft,
  type ImportScope,
  type ImportScopeColumn,
  type ImportVerdict,
  openColumn,
  openScope,
  openSheet,
} from "./import-ai-proposals.ts";
import { isShipped } from "./import-ai-registry.ts";
import {
  dateOrderQuestion,
  separatorQuestion,
  valueQuestions,
} from "./import-ai-values.ts";

export type { ImportConversion } from "./import-ai-convert.ts";

/** What a person has settled about one sheet, and what they are asked next. Columns count from 0. */
export interface ImportReviewSheet {
  /** `f1s2`: the first file's second sheet. */
  id: string;
  /** Its confirmed mapping, before any rule. */
  mapping?: ImportMapping;
  /**
   * Columns whose values a person matches. `field` is `kind.field`, the
   * mapping's own where the column has one.
   */
  values?: {
    column: number;
    field: string;
    /** One list for every value, or the list of each value that has its own. */
    options: readonly string[] | ReadonlyMap<string, readonly string[]>;
    cells?: CellField;
  }[];
  types?: ImportTypeRules;
  pm?: ImportPmColumns;
}

export type ImportAsk =
  | (ImportRead & { outcome: "proposals"; receipt: AiReceipt })
  | Exclude<ImportMatches, { outcome: "proposals" }>;

export interface ImportRead {
  proposals: ImportProposal[];
  unknown: string[];
  refused: RefusedImportAiProposal[];
}

type OpenRefusal =
  | "malformed"
  | "unknown_sheet"
  | "unknown_column"
  | "bad_mapping"
  | "bad_field";

interface OpenQuestion {
  question: ImportQuestion;
  packet: Record<string, unknown> | null;
  sendable: string[];
  supports: (option: string) => boolean;
}

type DecisionRefusal =
  | "unknown"
  | "stale"
  | "altered"
  | "other_question"
  | "nothing_proposed"
  | "not_an_option"
  | "nothing_to_leave_out"
  | "nothing_to_convert";

/** The most one request sends, as `proposeImportMatches` has it. */
const MAX_SENT_QUESTIONS = 300;
const MAX_SENT_BYTES = 256 * 1024;

/** As far ahead as Hum plans, about 100 years. */
const MAX_DAYS = 36_500;

const fingerprint = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

class Refused extends Error {
  readonly refused: OpenRefusal;
  constructor(refused: OpenRefusal) {
    super(refused);
    this.refused = refused;
  }
}

function draftsFor(
  scope: ImportScope,
  { id, mapping, values = [], types, pm = {} }: ImportReviewSheet,
): ImportQuestionDraft[] {
  const table = openSheet(scope, id);
  if (!table) throw new Refused("unknown_sheet");
  const open = (at: number): ImportScopeColumn => {
    const column = openColumn(scope, id, at);
    if (!column) throw new Refused("unknown_column");
    return column;
  };
  if (
    mapping &&
    (mapping.rules || !readImportMapping(mapping, table.headers.length))
  )
    throw new Refused("bad_mapping");
  const name = mapping?.columns.indexOf("name") ?? -1;
  if (types && mapping?.kind !== "asset") throw new Refused("bad_mapping");
  const drafts: ImportQuestionDraft[] = [];

  const seen = new Set<number>();
  for (const { column: at, field, options, cells } of values) {
    const column = open(at);
    const mapped = mapping?.columns[at];
    const optionsFor = (value: string) =>
      options instanceof Map ? (options.get(value) ?? []) : [...options];
    const lists: (readonly string[])[] =
      options instanceof Map ? [...options.values()] : [options];
    if (
      seen.has(at) ||
      !/^(?!pm\.)[a-z_]+\.[a-z_]+$/.test(field) ||
      mapped === "installed_on" ||
      (mapped && field !== `${mapping?.kind}.${mapped}`) ||
      lists.some(
        (list) =>
          new Set(list).size !== list.length ||
          list.some((option) => option === "" || option.trim() !== option),
      )
    )
      throw new Refused("bad_field");
    seen.add(at);
    if (cells?.multiple) drafts.push(separatorQuestion(column));
    drafts.push(...valueQuestions(column, field, optionsFor, cells));
  }

  if (types) drafts.push(...typeQuestions(open(name), types));
  const named = mapping ? openColumn(scope, id, name) : null;
  if (mapping && named)
    drafts.push(
      parentQuestion(
        id,
        table,
        mapping,
        named,
        mapping.identify === null
          ? null
          : openColumn(scope, id, mapping.identify),
      ),
    );

  for (const field of Object.keys(pm))
    if (!PM_FIELDS.some((known) => known === field))
      throw new Refused("bad_field");
  for (const at of Object.values(pm)) open(at);
  if (pm.interval_days !== undefined)
    drafts.push(
      ...intervalQuestions(
        open(pm.interval_days),
        pm.interval_count !== undefined,
      ),
    );
  if (pm.mode !== undefined) drafts.push(...modeQuestions(open(pm.mode)));

  const installed = mapping?.columns.indexOf("installed_on") ?? -1;
  const dated = [...PM_DATES.map((field) => pm[field] ?? -1), installed];
  for (const at of new Set(dated)) {
    const column = openColumn(scope, id, at);
    if (column) drafts.push(dateOrderQuestion(table, at, column));
  }
  return drafts;
}

/**
 * One import's review questions, from the files to the decisions the importer
 * runs (Import rules 12, 23 to 27). It keeps its own copy of the files and
 * builds every question itself, so nothing a caller hands back can add to what
 * is sent. It saves nothing: the caller checks the person's role again when it
 * saves the result.
 */
export class ImportReview {
  readonly #scope: ImportScope;
  readonly #sheets: readonly ImportReviewSheet[];
  readonly #open: ReadonlyMap<string, OpenQuestion>;

  private constructor(
    scope: ImportScope,
    sheets: readonly ImportReviewSheet[],
    open: ReadonlyMap<string, OpenQuestion>,
  ) {
    this.#scope = scope;
    this.#sheets = sheets;
    this.#open = open;
  }

  static open(
    files: readonly ImportAiFile[],
    sheets: readonly ImportReviewSheet[],
  ): ImportReview | { refused: OpenRefusal; sheet?: string } {
    const scope = openScope(structuredClone(files));
    if (!scope) return { refused: "malformed" };
    const settled = structuredClone(sheets);
    const base = fingerprint([
      scope.files,
      settled.map(({ id, mapping, pm }) => [id, mapping, pm]),
    ]);
    const open = new Map<string, OpenQuestion>();
    const done = new Set<string>();
    for (const sheet of settled) {
      if (done.has(sheet.id))
        return { refused: "unknown_sheet", sheet: sheet.id };
      done.add(sheet.id);
      let drafts: ImportQuestionDraft[];
      try {
        drafts = draftsFor(scope, sheet);
      } catch (error) {
        if (!(error instanceof Refused)) throw error;
        return { refused: error.refused, sheet: sheet.id };
      }
      for (const draft of drafts) {
        const { id, job, column, about, ask, options, rows } = draft;
        const sendable = options
          .map(({ value }) => value)
          .filter((value) => {
            const at = value.indexOf(":");
            return (
              !draft.by_hand?.includes(value) &&
              isShipped(value.slice(0, at), value.slice(at + 1))
            );
          });
        const kept =
          "kept" in ask
            ? ask.kept
            : sendable.length === 0
              ? "manual_only"
              : null;
        const question = {
          id,
          job,
          sheet: sheet.id,
          column,
          about,
          kept,
          options,
          rows,
          needs_days: draft.needs_days ?? false,
        };
        open.set(id, {
          question: { context: fingerprint([base, question]), ...question },
          packet:
            "packet" in ask && kept === null
              ? { sheet: sheet.id, ...ask.packet, id }
              : null,
          sendable,
          supports: draft.supports ?? (() => true),
        });
      }
    }
    return new ImportReview(scope, settled, open);
  }

  get questions(): ImportQuestion[] {
    return [...this.#open.values()].map(({ question }) =>
      structuredClone(question),
    );
  }

  /** The words a person may pick as a type rule. Never sent, and no type is proposed. */
  typeWords(sheet: string): ReturnType<typeof uncoveredWords> {
    const { mapping, types } =
      this.#sheets.find(({ id }) => id === sheet) ?? {};
    const column =
      mapping && types
        ? openColumn(this.#scope, sheet, mapping.columns.indexOf("name"))
        : null;
    return column && types ? uncoveredWords(column, types) : [];
  }

  #known(question: ImportQuestion): OpenQuestion | DecisionRefusal {
    const own = this.#open.get(question.id);
    if (!own) return "unknown";
    if (question.context !== own.question.context) return "stale";
    return isDeepStrictEqual(question, own.question) ? own : "altered";
  }

  #inputFor(asked: readonly OpenQuestion[]): ImportAiInput | null {
    const sent = asked.filter(({ packet }) => packet);
    if (sent.length === 0) return null;
    return {
      ...this.#scope.input,
      data: {
        columns: sent.map(({ packet }) => JSON.stringify(packet)),
        kinds: [...new Set(sent.flatMap(({ sendable }) => sendable))],
        fields: [],
        systems: [],
      },
      files: [],
      sheets: sent.map(({ question }) => question.id),
      columns: [],
    };
  }

  /**
   * What to send for these questions, as `import_matching` data: one JSON text
   * per question in `columns`, and every answer allowed in `kinds`, each
   * starting with its question's `ask`. A question that isn't exactly this
   * review's own sends nothing. Null when there is nothing to ask.
   */
  input(questions: readonly ImportQuestion[]): ImportAiInput | null {
    const asked = new Set<string>();
    for (const question of questions) {
      const own = this.#known(question);
      if (typeof own === "string") continue;
      asked.add(question.id);
      // Asking about some type words only would say which ones the file holds.
      if (question.job === "asset_types")
        for (const { question: other } of this.#open.values())
          if (other.job === question.job && other.column === question.column)
            asked.add(other.id);
    }
    return this.#inputFor(
      [...this.#open.values()].filter(({ question }) => asked.has(question.id)),
    );
  }

  /**
   * Asks the site's AI about these questions, always as `import_matching` and
   * in the person's name, so the gateway checks the site's switch and their
   * role as it sends. Any other outcome leaves the questions to do by hand.
   */
  async ask(
    { pool, gateway }: { pool: Pool; gateway: AiReceiptGateway },
    {
      person,
      site,
      questions,
      signal,
    }: {
      person: string;
      site: string;
      questions: readonly ImportQuestion[];
      signal?: AbortSignal;
    },
  ): Promise<ImportAsk> {
    const input = this.input(questions);
    if (!input) return { outcome: "by_hand", why: "nothing_to_send" };
    if (
      input.sheets.length > MAX_SENT_QUESTIONS ||
      Buffer.byteLength(JSON.stringify(input.data)) > MAX_SENT_BYTES
    )
      return { outcome: "by_hand", why: "too_large" };
    const answer = await gateway.send(
      site,
      "import_matching",
      input.data,
      signal,
      person,
    );
    // The right to import, or the switch, may have gone while the AI answered.
    const lost = await importRefusal(pool, person, site);
    if (lost) return lost;
    if (!answer.sent)
      switch (answer.reason) {
        case "site_missing":
          return { error: "not_found" };
        case "not_allowed":
          return { error: "role_refused" };
        case "site_off":
        case "feature_off":
          return { outcome: "by_hand", why: "ai_off" };
        case "refused_field":
          return { outcome: "by_hand", why: "malformed" };
        case "unavailable":
          return { outcome: "try_again", why: "unavailable" };
        case "unreachable":
          return {
            outcome: "try_again",
            why: signal?.aborted ? "cancelled" : "unreachable",
          };
      }
    if (!(await gateway.ready(site, "import_matching")))
      return { outcome: "by_hand", why: "ai_off" };
    if (answer.status < 200 || answer.status > 299)
      return { outcome: "try_again", why: "bad_status" };
    const read = this.read(questions, answer.body);
    return read
      ? { outcome: "proposals", ...read, receipt: answer.receipt }
      : { outcome: "try_again", why: "unreadable_reply" };
  }

  /** Why an answer to a question can't be proposed, or null when it can. */
  #problem(
    { sendable, supports, question }: OpenQuestion,
    [option, ...others]: readonly string[],
  ): Extract<ImportProposal, { group: "cant_place" }>["why"] | null {
    if (option === undefined || others.length > 0) return "several_answers";
    if (!sendable.includes(option)) return "not_an_option";
    const rows = question.options.find(({ value }) => value === option)?.rows;
    return rows?.length && supports(option) ? null : "no_evidence";
  }

  /**
   * Each of these questions that covers a row, once. Pass the ones that were
   * sent. The reply is untrusted: an answer is checked against its question and
   * the file's rows. `unknown` lists questions that aren't this review's, and
   * `refused` counts places in the reply. Null when the reply can't be read.
   */
  read(
    questions: readonly ImportQuestion[],
    reply: unknown,
  ): ImportRead | null {
    const asked = new Map<string, OpenQuestion>();
    const unknown: string[] = [];
    for (const question of questions) {
      const own = this.#known(question);
      if (typeof own === "string") unknown.push(question.id);
      else asked.set(question.id, own);
    }
    const input = this.input(questions);
    const read = input
      ? readImportAiReply(input, reply)
      : { decisions: [], refused: [] };
    if (!read) return null;
    const answers = new Map(read.decisions.map((d) => [d.target, d]));
    const chosen = new Map<string, Set<string>>();
    const textOf = ({ question, packet }: OpenQuestion) =>
      JSON.stringify([question.column, { ...packet, id: null }]);
    for (const own of asked.values()) {
      const answer = answers.get(own.question.id);
      if (answer?.group !== "needs_a_look") continue;
      const text = textOf(own);
      chosen.set(
        text,
        new Set([...(chosen.get(text) ?? []), ...answer.values]),
      );
    }
    const propose = (own: OpenQuestion): ImportProposal => {
      const { id: target, context, about, kept, options, rows } = own.question;
      const answer = answers.get(target);
      const why =
        kept ??
        (answer?.group !== "needs_a_look"
          ? "no_answer"
          : (this.#problem(own, answer.values) ??
            ((chosen.get(textOf(own))?.size ?? 0) > 1 ? "conflicting" : null)));
      const [option = ""] =
        answer?.group === "needs_a_look" ? answer.values : [];
      return why !== null || answer?.group !== "needs_a_look"
        ? {
            group: "cant_place",
            context,
            target,
            about,
            why: why ?? "no_answer",
            rows: [...rows],
          }
        : {
            group: "needs_a_look",
            context,
            target,
            about,
            option,
            reason: answer.reason,
            rows: [...(options.find((o) => o.value === option)?.rows ?? [])],
          };
    };
    return {
      proposals: [...asked.values()]
        .filter(({ question }) => question.rows.length > 0)
        .map(propose),
      unknown,
      refused: read.refused,
    };
  }

  /**
   * What a person decided on one question, with its rows counted again from the
   * file. `proposal` is null when they decide by hand, also with AI off (Import
   * rule 27).
   */
  decide(
    question: ImportQuestion,
    proposal: ImportProposal | null,
    verdict: ImportVerdict,
  ): ImportDecision | { refused: DecisionRefusal } {
    const own = this.#known(question);
    if (typeof own === "string") return { refused: own };
    if (proposal && proposal.target !== question.id)
      return { refused: "other_question" };
    if (proposal && proposal.context !== question.context)
      return { refused: "stale" };
    const proposed = proposal?.group === "needs_a_look" ? proposal : null;
    if (proposed && !this.#couldPropose(own, proposed.option, proposed.reason))
      return { refused: "altered" };
    return this.#decide(own.question, proposed, verdict);
  }

  /** Whether a reply with this answer and reason would have been shown. */
  #couldPropose(own: OpenQuestion, option: string, reason: string): boolean {
    const input = this.#inputFor([own]);
    const answer =
      input &&
      readImportAiReply(input, {
        proposals: [{ target: own.question.id, values: [option], reason }],
      })?.decisions[0];
    return (
      answer?.group === "needs_a_look" && this.#problem(own, [option]) === null
    );
  }

  #decide(
    question: ImportQuestion,
    proposed: { option: string; reason: string } | null,
    verdict: ImportVerdict,
  ): ImportDecision | { refused: DecisionRefusal } {
    const { context, id, job, sheet, about, options, needs_days } = question;
    const record = (
      outcome: ImportDecision["outcome"],
      decided: ImportDecision["decided"],
      rows: readonly number[],
    ): ImportDecision => ({
      context,
      job,
      sheet,
      target: id,
      about,
      outcome,
      manual: proposed === null,
      proposed: proposed?.option ?? null,
      reason: proposed?.reason ?? null,
      decided,
      rows: [...rows],
      row_count: rows.length,
    });
    if (verdict === "leave_out")
      return job === "values"
        ? record("edited", { leave_out: true }, question.rows)
        : { refused: "nothing_to_leave_out" };
    if (typeof verdict === "object" && "convert" in verdict) {
      const { word, days } = verdict.convert;
      return needs_days &&
        word === about &&
        Number.isInteger(days) &&
        days > 0 &&
        days <= MAX_DAYS
        ? record("edited", { approximate: { word, days } }, question.rows)
        : { refused: "nothing_to_convert" };
    }
    const picked =
      typeof verdict === "object" ? verdict.edit : proposed?.option;
    if (picked === undefined) return { refused: "nothing_proposed" };
    const option = options.find(({ value }) => value === picked);
    if (!option?.rows.length) return { refused: "not_an_option" };
    if (verdict === "reject") return record("rejected", null, option.rows);
    return record(
      picked === proposed?.option ? "accepted" : "edited",
      { option: picked },
      option.rows,
    );
  }

  #checked(decision: ImportDecision): ImportConversionRefusal["why"] | null {
    const own = this.#open.get(decision.target);
    if (!own) return "unknown";
    if (decision.context !== own.question.context) return "stale";
    const { proposed, reason, decided } = decision;
    if (proposed !== null && !this.#couldPropose(own, proposed, reason ?? ""))
      return "altered";
    const again = this.#decide(
      own.question,
      proposed === null ? null : { option: proposed, reason: reason ?? "" },
      decided === null
        ? "reject"
        : "option" in decided
          ? { edit: decided.option }
          : "leave_out" in decided
            ? "leave_out"
            : { convert: decided.approximate },
    );
    return isDeepStrictEqual(again, decision) ? null : "altered";
  }

  /**
   * What the importer needs, from every decision at once. A decision made on
   * other files, headings, mappings or options refuses them all. The same one
   * twice counts once.
   */
  convert(decisions: readonly ImportDecision[]): ImportConversion {
    const refusals: ImportConversionRefusal[] = [];
    const audit = new Map<string, ImportDecision>();
    for (const decision of decisions) {
      const { target } = decision;
      const earlier = audit.get(target);
      const why = this.#checked(decision);
      if (why) refusals.push({ target, why });
      else if (earlier && !isDeepStrictEqual(earlier, decision))
        refusals.push({ target, why: "contradicting" });
      else audit.set(target, structuredClone(decision));
    }
    if (refusals.length > 0) return { outcome: "refused", refusals };

    const questions = this.questions;
    const parts = this.#sheets.flatMap((sheet) => {
      const table: ImportTable | null = openSheet(this.#scope, sheet.id);
      return table
        ? convertSheet(
            sheet,
            table,
            questions.filter((question) => question.sheet === sheet.id),
            [...audit.values()].filter((d) => d.sheet === sheet.id),
          )
        : [];
    });
    refusals.push(...parts.flatMap((part) => part.refusals));
    if (refusals.length > 0) return { outcome: "refused", refusals };
    const errors = parts.flatMap((part) => part.errors);
    const kept = { audit: [...audit.values()] };
    return errors.length > 0
      ? {
          outcome: "row_errors",
          errors,
          rest: parts.map(({ rows }) => rows),
          ...kept,
        }
      : {
          outcome: "converted",
          sheets: parts.map(({ mapping, rows }) =>
            convertedSheet(mapping, rows),
          ),
          ...kept,
        };
  }
}
