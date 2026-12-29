import { isDeepStrictEqual } from "node:util";
import {
  type ImportAiKind,
  type ImportFieldWord,
  type ImportSplit,
  type ImportSystemHint,
  type ImportTable,
  importKinds,
  importTable,
  isImportAiKind,
  type KindChoice,
} from "@hum/session";
import { formalFields, isFormal } from "./import-ai-formal.ts";
import { columnId, isProcedureColumn, sheetId } from "./import-ai-input.ts";
import { kindValue } from "./import-ai-outputs.ts";
import { type ImportKindColumn, kindColumn } from "./import-ai-sources.ts";
import type { ChosenSheet, ReadSet } from "./import-sources.ts";

/** What a kind column's values mean, by Hum's own words for them. */
export interface StoredSplit {
  column: string;
  choices: { value: string; kind: KindChoice }[];
}

/** What the AI proposed, with its reason: its own words, for the person deciding and nowhere else. */
export interface StoredProposal<T> {
  values: T[];
  reason: string;
}

/** A sheet the AI was asked about, as `import_proposal_set` keeps it. */
export interface StoredSheet {
  id: string;
  header_row: number;
  rows: number;
  /** Null when it couldn't place them, or a person had confirmed them. */
  kinds: StoredProposal<ImportAiKind> | null;
  split: StoredSplit | null;
  /** Hum found `split` in the sheet by the rule of `kindColumn`. An older answer doesn't say. */
  split_found?: true;
  /** Every column sent, by Hum's words for its heading. `fields` is null when it couldn't place it. */
  columns: {
    id: string;
    heading: string;
    fields:
      | (StoredProposal<ImportFieldWord> & {
          /** Hum checked it against the column's cells. An older answer doesn't say. */
          formal?: true;
        })
      | null;
  }[];
}

export interface StoredFile {
  sha256: string;
  system: ImportSystemHint | null;
  sheets: StoredSheet[];
}

/**
 * Whether the AI may name every one of these kinds here. An answer another Hum
 * stored may name more. A proposal that does is never shown, so nobody decided on it.
 */
export const isProposable = (kinds: readonly string[]): boolean =>
  kinds.every(isImportAiKind);

/**
 * The split a kept answer proposes: the kind column as the sheet's own rows
 * have it now, never the one stored, which other rules may have found. The
 * screen and the audit both take it from here.
 */
export const proposedSplit = (
  { split }: Pick<StoredSheet, "split">,
  table: ImportTable,
): ImportKindColumn | null => split && kindColumn(table);

type Decided = "accepted" | "edited" | "rejected";

export interface ImportDecision {
  target: string;
  about: "kinds" | "split" | "field";
  heading: string | null;
  proposed: unknown;
  used: unknown;
  decision: Decided;
  row_count: number;
}

/** One spelling for each set of words, so equal ones compare equal. */
export const sorted = <T extends string>(words: Iterable<T>): T[] =>
  [...words].sort();

/** A split in Hum's words for its values. One Hum has no word for is dropped, as no cell is kept. */
export function splitWords(
  sheet: string,
  { column, choices }: ImportSplit,
): StoredSplit {
  const words = new Map<string, StoredSplit["choices"][number]>();
  for (const { value, kind } of choices) {
    const word = kindValue(value)?.word;
    if (word) words.set(`${word} ${kind}`, { value: word, kind });
  }
  return {
    column: columnId(sheet, column),
    choices: sorted(words.keys()).flatMap((key) => words.get(key) ?? []),
  };
}

function decide(
  proposed: unknown,
  used: unknown,
): Pick<ImportDecision, "proposed" | "used" | "decision"> {
  const decision =
    used === null
      ? "rejected"
      : isDeepStrictEqual(used, proposed)
        ? "accepted"
        : "edited";
  return { proposed, used, decision };
}

/** How many rows these kinds of record are read from. */
function rowsOf(chosen: ChosenSheet, kinds: readonly string[]): number {
  if (!chosen.groups) return chosen.rows.length;
  return [...chosen.groups]
    .filter(([kind]) => kinds.includes(kind))
    .reduce((sum, [, rows]) => sum + rows.length, 0);
}

/** The split a person was shown. Without the sheet's rows, only what Hum noted can tell. */
function shownSplit(
  sheet: StoredSheet,
  table: ImportTable | null,
): StoredSplit | null {
  if (table) {
    const found = proposedSplit(sheet, table);
    return found && splitWords(sheet.id, found);
  }
  return sheet.split_found &&
    sheet.split &&
    isProposable(sheet.split.choices.map(({ kind }) => kind))
    ? sheet.split
    : null;
}

