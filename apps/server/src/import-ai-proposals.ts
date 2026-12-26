import type { ImportTable } from "@hum/session";
import {
  type ImportAiFile,
  type ImportAiInput,
  importAiInput,
  type RefusedImportAiProposal,
  readImportAiReply,
} from "./import-ai-input.ts";

/** How `importAiInput` writes a word it keeps back. */
const MASK = "[masked]";

/** One column as `importAiInput` lets it leave Hum. */
interface SentColumn {
  sheet: string;
  id: string;
  header: string;
  values?: string[];
  samples?: string[];
}

export interface ImportScope {
  files: readonly ImportAiFile[];
  input: ImportAiInput;
  sent: ReadonlyMap<string, SentColumn>;
}

export interface ImportScopeColumn {
  id: string;
  sheet: string;
  heading: string;
  /** Null when its heading lost a word: what is left is no evidence to infer from. */
  sent: SentColumn | null;
  /** Every row of the sheet, trimmed. */
  cells: { row: number; text: string }[];
}

/** Why Hum doesn't ask the AI. A person can still decide by hand. */
type KeptBack =
  | "heading_masked"
  | "site_names"
  | "value_masked"
  | "several_values"
  | "past_limit"
  | "typed";

/**
 * A name an answer may use. Only one marked `hum`, written in Hum's own code,
 * may be sent (Import rule 24). A bare one may be the site's: a person can
 * pick it, and the AI neither gets it nor may answer with it.
 */
export type ImportName = string | { readonly hum: string };

export const nameText = (name: ImportName) =>
  typeof name === "string" ? name : name.hum;

/** One decision a person makes once, for every row it covers (Import rule 23). */
export interface ImportQuestion {
  id: string;
  job: "values" | "fixes" | "asset_types" | "hierarchy";
  sheet: string;
  column: string;
  /** The value, word or heading it is about, as the file or person has it. Never sent. */
  about: string;
  ask: { packet: Record<string, unknown> } | { kept: KeptBack };
  /** All that a person may answer. */
  options: readonly string[];
  /** Those the AI is sent and may answer. */
  sendable: readonly string[];
  /** The spreadsheet rows an option changes, over the whole sheet. */
  rowsFor: (option: string) => readonly number[];
  /** Whether the rows bear out an option the AI picks. */
  supports: (option: string) => boolean;
}

/** What a person sees. No reply can make Hum sure (Import rule 26). */
export type ImportProposal = {
  target: string;
  about: string;
  rows: readonly number[];
} & (
  | { group: "needs_a_look"; option: string; reason: string }
  | {
      group: "cant_place";
      why:
        | KeptBack
        | "no_answer"
        | "several_answers"
        | "not_an_option"
        | "no_evidence"
        | "conflicting";
    }
);

export type ImportVerdict = "accept" | "reject" | { edit: string };

/** One decision for the audit trail. The writer adds the person and the batch. */
export interface ImportDecision {
  job: ImportQuestion["job"];
  sheet: string;
  target: string;
  about: string;
  /** `edited` with nothing `proposed`: the person decided by hand. */
  outcome: "accepted" | "edited" | "rejected";
  proposed: string | null;
  reason: string | null;
  decided: string | null;
  /** The rows the decision covers, or for a rejected one would have. */
  rows: readonly number[];
  row_count: number;
}

/** Null when a file is malformed: the import goes on by hand. */
export function openImportScope(
  files: readonly ImportAiFile[],
): ImportScope | null {
  const input = importAiInput(files, {});
  if (!input) return null;
  const columns = input.data.columns.map(
    (text): SentColumn => JSON.parse(text),
  );
  return { files, input, sent: new Map(columns.map((c) => [c.id, c])) };
}

/** Null when the files have no such sheet. */
export function openSheet(
  { files }: ImportScope,
  id: string,
): ImportTable | null {
  const [, file, sheet] = /^f([1-9]\d*)s([1-9]\d*)$/.exec(id) ?? [];
  return files[Number(file) - 1]?.sources[Number(sheet) - 1] ?? null;
}

/** Null when the files have no such column, or it holds steps or safety text (Import rule 25). */
export function openColumn(
  scope: ImportScope,
  id: string,
): ImportScopeColumn | null {
  const [, sheet = "", column] = /^(f\d+s\d+)c([1-9]\d*)$/.exec(id) ?? [];
  const table = openSheet(scope, sheet);
  const at = Number(column) - 1;
  const heading = table?.headers[at];
  if (
    !table ||
    heading === undefined ||
    scope.input.manual.some((m) => m.id === id && m.why === "procedure")
  )
    return null;
  const packet = scope.sent.get(id);
  return {
    id,
    sheet,
    heading,
    sent: packet && !packet.header.includes(MASK) ? packet : null,
    cells: table.rows.map(({ row, cells }) => ({
      row,
      text: (cells[at] ?? "").trim(),
    })),
  };
}

/** A choice value as the AI would get it, or null when it lost a word. */
export function sentValue(heading: string, value: string): string | null {
  const scope = openImportScope([
    {
      sources: [
        {
          headers: [heading],
          header_row: 1,
          rows: [{ row: 2, cells: [value] }],
        },
      ],
    },
  ]);
  const text = scope?.sent.get("f1s1c1")?.values?.[0];
  return text && !text.includes(MASK) ? text : null;
}

