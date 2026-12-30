import { isDeepStrictEqual } from "node:util";
import {
  type ImportFieldWord,
  type ImportKind,
  type ImportProposalColumn,
  type ImportProposalOf,
  type ImportSplit,
  type ImportSystemHint,
  type ImportTable,
  importKinds,
  importProposalKinds,
  type KindChoice,
} from "@hum/session";
import { isFormal } from "./import-ai-formal.ts";
import { columnId, columnRule, sheetId } from "./import-ai-input.ts";
import { kindValue } from "./import-ai-outputs.ts";
import {
  type ImportKindColumn,
  kindColumn,
  tableOf,
} from "./import-ai-sources.ts";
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
  kinds: StoredProposal<ImportKind> | null;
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
const isProposable = (kinds: readonly string[]): boolean =>
  kinds.every((kind) => importProposalKinds.some((known) => known === kind));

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

/** What a person is shown of a kept answer about one sheet. */
export interface VisibleProposals {
  /** Null when Hum didn't ask about the sheet. */
  kinds: ImportProposalOf<ImportKind> | null;
  /** `found` is the column in the sheet. Null when its file is left out. */
  split: { words: StoredSplit; found: ImportKindColumn | null } | null;
  columns: (Pick<
    ImportProposalColumn,
    "id" | "index" | "proposal" | "manual"
  > & {
    /** Hum's own word for the heading. */
    heading: string;
  })[];
}

/** In one order of keys: `jsonb` keeps its own. */
const shownIf = <T>(
  proposal: StoredProposal<T> | null | undefined,
  shows: (values: T[]) => boolean,
): ImportProposalOf<T> =>
  proposal && shows(proposal.values)
    ? {
        group: "needs_a_look",
        values: proposal.values,
        reason: proposal.reason,
      }
    : { group: "cant_place" };

const kindsShown = ({ kinds }: StoredSheet) => shownIf(kinds, isProposable);

/**
 * The one reading of a kept answer beside its sheet, for the screen and the
 * audit alike. All of it goes by the sheet's own rows and headings under
 * today's rules, never by what was stored of them.
 */
export function visibleProposals(
  id: string,
  asked: StoredSheet | undefined,
  table: ImportTable,
): VisibleProposals {
  const found = asked?.split ? kindColumn(table) : null;
  return {
    kinds: asked ? kindsShown(asked) : null,
    split: found && { words: splitWords(id, found), found },
    columns: table.headers.map((source, index) => {
      const column = columnId(id, index);
      const kept = asked?.columns.find((c) => c.id === column);
      const { header, manual, formal } = columnRule(
        source,
        table.rows.map((row) => row.cells[index] ?? ""),
      );
      return {
        id: column,
        index,
        heading: header,
        manual,
        proposal:
          kept && !manual
            ? shownIf(kept.fields, (fields) => isFormal(fields, formal))
            : null,
      };
    }),
  };
}

/**
 * The same for a sheet whose file the import leaves out. There are no rows to
 * read it by, so only what Hum noted when it checked them can tell.
 */
function visibleWithoutFile(asked: StoredSheet): VisibleProposals {
  const { split } = asked;
  return {
    kinds: kindsShown(asked),
    split:
      split &&
      asked.split_found &&
      isProposable(split.choices.map(({ kind }) => kind))
        ? { words: split, found: null }
        : null,
    columns: asked.columns.map(({ id, heading, fields }) => {
      const { header, manual } = columnRule(heading, []);
      return {
        id,
        index: Number(/c(\d+)$/.exec(id)?.[1]) - 1,
        heading: header,
        manual,
        proposal: manual
          ? null
          : shownIf(
              fields,
              (words) =>
                fields?.formal === true &&
                isProposable(words.map((word) => word.replace(/\..*/, ""))),
            ),
      };
    }),
  };
}

