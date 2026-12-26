import type { ImportMapping, ImportTable } from "@hum/session";
import {
  type ImportQuestionDraft,
  type ImportScopeColumn,
  wordsOf,
} from "./import-ai-proposals.ts";
import { isShipped } from "./import-ai-registry.ts";

/** Whether `phrase` stands in `name` as whole words. Its last word may be plural. */
function containsPhrase(
  name: readonly string[],
  phrase: readonly string[],
): boolean {
  return name.some((_, start) =>
    phrase.every((word, at) => {
      const held = name[start + at];
      return held === word || (at === phrase.length - 1 && held === `${word}s`);
    }),
  );
}

const phraseOf = (text: string) => wordsOf(text).join(" ");

const phrasesOf = (names: readonly string[]) =>
  // i18n-ignore: how Hum's own type names join two things, as in "Fan or blower"
  names.flatMap((name) => name.split(/ or |[,()]/).map(phraseOf));

const shippedWords = (types: readonly string[]) =>
  new Set(phrasesOf(types.filter((name) => isShipped("asset.type", name))));

function rowsWith({ cells }: ImportScopeColumn, phrase: string): number[] {
  const words = phrase.split(" ");
  return cells
    .filter(({ text }) => containsPhrase(wordsOf(text), words))
    .map(({ row }) => row);
}

export interface ImportTypeRules {
  /** The site's asset types, by name. */
  names: readonly string[];
  /** A person's own words for a rule. */
  typed?: readonly string[];
}

/**
 * One rule for each word: a name containing it is of the type answered. The
 * words sent are those of the shipped type names alone, whatever the file
 * holds, so they say nothing about it.
 */
export function typeQuestions(
  column: ImportScopeColumn,
  { names, typed = [] }: ImportTypeRules,
): ImportQuestionDraft[] {
  const { id, sent } = column;
  const shipped = shippedWords(names);
  const site = new Set(phrasesOf(names));
  const words = new Set([...shipped, ...site, ...typed.map(phraseOf)]);
  return [...words].filter(Boolean).map((contains, at) => {
    const rows = rowsWith(column, contains);
    return {
      id: `${id}:asset.type:${at + 1}`,
      job: "asset_types",
      column: id,
      about: contains,
      ask:
        "kept" in sent
          ? sent
          : shipped.has(contains)
            ? { packet: { ask: "asset.type", header: sent.header, contains } }
            : { kept: site.has(contains) ? "manual_only" : "typed" },
      options: names.map((name) => ({ value: `asset.type:${name}`, rows })),
      rows,
    };
  });
}

/**
 * The words of the asset names that no shipped rule covers, most rows first,
 * for a person to pick one as a rule. The rows are those the rule would change.
 */
export function uncoveredWords(
  column: ImportScopeColumn,
  { names }: ImportTypeRules,
): { word: string; rows: number[]; count: number }[] {
  const covered = new Set(
    [...shippedWords(names)].flatMap((phrase) => phrase.split(" ")),
  );
  const words = new Set(column.cells.flatMap(({ text }) => wordsOf(text)));
  const singular = (word: string) => word.replace(/s$/, "");
  return [...words]
    .filter(
      (word) =>
        /\p{L}{2}/u.test(word) &&
        !covered.has(word) &&
        !covered.has(singular(word)) &&
        (singular(word) === word || !words.has(singular(word))),
    )
    .map((word) => {
      const rows = rowsWith(column, word);
      return { word, rows, count: rows.length };
    })
    .sort((a, b) => b.count - a.count || (a.word < b.word ? -1 : 1));
}

export interface ImportParents {
  linked: { row: number; parent: number }[];
  /** Two or more records fit as the nearest parent, so the row is an error (Import rule 4). */
  unclear: { row: number; matches: number[] }[];
}

/**
 * Each row's nearest parent on its sheet: the longest other name or number
 * that this row's own begins with, by whole words. Rows with one old number
 * are one record. A row whose parent the file gives is left to it.
 */
export function parentsBy(
  { rows }: ImportTable,
  { columns, identify }: ImportMapping,
  rule: string,
): ImportParents {
  const at = rule === "parent:number" ? identify : columns.indexOf("name");
  const given = columns.indexOf("parent");
  const records = rows.map(({ row, cells }) => ({
    row,
    words: wordsOf(cells[at ?? -1] ?? ""),
    record: (identify !== null && cells[identify]?.trim()) || row,
    given: (cells[given] ?? "").trim() !== "",
  }));
  const holders = new Map<string, Map<string | number, number>>();
  for (const { row, words, record } of records) {
    const key = words.join(" ");
    const held = holders.get(key) ?? new Map<string | number, number>();
    if (!held.has(record)) held.set(record, row);
    holders.set(key, held);
  }
  const parents: ImportParents = { linked: [], unclear: [] };
  for (const { row, words, given } of records) {
    if (given) continue;
    for (let length = words.length - 1; length > 0; length--) {
      const held = holders.get(words.slice(0, length).join(" "));
      if (!held) continue;
      const [parent, ...others] = held.values();
      if (parent !== undefined && others.length === 0)
        parents.linked.push({ row, parent });
      else parents.unclear.push({ row, matches: [...held.values()] });
      break;
    }
  }
  return parents;
}

/** Whether a sheet's names or numbers show what each asset or location is part of. */
export function parentQuestion(
  sheet: string,
  table: ImportTable,
  mapping: ImportMapping,
  name: ImportScopeColumn,
  number: ImportScopeColumn | null,
): ImportQuestionDraft {
  const options = ["parent:name", ...(number ? ["parent:number"] : [])].map(
    (value) => {
      const { linked, unclear } = parentsBy(table, mapping, value);
      return { value, rows: [...linked, ...unclear].map(({ row }) => row) };
    },
  );
  const sentNumber = number && !("kept" in number.sent) ? number.sent : null;
  return {
    id: `${sheet}:parent`,
    job: "hierarchy",
    column: name.id,
    about: name.heading,
    ask:
      "kept" in name.sent
        ? name.sent
        : {
            packet: {
              ask: "parent",
              name: name.sent.header,
              ...(sentNumber && {
                number: sentNumber.header,
                samples: sentNumber.samples ?? [],
              }),
            },
          },
    options,
    by_hand: sentNumber ? [] : ["parent:number"],
    rows: [...new Set(options.flatMap(({ rows }) => rows))],
  };
}
