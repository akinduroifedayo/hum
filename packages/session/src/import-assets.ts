import type { ImportMapping } from "./import.ts";
import type { ImportTable } from "./import-csv.ts";
import { isObject, isUuid } from "./parse.ts";

/** One rule for asset types: a name with these words in it is of this type (Import rule 23). */
export interface ImportTypeRule {
  contains: string;
  type: string;
  /** The word the AI proposed it under, however the Admin edited it. Never saved for reuse. */
  proposed?: string;
}

/** What the Admin confirmed about the types of a file's new assets. Hum applies it to every row. */
export interface ImportTypes {
  rules: ImportTypeRule[];
  /** Their own answer for a row, over any rule: a type, none, or leave the record out. */
  rows?: { row: number; type: string | null | "left_out" }[];
}

/**
 * New assets whose row gives no parent go under the one their own name or
 * number starts with.
 */
export interface ImportParents {
  /** The column that shows it: the assets' names or their old numbers. */
  column: number;
  /** Their own answer for a row: the parent's row, or none. */
  rows?: { row: number; parent: number | null }[];
}

export const MAX_TYPE_RULES = 200;
const MAX_TYPE_WORDS_CHARS = 100;

/** Lower-case words, so `PMP-204` is `pmp` and `204`. */
export function wordsOf(text: string): string[] {
  return (
    text
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

/** Whether these words stand in the name as whole words. The last may be plural there. */
export function nameContains(name: string, contains: string): boolean {
  const held = wordsOf(name);
  const words = wordsOf(contains);
  return (
    words.length > 0 &&
    held.some((_, start) =>
      words.every((word, at) => {
        const other = held[start + at];
        return (
          other === word || (at === words.length - 1 && other === `${word}s`)
        );
      }),
    )
  );
}

/** The type a new asset gets: the Admin's own answer for one of its rows, or what its name fits. */
export function typeFor(
  { rules, rows: answers }: ImportTypes,
  rows: readonly number[],
  name: string,
): { type: string | null | "left_out" } | { unclear: string[] } {
  const answer = answers?.find(({ row }) => rows.includes(row));
  if (answer) return { type: answer.type };
  const fits = typesFor(name, rules);
  return fits.length > 1 ? { unclear: fits } : { type: fits[0] ?? null };
}

/** Every type a name fits. More than one is for a person to settle. */
export const typesFor = (
  name: string,
  rules: readonly ImportTypeRule[],
): string[] => [
  ...new Set(
    rules.flatMap(({ contains, type }) =>
      nameContains(name, contains) ? [type] : [],
    ),
  ),
];

export interface FoundParent {
  /** The parent's own name or number, as the file has it. */
  value: string;
  /** Its row. More than one when different records fit, which is an error (Import rule 4). */
  rows: number[];
  /** The Admin chose it. */
  picked?: true;
}

/** The columns `parentsShown` reads beside the one that shows the parents. */
export const parentInputs = ({
  columns,
  identify,
}: {
  columns: readonly (string | null)[];
  identify?: number | null | undefined;
}): number[] =>
  [
    identify ?? -1,
    ...["name", "parent", "location"].map((field) => columns.indexOf(field)),
  ].filter((at) => at !== -1);

/**
 * The parent each row's name or number shows, by row: the longest run of
 * whole words it starts with that is all of another record's. A parent the
 * file gives always wins, and a record at another location is never one.
 */
export function parentsShown(
  { rows }: Pick<ImportTable, "rows">,
  { columns, identify, parents }: ImportMapping,
): Map<number, FoundParent> {
  const found = new Map<number, FoundParent>();
  if (!parents) return found;
  const at = (cells: readonly string[], index: number | null) =>
    index === null || index < 0 ? "" : (cells[index] ?? "").trim();
  const records = rows.map(({ row, cells }) => {
    const text = at(cells, parents.column);
    return {
      row,
      text,
      words: wordsOf(text),
      record: at(cells, identify) || row,
      location: at(cells, columns.indexOf("location")),
      given: at(cells, columns.indexOf("parent")) !== "",
    };
  });
  const byRow = new Map(records.map((record) => [record.row, record]));
  const byWords = new Map<string, typeof records>();
  for (const record of records) {
    const key = record.words.join(" ");
    const held = byWords.get(key);
    if (held) held.push(record);
    else byWords.set(key, [record]);
  }
  const picks = new Map(parents.rows?.map((p) => [p.row, p.parent]));
  for (const { row, words, record, location, given } of records) {
    if (given) continue;
    const pick = picks.get(row);
    if (pick !== undefined) {
      const parent = pick === null ? undefined : byRow.get(pick);
      if (parent)
        found.set(row, { value: parent.text, rows: [pick ?? 0], picked: true });
      continue;
    }
    for (let length = words.length - 1; length > 0; length--) {
      const held = byWords.get(words.slice(0, length).join(" "));
      if (!held) continue;
      const fits = held.filter(
        (p) =>
          p.record !== record &&
          (!p.location || !location || p.location === location),
      );
      const different = new Map(
        fits.map((p) => [p.record, p] as const).reverse(),
      );
      const [first] = fits;
      if (first)
        found.set(row, {
          value: first.text,
          rows: [...different.values()].map((p) => p.row),
        });
      break;
    }
  }
  return found;
}

const isRow = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value > 0;
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).every((key) => keys.includes(key));

const isWords = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= MAX_TYPE_WORDS_CHARS &&
  !/[\p{Cc}\p{Cs}]/u.test(value) &&
  wordsOf(value).length > 0;

/** One answer for each row, or null when one repeats or isn't an answer. */
function readRows<T>(
  value: unknown,
  key: string,
  isAnswer: (answer: unknown) => answer is T,
): Map<number, T> | null {
  if (!Array.isArray(value)) return null;
  const rows = new Map<number, T>();
  for (const entry of value) {
    if (!isObject(entry) || !hasOnly(entry, ["row", key])) return null;
    const { row } = entry;
    const answer = entry[key];
    if (!isRow(row) || rows.has(row) || !isAnswer(answer)) return null;
    rows.set(row, answer);
  }
  return rows;
}

export function readImportTypes(value: unknown): ImportTypes | null {
  if (
    !isObject(value) ||
    !hasOnly(value, ["rules", "rows"]) ||
    !Array.isArray(value.rules) ||
    value.rules.length > MAX_TYPE_RULES
  )
    return null;
  const rules: ImportTypeRule[] = [];
  const words = new Set<string>();
  const proposals = new Set<string>();
  for (const rule of value.rules) {
    if (!isObject(rule) || !hasOnly(rule, ["contains", "type", "proposed"]))
      return null;
    const { contains, type, proposed } = rule;
    if (!isWords(contains) || !isUuid(type)) return null;
    // One rule for each run of words, so a rule is always the only one of its kind.
    const key = wordsOf(contains).join(" ");
    if (words.has(key)) return null;
    words.add(key);
    if (proposed !== undefined) {
      if (!isWords(proposed) || proposals.has(proposed)) return null;
      proposals.add(proposed);
    }
    rules.push({
      contains,
      type: type.toLowerCase(),
      ...(proposed !== undefined && { proposed }),
    });
  }
  if (value.rows === undefined) return { rules };
  const rows = readRows(
    value.rows,
    "type",
    (type): type is string | null =>
      type === null || type === "left_out" || isUuid(type),
  );
  return (
    rows && {
      rules,
      rows: Array.from(rows, ([row, type]) => ({
        row,
        type: type && type.toLowerCase(),
      })),
    }
  );
}

export function readImportParents(
  value: unknown,
  { columns, identify }: Pick<ImportMapping, "columns" | "identify">,
): ImportParents | null {
  if (!isObject(value) || !hasOnly(value, ["column", "rows"])) return null;
  const { column } = value;
  if (
    typeof column !== "number" ||
    (column !== identify && columns[column] !== "name")
  )
    return null;
  if (value.rows === undefined) return { column };
  const rows = readRows(
    value.rows,
    "parent",
    (parent): parent is number | null => parent === null || isRow(parent),
  );
  return (
    rows && {
      column,
      rows: Array.from(rows, ([row, parent]) => ({ row, parent })),
    }
  );
}

/** What a file of the same layout can reuse: the rules, never an answer about one row. */
export const reusableTypes = ({ rules }: ImportTypes): ImportTypes => ({
  rules: rules.map(({ contains, type }) => ({ contains, type })),
});
