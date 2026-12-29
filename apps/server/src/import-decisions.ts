import { isDeepStrictEqual } from "node:util";
import {
  type ImportAiKind,
  type ImportFieldWord,
  type ImportMapping,
  type ImportSplit,
  type ImportSystemHint,
  type ImportTable,
  type ImportValueField,
  importKinds,
  importTable,
  isImportAiKind,
  type KindChoice,
  nameContains,
  parentInputs,
  parentsShown,
  wordsOf,
} from "@hum/session";
import { formalFields, isFormal } from "./import-ai-formal.ts";
import {
  columnId,
  heldColumns,
  isProcedureColumn,
  isShownColumn,
  offersHierarchy,
  sheetId,
} from "./import-ai-input.ts";
import { closedValue, kindValue, MASK } from "./import-ai-outputs.ts";
import { type ImportKindColumn, kindColumn } from "./import-ai-sources.ts";
import { canMean, equipmentWords } from "./import-ai-terms.ts";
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
    /** What its listed words mean. An older answer has none. */
    values?: StoredValue[];
  }[];
  /** The column that shows each asset's parent, by its id. An older answer has none. */
  parents?: { column: string; reason: string } | null;
}

/** One listed word of a column, by its place in what was sent. */
export interface StoredValue {
  id: string;
  word: string;
  field: ImportValueField;
  to: string;
  reason: string;
}

