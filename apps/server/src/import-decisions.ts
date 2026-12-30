import { isDeepStrictEqual } from "node:util";
import { t } from "@hum/i18n/server";
import {
  type ImportAiKind,
  type ImportFieldWord,
  type ImportMapping,
  type ImportProposalColumn,
  type ImportProposalOf,
  type ImportSplit,
  type ImportSystemHint,
  type ImportTable,
  type ImportValueField,
  importKinds,
  isImportAiKind,
  type KindChoice,
  nameContains,
  parentInputs,
  parentsShown,
  pmScheduleWords,
  wordsOf,
} from "@hum/session";
import { isFormal } from "./import-ai-formal.ts";
import {
  columnId,
  columnRule,
  heldColumns,
  offersHierarchy,
  sheetId,
  sheetWords,
} from "./import-ai-input.ts";
import { closedValue, kindValue, MASK } from "./import-ai-outputs.ts";
import {
  type ImportKindColumn,
  kindColumn,
  tableOf,
} from "./import-ai-sources.ts";
import { canMean, equipmentWords } from "./import-ai-terms.ts";
import {
  type ScheduleColumns,
  scheduleColumns,
  scheduleInputs,
} from "./import-pm-proposals.ts";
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
  /** Local field positions only, separate from the provider's answer. */
  schedule?: ScheduleColumns;
  /** Older sets checked only the split spelling. Without the file we need both. */
  schedule_checked?: true | "both_spellings";
  /** The kinds a person confirmed before Hum asked. An older answer doesn't say. */
  confirmed?: readonly ImportAiKind[];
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
const isProposable = (kinds: readonly string[]): boolean =>
  kinds.every(isImportAiKind);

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
  { index, heading, values }: VisibleProposals["columns"][number],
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
      if (!said) continue;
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
  { words }: VisibleProposals,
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
    // A word this sheet doesn't show to be an asset's was never offered on it,
    // nor a type the company archived or renamed.
    if (
      !words.has(word) ||
      ![...starters.values()].includes(type) ||
      covers(word) === 0
    )
      return [];
    // A rule that says the same accepts it, however the person got there.
    const rules = mapping.types?.rules ?? [];
    const rule =
      rules.find(
        (r) => ruleWords(r.contains) === word && starters.get(r.type) === type,
      ) ??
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
  { parents: shows, columns }: VisibleProposals,
  chosen: ChosenSheet,
  mapping: ImportMapping,
): ImportDecision[] {
  const column = columns.find(({ index }) => index === shows?.column);
  if (!column) return [];
  const { index } = column;
  if (index !== mapping.identify && mapping.columns[index] !== "name")
    return [];
  const rows = rowsFor(chosen, "asset");
  // The screen goes by the whole sheet, so a row of another kind can hide it.
  const held = heldColumns(chosen);
  if (parentInputs(mapping).some((at) => held[at])) return [];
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
  kinds: ImportProposalOf<ImportAiKind | "pm"> | null;
  /** `found` is the column in the sheet. Null when its file is left out. */
  split: { words: StoredSplit; found: ImportKindColumn | null } | null;
  columns: (Pick<
    ImportProposalColumn,
    "id" | "index" | "proposal" | "manual" | "localOnly"
  > & {
    /** Hum's own word for the heading. */
    heading: string;
    /** What its listed words mean, with every way the column writes each. */
    values: (StoredValue & { from: string[] })[];
    /** An instruction in it rules out any value, type or hierarchy. */
    held: boolean;
  })[];
  /** The place of the column that shows each asset's parent. */
  parents: { column: number; reason: string } | null;
  /** The equipment words of its asset names, which a rule for a type needs. */
  words: ReadonlySet<string>;
}

/** Every way a column writes one of Hum's listed words, in any of its rows. */
const spelled = (cells: readonly string[], word: string): string[] => [
  ...new Set(
    cells
      .map((cell) => cell.trim())
      .filter((cell) => cell !== "" && closedValue(cell) === word),
  ),
];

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

/** Use the very same local proposals for review and audit. Never add one to
 * an older answer or to a sheet whose schedule no longer checks out. */
