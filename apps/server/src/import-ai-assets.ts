import { assetTypeDrawings } from "@hum/session";
import {
  type ImportQuestion,
  type ImportScope,
  openColumn,
  wordsOf,
} from "./import-ai-proposals.ts";

/**
 * The starter types' names as Hum ships them. A site can rename a starter and
 * its key stays, so only the name itself shows whose it is.
 */
const SHIPPED_TYPES = new Set<string>(
  assetTypeDrawings.map(({ name }) => name),
);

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

/**
 * One rule for each word: a name containing it is of the type answered, as
 * `type:<name>`. The words sent are those of the shipped type names alone,
 * whatever the file holds, so they say nothing about it. A site's own type
 * names and a person's words are never sent.
 */
export function assetTypeQuestions(
  scope: ImportScope,
  {
    column: id,
    types,
    typed = [],
  }: {
    column: string;
    types: readonly { name: string }[];
    typed?: readonly string[];
  },
): ImportQuestion[] | null {
  const column = openColumn(scope, id);
  if (!column) return null;
  const { sent, sheet, cells } = column;
  const assets = cells.map(({ row, text }) => ({ row, words: wordsOf(text) }));
  const phrase = (text: string) => wordsOf(text).join(" ");
  const phrasesOf = (names: string[]) =>
    // i18n-ignore: how Hum's own type names join two things, as in "Fan or blower"
    names.flatMap((name) => name.split(/ or |[,()]/).map(phrase));
  const names = types.map(({ name }) => name);
  const shipped = names.filter((name) => SHIPPED_TYPES.has(name));
  const sentWords = new Set(phrasesOf(shipped));
  const siteWords = new Set(phrasesOf(names));
  const all = [
    ...new Set([...sentWords, ...siteWords, ...typed.map(phrase)]),
  ].filter(Boolean);
  return all.map((contains, at) => {
    const rows = assets
      .filter(({ words }) => containsPhrase(words, contains.split(" ")))
      .map(({ row }) => row);
    return {
      id: `${id}:type:${at + 1}`,
      job: "asset_types",
      sheet,
      column: id,
      about: contains,
      ask: !sent
        ? { kept: "heading_masked" }
        : sentWords.has(contains)
          ? { packet: { ask: "type", header: sent.header, contains } }
          : { kept: siteWords.has(contains) ? "site_names" : "typed" },
      options: names.map((name) => `type:${name}`),
      sendable: shipped.map((name) => `type:${name}`),
      rowsFor: () => rows,
      supports: () => true,
    };
  });
}

type ParentRule = "parent:name" | "parent:number";

interface ParentColumns {
  name: string;
  number?: string | null;
  /** The parent the file already gives. Such a row is left to it (Import rule 4). */
  parent?: string | null;
}

function openParentColumns(
  scope: ImportScope,
  { name, number = null, parent = null }: ParentColumns,
) {
  const open = (id: string | null) =>
    id === null ? null : openColumn(scope, id);
  const columns = {
    name: open(name),
    number: open(number),
    parent: open(parent),
  };
  const opened = [columns.name, columns.number, columns.parent];
  if (
    !columns.name ||
    (number !== null && !columns.number) ||
    (parent !== null && !columns.parent) ||
    opened.some((column) => column && column.sheet !== columns.name?.sheet)
  )
    return null;
  return { ...columns, name: columns.name };
}

export interface ImportParents {
  linked: { row: number; parent: number }[];
  /** Two or more rows fit as the nearest parent. A person picks (Import rule 4). */
  unclear: { row: number; matches: number[] }[];
}

/**
 * Each row's nearest parent on its sheet: the longest other name or number
 * that this row's own begins with, by whole words.
 */
export function parentsBy(
  scope: ImportScope,
  columns: ParentColumns,
  rule: ParentRule,
): ImportParents | null {
  const open = openParentColumns(scope, columns);
  if (!open) return null;
  const keyed = (rule === "parent:name" ? open.name : open.number)?.cells ?? [];
  const given = new Set(
    open.parent?.cells.filter(({ text }) => text !== "").map(({ row }) => row),
  );
  const rows = keyed.map(({ row, text }) => ({ row, words: wordsOf(text) }));
  const holders = new Map<string, number[]>();
  for (const { row, words } of rows) {
    const key = words.join(" ");
    holders.set(key, [...(holders.get(key) ?? []), row]);
  }
  const parents: ImportParents = { linked: [], unclear: [] };
  for (const { row, words } of rows) {
    if (given.has(row)) continue;
    for (let length = words.length - 1; length > 0; length--) {
      const matches = holders.get(words.slice(0, length).join(" "));
      if (!matches) continue;
      const [parent, ...others] = matches;
      if (parent !== undefined && others.length === 0)
        parents.linked.push({ row, parent });
      else parents.unclear.push({ row, matches });
      break;
    }
  }
  return parents;
}

/** Whether a sheet's names or numbers show what each asset or location is part of. */
export function parentQuestion(
  scope: ImportScope,
  columns: ParentColumns,
): ImportQuestion | null {
  const open = openParentColumns(scope, columns);
  if (!open) return null;
  const { name, number } = open;
  const linkedBy = (rule: ParentRule) =>
    parentsBy(scope, columns, rule)?.linked.map(({ row }) => row) ?? [];
  const rows: Record<string, number[]> = {
    "parent:name": linkedBy("parent:name"),
    ...(number && { "parent:number": linkedBy("parent:number") }),
  };
  return {
    id: `${name.sheet}:parent`,
    job: "hierarchy",
    sheet: name.sheet,
    column: name.id,
    about: name.heading,
    ask: name.sent
      ? {
          packet: {
            ask: "parent",
            name: name.sent.header,
            ...(number?.sent && {
              number: number.sent.header,
              samples: number.sent.samples ?? [],
            }),
          },
        }
      : { kept: "heading_masked" },
    options: Object.keys(rows),
    sendable: ["parent:name", ...(number?.sent ? ["parent:number"] : [])],
    rowsFor: (option) => rows[option] ?? [],
    supports: () => true,
  };
}