/** An equipment word of Hum's, and the starter type it was proposed for. */
export interface StoredType {
  word: string;
  type: string;
  reason: string;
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
  about: "kinds" | "split" | "field" | "value" | "type" | "parents";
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

const rowsFor = (chosen: ChosenSheet, kind: string) =>
  chosen.groups
    ? ([...chosen.groups].find(([held]) => held === kind)?.[1] ?? [])
    : chosen.rows;

/** Hum's own word for this, or `other`: nothing a person typed or a file holds is kept. */
const wordOr = (text: string) => {
  const word = closedValue(text);
  return word === MASK || word === "" ? "other" : word;
};

/** What became of what a column's words were said to mean, for the fields it fills. */
function valueDecisions(
  { heading, values = [] }: StoredSheet["columns"][number],
  index: number,
  chosen: ChosenSheet,
): ImportDecision[] {
  const filled = chosen.mappings.flatMap((mapping) => {
    const field = mapping.columns[index];
    return field ? [{ mapping, field: `${mapping.kind}.${field}` }] : [];
  });
  return [...new Set(values.map((v) => v.id))].flatMap((target) => {
    const about = values.filter((v) => v.id === target);
    const proposed: string[] = [];
    const used: string[] = [];
    let word = "";
    let rows = 0;
    let decided = true;
    for (const { mapping, field } of filled) {
      const said = about.find((v) => v.field === field);
      if (!said || !canMean(said.word, said.field, said.to)) continue;
      const cells = rowsFor(chosen, mapping.kind)
        .map((row) => (row.cells[index] ?? "").trim())
        // A cell that is Hum's own word already was never asked about.
        .filter((cell) => closedValue(cell) === said.word && cell !== said.to);
      if (cells.length === 0) continue;
      word = said.word;
      rows = Math.max(rows, cells.length);
      proposed.push(`${field}:${said.to}`);
      const rule = mapping.rules?.find((r) => r.column === index);
      if (!rule || !("matches" in rule)) {
        decided = false;
        continue;
      }
      for (const cell of new Set(cells)) {
        const match = rule.matches.find(({ from }) => from === cell);
        // One with no match stays an error, so nobody used the proposal.
        if (match)
          used.push(
            `${field}:${
              match.to === null
                ? "left_out"
                : match.to === said.to
                  ? said.to
                  : wordOr(match.to)
            }`,
          );
      }
    }
    if (proposed.length === 0) return [];
    const means = (all: string[]) => ({
      value: word,
      means: sorted(new Set(all)),
    });
    return {
      target,
      about: "value" as const,
      heading,
      ...decide(means(proposed), decided && used.length ? means(used) : null),
      row_count: rows,
    };
  });
}

/** The words of a rule as Hum knows them, or `other` for what a person typed. */
const ruleWords = (contains: string) => {
  const words = wordsOf(contains).join(" ");
  return equipmentWords.includes(words) ? words : "other";
};

/** What became of each rule for asset types whose word is in an asset's name here. */
function typeDecisions(
  sheet: StoredSheet,
  chosen: ChosenSheet,
  mapping: ImportMapping,
  types: readonly StoredType[],
  starters: ReadonlyMap<string, string>,
): ImportDecision[] {
  const name = mapping.columns.indexOf("name");
  if (heldColumns(chosen)[name]) return [];
  const names = rowsFor(chosen, "asset").map((row) => row.cells[name] ?? "");
  const covers = (contains: string) =>
    names.filter((text) => nameContains(text, contains)).length;
  return types.flatMap(({ word, type }) => {
    // A type the company archived or renamed was never offered.
    if (
      !equipmentWords.includes(word) ||
      ![...starters.values()].includes(type) ||
      covers(word) === 0
    )
      return [];
    // A rule for the same words answers it too, however the person got there.
    const rules = mapping.types?.rules ?? [];
    const rule =
      rules.find((r) => r.proposed === word) ??
      rules.find((r) => !r.proposed && ruleWords(r.contains) === word);
    return {
      target: `${sheet.id}:${word}`,
      about: "type" as const,
      heading: null,
      ...decide(
        { contains: word, type },
        rule
          ? {
              contains: ruleWords(rule.contains),
              type: starters.get(rule.type) ?? "other",
            }
          : null,
      ),
      row_count: covers(rule?.contains ?? word),
    };
  });
}

/** What became of the column said to show each asset's parent, when it does show one. */
function parentsDecision(
  sheet: StoredSheet,
  chosen: ChosenSheet,
  mapping: ImportMapping,
): ImportDecision[] {
  const column = sheet.columns.find((c) => c.id === sheet.parents?.column);
  if (!column) return [];
  const index = indexIn(column.id);
  if (index !== mapping.identify && mapping.columns[index] !== "name")
    return [];
  const rows = rowsFor(chosen, "asset");
  // The screen goes by the whole sheet, so a row of another kind can hide it.
  const held = heldColumns(chosen);
  if (
    !offersHierarchy(chosen, index) ||
    parentInputs(mapping).some((at) => held[at])
  )
    return [];
  const found = parentsShown(
    { rows },
    { ...mapping, parents: { column: index } },
  );
  if (found.size === 0) return [];
  const placed = parentsShown({ rows }, mapping);
  // With every parent cleared nothing of it was used, as after `Reject`.
  const parents = placed.size > 0 ? mapping.parents : undefined;
  // Only an answer other than what the names show is a change.
  const changed =
    parents?.rows?.filter(({ row, parent }) => {
      const shown = found.get(row)?.rows ?? [];
      return parent === null
        ? shown.length > 0
        : shown.length !== 1 || shown[0] !== parent;
    }).length ?? 0;
  return [
    {
      target: sheet.id,
      about: "parents",
      heading: column.heading,
      ...decide(
        { column: column.id },
        parents
          ? {
              column: columnId(sheet.id, parents.column),
              ...(changed > 0 && { changed }),
            }
          : null,
      ),
      // The rows it was about, one whose parent was cleared too.
      row_count: new Set([...found.keys(), ...placed.keys()]).size,
    },
  ];
}

const indexIn = (column: string) => Number(/c(\d+)$/.exec(column)?.[1]) - 1;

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
  types: readonly StoredType[],
  starters: ReadonlyMap<string, string>,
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
  for (const column of sheet.columns) {
    const { id, heading, fields } = column;
    const index = indexIn(id);
    // Hum no longer shows an older answer's proposal here, so nobody decided on it.
    const cells = table?.rows.map((row) => row.cells[index] ?? "") ?? [];
    if (isProcedureColumn(heading, cells)) continue;
    if (chosen && isShownColumn(heading, cells) && !heldColumns(chosen)[index])
      decisions.push(...valueDecisions(column, index, chosen));
    if (!fields) continue;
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
  // With no asset read from the sheet, nobody was asked about types or parents.
  const assets = chosen?.mappings.find(({ kind }) => kind === "asset");
  if (chosen && assets)
    decisions.push(
      ...typeDecisions(sheet, chosen, assets, types, starters),
      ...parentsDecision(sheet, chosen, assets),
    );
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
  types: readonly StoredType[] = [],
  /** The number of each asset type Hum still ships as it is, by its id. */
  starters: ReadonlyMap<string, string> = new Map(),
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
      types,
      starters,
    );
  });
}