function withSchedule(
  visible: VisibleProposals,
  asked?: StoredSheet,
  table?: ImportTable,
): VisibleProposals {
  const schedule = asked?.schedule;
  if (
    !schedule ||
    asked.confirmed?.length ||
    asked.split ||
    (!table && asked.schedule_checked !== "both_spellings") ||
    (table && !isDeepStrictEqual(schedule, scheduleColumns(table, asked)))
  )
    return visible;
  const kinds = visible.kinds;
  const reason = t("server.import.pmSchedule");
  visible.kinds = {
    group: "needs_a_look",
    values: kinds?.group === "needs_a_look" ? [...kinds.values, "pm"] : ["pm"],
    reason:
      kinds?.group === "needs_a_look"
        ? [kinds.reason, reason].join(" ")
        : reason,
  };
  for (const [key, word] of Object.entries(schedule)) {
    if (!pmScheduleWords.includes(word)) continue;
    const index = Number(key);
    const heading = word.slice(3).replaceAll("_", " ");
    let column = visible.columns.find((c) => c.index === index);
    if (!column) {
      // A file left out has only the columns dispatched to the provider.
      column = {
        index,
        id: columnId(asked.id, index),
        heading,
        manual: null,
        proposal: null,
        values: [],
        held: false,
      };
      visible.columns.push(column);
    }
    if (column.held || column.manual === "procedure") continue;
    const previous = column.proposal;
    if (!previous) {
      column.localOnly = true;
      column.manual = null;
      column.heading = heading;
    }
    const why = t("server.import.pmColumn");
    column.proposal = {
      group: "needs_a_look",
      values:
        previous?.group === "needs_a_look"
          ? [...previous.values, word]
          : [word],
      reason:
        previous?.group === "needs_a_look"
          ? [previous.reason, why].join(" ")
          : why,
    };
  }
  return visible;
}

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
  const held = asked ? heldColumns(table) : [];
  const manualSchedule = asked && scheduleInputs(table) === null;
  const parent = table.headers.findIndex(
    (_, at) => columnId(id, at) === asked?.parents?.column,
  );
  const visible: VisibleProposals = {
    kinds: asked ? kindsShown(asked) : null,
    split: found && { words: splitWords(id, found), found },
    columns: table.headers.map((source, index) => {
      const column = columnId(id, index);
      const kept = asked?.columns.find((c) => c.id === column);
      const cells = table.rows.map((row) => row.cells[index] ?? "");
      const { header, manual, formal } = columnRule(source, cells);
      return {
        id: column,
        index,
        heading: header,
        manual,
        proposal:
          kept && !manual
            ? shownIf(kept.fields, (fields) => isFormal(fields, formal))
            : null,
        values:
          manual || held[index]
            ? []
            : (kept?.values ?? []).flatMap((value) => {
                const { word, field, to } = value;
                if (manualSchedule && field.startsWith("pm.")) return [];
                const from = spelled(cells, word).filter((cell) => cell !== to);
                return from.length && canMean(word, field, to)
                  ? [{ ...value, from }]
                  : [];
              }),
        held: held[index] ?? false,
      };
    }),
    parents:
      asked?.parents && parent !== -1 && offersHierarchy(table, parent)
        ? { column: parent, reason: asked.parents.reason }
        : null,
    words: asked ? sheetWords(table, asked.confirmed) : new Set(),
  };
  return withSchedule(visible, asked, table);
}

/**
 * The same for a sheet whose file the import leaves out. There are no rows to
 * read it by, so only what Hum noted when it checked them can tell.
 */
function visibleWithoutFile(asked: StoredSheet): VisibleProposals {
  const { split } = asked;
  const visible: VisibleProposals = {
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
        // Shown only once a person mapped the sheet, which nothing sent tells.
        values: [],
        held: false,
      };
    }),
    parents: null,
    words: new Set(),
  };
  return withSchedule(visible, asked);
}

function sheetDecisions(
  sheet: StoredSheet,
  chosen: ChosenSheet | undefined,
  visible: VisibleProposals,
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
  for (const column of visible.columns) {
    const { id, index, heading, proposal } = column;
    if (chosen) decisions.push(...valueDecisions(column, chosen));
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
  // With no asset read from the sheet, nobody was asked about types or parents.
  const assets = chosen?.mappings.find(({ kind }) => kind === "asset");
  if (chosen && assets)
    decisions.push(
      ...typeDecisions(sheet, visible, chosen, assets, types, starters),
      ...parentsDecision(sheet, visible, chosen, assets),
    );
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
  types: readonly StoredType[] = [],
  /** The number of each asset type Hum still ships as it is, by its id. */
  starters: ReadonlyMap<string, string> = new Map(),
): ImportDecision[] | null {
  if (!isAbout(files, read, places)) return null;
  return files.flatMap((file, at) => {
    const owner = ownerOf(at, files, read.hashes, places);
    if (owner.is === "unknown") return [];
    return file.sheets.flatMap((sheet) => {
      if (owner.is === "left_out")
        return sheetDecisions(
          sheet,
          undefined,
          visibleWithoutFile(sheet),
          types,
          starters,
        );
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
            types,
            starters,
          )
        : [];
    });
  });
}