/** Lower-case words, so "PMP-204" is `pmp`, `204`. */
export function wordsOf(text: string): string[] {
  return (
    text
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

const rowsOf = (question: ImportQuestion): number[] => [
  ...new Set(question.options.flatMap((option) => question.rowsFor(option))),
];

/**
 * What to send for these questions, as `import_matching` data: one JSON text
 * per question in `columns`, and every answer allowed in `kinds`, each
 * starting with its question's `ask`. Null when there is nothing to ask.
 */
export function proposalInput(
  { input }: ImportScope,
  questions: readonly ImportQuestion[],
): ImportAiInput | null {
  const asked = questions.flatMap(({ id, sheet, ask, sendable }) =>
    "packet" in ask ? [{ packet: { sheet, id, ...ask.packet }, sendable }] : [],
  );
  const ids = asked.map(({ packet }) => packet.id);
  if (new Set(ids).size !== ids.length)
    throw new Error("The same import question was asked twice");
  // The matching request's own filter keeps procedure words out of the answers.
  const kinds =
    importAiInput(
      [],
      Object.fromEntries(
        asked.flatMap(({ sendable }) => sendable.map((option) => [option, []])),
      ),
    )?.data.kinds ?? [];
  if (kinds.length === 0) return null;
  return {
    ...input,
    data: {
      columns: asked.map(({ packet }) => JSON.stringify(packet)),
      kinds,
      fields: [],
    },
    sheets: ids,
    columns: [],
  };
}

/**
 * Every question that covers a row, once each. The reply is untrusted: each
 * answer is checked against what its question may be answered with and the file's rows.
 * `refused` counts places in the reply. Null when the reply can't be read.
 */
export function readProposals(
  input: ImportAiInput,
  questions: readonly ImportQuestion[],
  reply: unknown,
): { proposals: ImportProposal[]; refused: RefusedImportAiProposal[] } | null {
  const read = readImportAiReply(input, reply);
  if (!read) return null;
  const answers = new Map(read.decisions.map((d) => [d.target, d]));
  const chosen = new Map<string, Set<string>>();
  const textOf = ({ column, ask }: ImportQuestion) =>
    JSON.stringify([column, ask]);
  for (const question of questions) {
    const answer = answers.get(question.id);
    if (answer?.group !== "needs_a_look") continue;
    const text = textOf(question);
    chosen.set(text, new Set([...(chosen.get(text) ?? []), ...answer.values]));
  }

  const propose = (question: ImportQuestion): ImportProposal => {
    const { id: target, about, ask, sendable, rowsFor, supports } = question;
    const cantPlace = (
      why: Extract<ImportProposal, { group: "cant_place" }>["why"],
    ): ImportProposal => ({
      group: "cant_place",
      target,
      about,
      why,
      rows: rowsOf(question),
    });
    if ("kept" in ask) return cantPlace(ask.kept);
    const answer = answers.get(target);
    if (answer?.group !== "needs_a_look") return cantPlace("no_answer");
    const [option, ...others] = answer.values;
    if (option === undefined || others.length > 0)
      return cantPlace("several_answers");
    if (!sendable.includes(option)) return cantPlace("not_an_option");
    if ((chosen.get(textOf(question))?.size ?? 0) > 1)
      return cantPlace("conflicting");
    const rows = rowsFor(option);
    if (rows.length === 0 || !supports(option)) return cantPlace("no_evidence");
    return {
      group: "needs_a_look",
      target,
      about,
      option,
      reason: answer.reason,
      rows,
    };
  };
  return {
    proposals: questions
      .filter((question) => rowsOf(question).length > 0)
      .map(propose),
    refused: read.refused,
  };
}

/**
 * What a person decided on one question, with its rows counted again from the
 * file. `proposal` is null when they decide by hand, also with AI off (Import
 * rule 27).
 */
export function decideImport(
  { id, job, sheet, about, options, sendable, rowsFor }: ImportQuestion,
  proposal: ImportProposal | null,
  verdict: ImportVerdict,
):
  | ImportDecision
  | { refused: "other_question" | "nothing_proposed" | "not_an_option" } {
  if (proposal && proposal.target !== id) return { refused: "other_question" };
  const proposed = proposal?.group === "needs_a_look" ? proposal : null;
  const picked = typeof verdict === "object" ? verdict.edit : proposed?.option;
  if (picked === undefined) return { refused: "nothing_proposed" };
  if (
    !options.includes(picked) ||
    (proposed && !sendable.includes(proposed.option))
  )
    return { refused: "not_an_option" };
  const rows = rowsFor(picked);
  return {
    job,
    sheet,
    target: id,
    about,
    outcome:
      verdict === "reject"
        ? "rejected"
        : picked === proposed?.option
          ? "accepted"
          : "edited",
    proposed: proposed?.option ?? null,
    reason: proposed?.reason ?? null,
    decided: verdict === "reject" ? null : picked,
    rows,
    row_count: rows.length,
  };
}

/** The option decided for each row of a sheet. A row two decisions disagree on gets none. */
export function placeRows(
  sheet: string,
  decisions: readonly ImportDecision[],
): {
  options: Map<number, string>;
  conflicts: { row: number; options: string[] }[];
} {
  const found = new Map<number, Set<string>>();
  for (const { sheet: of, decided, rows } of decisions) {
    if (of !== sheet || decided === null) continue;
    for (const row of rows)
      found.set(row, new Set([...(found.get(row) ?? []), decided]));
  }
  const options = new Map<number, string>();
  const conflicts: { row: number; options: string[] }[] = [];
  for (const [row, set] of found) {
    const [option, ...others] = set;
    if (option !== undefined && others.length === 0) options.set(row, option);
    else conflicts.push({ row, options: [...set] });
  }
  return { options, conflicts };
}
