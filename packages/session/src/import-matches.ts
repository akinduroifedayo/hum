import {
  holdsEmail,
  type ImportKind,
  type ImportMapping,
  type ImportSplit,
  importChoiceFields,
  importKinds,
  readImportMapping,
  readImportSplit,
} from "./import.ts";
import type { ColumnRule } from "./import-values.ts";
import { amount, isUuid, list, object, str, unreadable } from "./parse.ts";

/** The confirmed columns, values and identifying columns of one layout. */
export interface MatchChoices {
  /** The layout: its column names in order, empty and repeated ones too. */
  headers: string[];
  /** One for each kind of record the layout holds. */
  mappings: ImportMapping[];
  split?: ImportSplit;
}

/** Whether a layout is free of anyone's email, as anything saved for reuse must be. */
export const savesNobody = ({
  headers,
  split,
}: Pick<MatchChoices, "headers" | "split">) =>
  ![...headers, ...(split?.choices.map((c) => c.value) ?? [])].some(holdsEmail);

export interface SavedMatches extends MatchChoices {
  id: string;
  name: string;
  updated_at: string;
  /** Goes up with every change, so an update can name the one it was made from. */
  version: number;
}

/** What an import asks Hum to save: the choices of these sources, as one set. */
export interface SaveMatches {
  sources: string[];
  name: string;
  /** The set to update, as it was when its choices were applied. */
  update?: { id: string; version: number };
}

export function parseSavedMatches(body: unknown): SavedMatches[] {
  return list(body, "matches").map((entry) => {
    const set = object(entry, "matches");
    const headers = list(set.headers, "headers").map((h) => str(h, "headers"));
    if (!isUuid(set.id)) return unreadable("matches");
    return {
      id: set.id,
      name: str(set.name, "name"),
      updated_at: str(set.updated_at, "updated_at"),
      version: amount(set.version, "version"),
      headers,
      mappings: list(set.mappings, "mappings").map(
        (m) => readImportMapping(m, headers.length) ?? unreadable("mappings"),
      ),
      ...(set.split
        ? {
            split:
              readImportSplit(set.split, headers.length) ?? unreadable("split"),
          }
        : {}),
    };
  });
}

export const sameHeaders = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((name, i) => name === b[i]);

/** Both lists' decisions, or null when they decide one value differently. */
function joinPairs<K, V>(
  a: readonly (readonly [K, V])[],
  b: readonly (readonly [K, V])[],
): Map<K, V> | null {
  const all = new Map(a);
  for (const [key, value] of b) {
    if (all.has(key) && all.get(key) !== value) return null;
    all.set(key, value);
  }
  return all;
}

function joinRule(
  a: ColumnRule | undefined,
  b: ColumnRule | undefined,
): ColumnRule | null {
  const either = a ?? b;
  if (!either) return null;
  if ("order" in either) {
    const orders = [a, b].flatMap((r) =>
      r && "order" in r && r.order ? [r.order] : [],
    );
    return new Set(orders).size > 1
      ? null
      : { column: either.column, order: orders[0] ?? null };
  }
  if ("separator" in either) {
    const chosen = [a, b].flatMap((r) =>
      r && "separator" in r ? [r.separator] : [],
    );
    return new Set(chosen).size > 1 ? null : either;
  }
  // A column whose values one file kept as they are has nothing to join.
  if (!a || !b || !("matches" in a && "matches" in b)) return null;
  const matches = joinPairs(
    a.matches.map(({ from, to }) => [from, to] as const),
    b.matches.map(({ from, to }) => [from, to] as const),
  );
  return (
    matches && {
      column: a.column,
      matches: Array.from(matches, ([from, to]) => ({ from, to })),
    }
  );
}

/** The different answers given. A file whose rows all say it was never asked. */
const answersOf = <T>(...answers: (T | undefined)[]): T[] => [
  ...new Set(answers.flatMap((a) => (a === undefined ? [] : [a]))),
];

