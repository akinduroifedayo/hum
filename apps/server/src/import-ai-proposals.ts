import type { ImportTable } from "@hum/session";
import {
  columnId,
  type ImportAiFile,
  type ImportAiInput,
  importAiInput,
} from "./import-ai-input.ts";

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
  heading: string;
  /** Or why the AI is asked nothing about it. A person maps steps and safety text (Import rule 25). */
  sent: SentColumn | { kept: "procedure" | "heading_masked" };
  /** Every row of the sheet, trimmed. */
  cells: { row: number; text: string }[];
}

/** Why Hum doesn't ask the AI. A person can still decide by hand. */
export type KeptBack =
  /** Its column looks like steps, a checklist or safety text. */
  | "procedure"
  | "heading_masked"
  /** Hum ships no answer for it: the field or every option is the site's own. */
  | "manual_only"
  | "value_masked"
  | "several_values"
  | "not_sent"
  | "typed"
  /** It names no whole number of days, such as a month. */
  | "not_exact";

export interface ImportOption {
  /** `field:value`. */
  value: string;
  /** The spreadsheet rows it changes, over the whole sheet. */
  rows: number[];
}

type ImportJob = "values" | "fixes" | "asset_types" | "hierarchy" | "pms";

/** One question as a job builds it from the file, before Hum decides what may be sent. */
export interface ImportQuestionDraft {
  id: string;
  job: ImportJob;
  column: string;
  about: string;
  ask: { packet: Record<string, unknown> } | { kept: KeptBack };
  options: ImportOption[];
  /** Options only a person may pick. The AI isn't told of them. */
  by_hand?: readonly string[];
  rows: number[];
  /** Whether the rows bear out an option the AI picks. */
  supports?: (option: string) => boolean;
  needs_days?: boolean;
}

/** One decision a person makes once, for every row it covers (Import rule 23). */
export interface ImportQuestion {
  /** Names the files, headings, mappings and options it was made from. */
  context: string;
  id: string;
  job: ImportJob;
  sheet: string;
  column: string;
  /** The value, word or heading it is about, as the file or person has it. Never sent. */
  about: string;
  /** Null when the AI is asked. */
  kept: KeptBack | null;
  /** All that a person may pick. */
  options: ImportOption[];
  rows: number[];
  /** Only a `convert` verdict answers it. */
  needs_days: boolean;
}

/** What a person sees. No reply can make Hum sure (Import rule 26). */
export type ImportProposal = {
  context: string;
  target: string;
  about: string;
  rows: number[];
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

export interface DayConversion {
  /** The word as the file has it. */
  word: string;
  days: number;
}

export type ImportVerdict =
  | "accept"
  | "reject"
  /** Leaves the records with this value out of the import (Import rule 12). */
  | "leave_out"
  | { edit: string }
  /** For an interval that is no whole number of days. */
  | { convert: DayConversion };

/** One decision for the audit trail. The writer adds the person and the batch. */
export interface ImportDecision {
  context: string;
  job: ImportJob;
  sheet: string;
  target: string;
  about: string;
  outcome: "accepted" | "edited" | "rejected";
  /** Nothing was proposed: the person decided by hand. */
  manual: boolean;
  proposed: string | null;
  reason: string | null;
  decided:
    | { option: string }
    | { leave_out: true }
    | { approximate: DayConversion }
    | null;
  /** The rows the decision covers, or for a rejected one would have. */
  rows: number[];
  row_count: number;
}

/** Null when a file is malformed: the import goes on by hand. */
export function openScope(files: readonly ImportAiFile[]): ImportScope | null {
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

/** Null when the sheet has no such column. */
export function openColumn(
  scope: ImportScope,
  sheet: string,
  at: number,
): ImportScopeColumn | null {
  const id = columnId(sheet, at);
  const table = openSheet(scope, sheet);
  const heading = table?.headers[at];
  if (!table || heading === undefined) return null;
  const procedure = scope.input.manual.some(
    (m) => m.id === id && m.why === "procedure",
  );
  const sent = scope.input.masked.includes(id) ? null : scope.sent.get(id);
  return {
    id,
    heading,
    sent: procedure
      ? { kept: "procedure" }
      : (sent ?? { kept: "heading_masked" }),
    cells: table.rows.map(({ row, cells }) => ({
      row,
      text: (cells[at] ?? "").trim(),
    })),
  };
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