function sheetDecisions(
  sheet: StoredSheet,
  chosen: ChosenSheet | undefined,
  visible: VisibleProposals,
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
  if (visible.kinds?.group === "needs_a_look")
    add(
      "kinds",
      decide(sorted(visible.kinds.values), kinds.length ? sorted(kinds) : null),
      chosen && kinds.length ? rowsOf(chosen, kinds) : rows,
    );
  if (visible.split)
    add(
      "split",
      decide(
        visible.split.words,
        chosen?.split ? splitWords(sheet.id, chosen.split) : null,
      ),
      rows,
    );
  for (const { id, index, heading, proposal } of visible.columns) {
    if (proposal?.group !== "needs_a_look") continue;
    const used = sorted(
      chosen?.mappings.flatMap(({ kind, columns }) =>
        columns[index] ? [`${kind}.${columns[index]}`] : [],
      ) ?? [],
    );
    const outcome = decide(sorted(proposal.values), used.length ? used : null);
    // The rows it filled, or for a rejected one those it would have filled.
    const held = importKinds.filter((kind) =>
      (used.length ? used : proposal.values).some((word) =>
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
 * The place in the set of each file an import sends, by the ids Hum's answer
 * gave them. Null unless there is one id for each file, and none twice.
 */
export function readProposalFiles(
  value: unknown,
  uploads: number,
): number[] | null {
  if (!Array.isArray(value) || value.length !== uploads) return null;
  const places = value.map((id) =>
    typeof id === "string" && /^f[1-9]\d*$/.test(id)
      ? Number(id.slice(1)) - 1
      : null,
  );
  return places.every((place) => place !== null) &&
    new Set(places).size === uploads
    ? places
    : null;
}

/** Which of an import's files a kept answer's file is. */
type Owner =
  | { is: "imported"; upload: number }
  | { is: "left_out" }
  /**
   * Files with the same bytes were asked about, and the import has one or more
   * of them without saying which. A set keeps no file name, and an import may
   * leave some out or send them in another order, so nothing tells.
   */
  | { is: "unknown" };

function ownerOf(
  at: number,
  files: readonly StoredFile[],
  hashes: readonly string[],
  places: readonly number[] | undefined,
): Owner {
  if (places) {
    const upload = places.indexOf(at);
    return upload === -1 ? { is: "left_out" } : { is: "imported", upload };
  }
  const sha256 = files[at]?.sha256 ?? "";
  const upload = hashes.indexOf(sha256);
  if (upload === -1) return { is: "left_out" };
  return files.filter((file) => file.sha256 === sha256).length > 1
    ? { is: "unknown" }
    : { is: "imported", upload };
}

/**
 * Whether every file is one the set is about, with its heading rows. A place
 * the import names has to hold that very file.
 */
function isAbout(
  files: readonly StoredFile[],
  { hashes, chosen }: Pick<ReadSet, "hashes" | "chosen">,
  places: readonly number[] | undefined,
): boolean {
  const copies = (all: readonly string[], hash: string) =>
    all.filter((one) => one === hash).length;
  const asked = files.map(({ sha256 }) => sha256);
  return hashes.every(
    (hash, upload) =>
      copies(hashes, hash) <= copies(asked, hash) &&
      files.some(
        ({ sha256, sheets }, file) =>
          sha256 === hash &&
          (!places || places[upload] === file) &&
          chosen.every((sheet) => {
            if (sheet.upload !== upload) return true;
            const id = sheetId(file, sheet.position);
            const about = sheets.find((s) => s.id === id);
            return !about || about.header_row === sheet.header_row;
          }),
      ),
  );
}

/**
 * What an import did with each proposal of a set that the screen shows, worked
 * out from what it mapped. Null when the set isn't about these files, sheets
 * and heading rows. A file or sheet the import leaves out rejects its
 * proposals. A file whose owner is unknown has no decisions at all. `places`
 * is where each file is in the set, from an import that says.
 */
export function importDecisions(
  files: readonly StoredFile[],
  read: Pick<ReadSet, "hashes" | "chosen" | "unchosen">,
  places?: readonly number[],
): ImportDecision[] | null {
  if (!isAbout(files, read, places)) return null;
  return files.flatMap((file, at) => {
    const owner = ownerOf(at, files, read.hashes, places);
    if (owner.is === "unknown") return [];
    return file.sheets.flatMap((sheet) => {
      if (owner.is === "left_out")
        return sheetDecisions(sheet, undefined, visibleWithoutFile(sheet));
      const here = (s: { upload: number; position: number }) =>
        s.upload === owner.upload && sheetId(at, s.position) === sheet.id;
      const chosen = read.chosen.find(here);
      const source = read.unchosen.find(here)?.source;
      const table = chosen ?? (source && tableOf(source, sheet.header_row));
      // The screen shows no proposal on a sheet it can't read.
      return table && !("problem" in table)
        ? sheetDecisions(
            sheet,
            chosen,
            visibleProposals(sheet.id, sheet, table),
          )
        : [];
    });
  });
}