function joinMapping(a: ImportMapping, b: ImportMapping): ImportMapping | null {
  if (
    a.identify !== b.identify ||
    a.columns.some((field, i) => field !== b.columns[i])
  )
    return null;
  const units = answersOf(a.stock_unit, b.stock_unit);
  const kinds = answersOf(a.meter_kind, b.meter_kind);
  if (units.length > 1 || kinds.length > 1) return null;
  const choices = (m: ImportMapping) =>
    importChoiceFields.flatMap((field) => {
      const to = m.blanks?.[field];
      return to === undefined ? [] : [[field, to] as const];
    });
  const blanks = joinPairs(choices(a), choices(b));
  if (!blanks) return null;
  const columns = new Set(
    [...(a.rules ?? []), ...(b.rules ?? [])].map((rule) => rule.column),
  );
  const rules: ColumnRule[] = [];
  for (const column of columns) {
    const of = (m: ImportMapping) => m.rules?.find((r) => r.column === column);
    const rule = joinRule(of(a), of(b));
    if (!rule) return null;
    rules.push(rule);
  }
  // Two files' rules for asset types are one list, when they agree.
  const types = joinPairs(typePairs(a), typePairs(b));
  if (!types || a.parents?.column !== b.parents?.column) return null;
  const { rules: _, types: __, blanks: ___, ...mapping } = a;
  const [stock_unit] = units;
  const [meter_kind] = kinds;
  return {
    ...mapping,
    ...(stock_unit === undefined ? {} : { stock_unit }),
    ...(meter_kind === undefined ? {} : { meter_kind }),
    ...(blanks.size ? { blanks: Object.fromEntries(blanks) } : {}),
    ...(rules.length ? { rules } : {}),
    ...(types.size
      ? {
          types: {
            rules: Array.from(types, ([contains, type]) => ({
              contains,
              type,
            })),
          },
        }
      : {}),
  };
}

const typePairs = ({ types }: ImportMapping) =>
  (types?.rules ?? []).map(({ contains, type }) => [contains, type] as const);

/** Two files of one layout as one set, or null when their choices disagree. */
export function joinChoices(
  a: MatchChoices,
  b: MatchChoices,
): MatchChoices | null {
  if (!sameHeaders(a.headers, b.headers)) return null;
  if (a.split?.column !== b.split?.column) return null;
  const pairs = (split: ImportSplit | undefined) =>
    (split?.choices ?? []).map(({ value, kind }) => [value, kind] as const);
  const kinds = joinPairs(pairs(a.split), pairs(b.split));
  if (!kinds) return null;
  const mappings: ImportMapping[] = [];
  for (const kind of importKinds) {
    const [one, two] = [a, b].map((c) => mappingOfKind(c, kind));
    if (one && two) {
      const joined = joinMapping(one, two);
      if (!joined) return null;
      mappings.push(joined);
    } else if (one || two) {
      // Only a kind column can leave a file without one of the kinds.
      if (!a.split) return null;
      mappings.push(...[one, two].flatMap((m) => m ?? []));
    }
  }
  return {
    headers: a.headers,
    mappings,
    ...(a.split
      ? {
          split: {
            column: a.split.column,
            choices: Array.from(kinds, ([value, kind]) => ({ value, kind })),
          },
        }
      : {}),
  };
}

const mappingOfKind = (choices: MatchChoices, kind: ImportKind) =>
  choices.mappings.find((m) => m.kind === kind);

/** The new choices, with what the set already knew of kinds this file didn't hold. */
export function updateChoices(
  was: MatchChoices,
  now: MatchChoices,
): MatchChoices {
  if (!now.split || was.split?.column !== now.split.column) return now;
  const known = new Set(now.split.choices.map(({ value }) => value));
  const older = was.split.choices.filter(({ value }) => !known.has(value));
  const kinds = new Set(older.map(({ kind }) => kind));
  return {
    ...now,
    mappings: [
      ...now.mappings,
      ...was.mappings.filter(
        ({ kind }) => kinds.has(kind) && !mappingOfKind(now, kind),
      ),
    ],
    split: { ...now.split, choices: [...now.split.choices, ...older] },
  };
}