/** `table` is the sheet as the files have it, chosen or not. Null when its file is left out. */
function sheetDecisions(
  sheet: StoredSheet,
  chosen: ChosenSheet | undefined,
  table: ImportTable | null,
): ImportDecision[] {
  const rows = chosen ? chosen.rows.length : sheet.rows;
  const kinds = chosen?.mappings.map(({ kind }) => kind) ?? [];
  const decisions: ImportDecision[] = [];
  const add = (
    about: ImportDecision["about"],
    outcome: ReturnType<typeof decide>,
    row_count: number,
  ) =>
    decisions.push({
      target: sheet.id,
      about,
      heading: null,
      ...outcome,
      row_count,
    });
  if (sheet.kinds && isProposable(sheet.kinds.values))
    add(
      "kinds",
      decide(sorted(sheet.kinds.values), kinds.length ? sorted(kinds) : null),
      chosen && kinds.length ? rowsOf(chosen, kinds) : rows,
    );
  const split = shownSplit(sheet, table);
  if (split)
    add(
      "split",
      decide(split, chosen?.split ? splitWords(sheet.id, chosen.split) : null),
      rows,
    );
  for (const { id, heading, fields } of sheet.columns) {
    if (!fields) continue;
    const index = Number(/c(\d+)$/.exec(id)?.[1]) - 1;
    // Hum no longer shows an older answer's proposal here, so nobody decided on it.
    const cells = table?.rows.map((row) => row.cells[index] ?? "") ?? [];
    if (isProcedureColumn(heading, cells)) continue;
    // With the file left out there are no cells to check, only what Hum noted.
    if (
      table
        ? !isFormal(fields.values, formalFields(cells))
        : fields.formal !== true ||
          !isProposable(fields.values.map((word) => word.replace(/\..*/, "")))
    )
      continue;
    const used = sorted(
      chosen?.mappings.flatMap(({ kind, columns }) =>
        columns[index] ? [`${kind}.${columns[index]}`] : [],
      ) ?? [],
    );
    const outcome = decide(sorted(fields.values), used.length ? used : null);
    // The rows it filled, or for a rejected one those it would have filled.
    const held = importKinds.filter((kind) =>
      (used.length ? used : fields.values).some((word) =>
        word.startsWith(`${kind}.`),
      ),
    );
    const applied = held.filter((kind) => kinds.includes(kind));
    decisions.push({
      target: id,
      about: "field",
      heading,
      ...outcome,
      row_count: chosen && applied.length ? rowsOf(chosen, applied) : rows,
    });
  }
  return decisions;
}

/**
 * What an import did with each proposal of a set, worked out from what it
 * mapped. Null when the set isn't about these files, sheets and heading rows.
 * A file or sheet the import leaves out rejects its proposals.
 */
export function importDecisions(
  files: readonly StoredFile[],
  { hashes, chosen, unchosen }: Pick<ReadSet, "hashes" | "chosen" | "unchosen">,
): ImportDecision[] | null {
  const taken = new Map<number, number>();
  for (const [upload, hash] of hashes.entries()) {
    const file = files.findIndex(
      ({ sha256 }, at) => sha256 === hash && ![...taken.values()].includes(at),
    );
    if (file === -1) return null;
    taken.set(upload, file);
  }
  const idOf = ({ upload, position }: { upload: number; position: number }) =>
    sheetId(taken.get(upload) ?? -1, position);
  const bySheet = new Map(chosen.map((sheet) => [idOf(sheet), sheet]));
  const leftOut = new Map(unchosen.map((sheet) => [idOf(sheet), sheet.source]));
  const asked = files.flatMap(({ sheets }) => sheets);
  if (
    asked.some(({ id, header_row }) => {
      const sheet = bySheet.get(id);
      return sheet && sheet.header_row !== header_row;
    })
  )
    return null;
  return asked.flatMap((sheet) => {
    const picked = bySheet.get(sheet.id);
    const source = leftOut.get(sheet.id);
    const read =
      picked ?? (source && importTable(source.rows, sheet.header_row));
    return sheetDecisions(
      sheet,
      picked,
      read && !("problem" in read) ? read : null,
    );
  });
}
