import {
  type FoundParent,
  type ImportParents,
  type ImportProposedType,
  type ImportTypeRule,
  type ImportTypes,
  nameContains,
  parentsShown,
  typeFor,
  wordsOf,
} from "@hum/session";
import { type Draft, kindTable, type Matching } from "./import-model.ts";

/** What an import can say of its assets beyond their columns (Import rules 23 and 25). */

/** An asset type a new asset can take: not archived, and with no detail it must have. */
export interface TypeChoice {
  id: string;
  name: string;
}

/** One asset of a file, with every row that describes it. */
export interface NamedAsset {
  row: number;
  rows: number[];
  name: string;
}

/**
 * Keeps what was worked out about an object that never changes. A page draws
 * often, and a file can hold thousands of names.
 */
function once<K extends object, T>(make: (about: K, key: string) => T) {
  const held = new WeakMap<K, Map<string, T>>();
  return (about: K, key = ""): T => {
    const known = held.get(about) ?? new Map<string, T>();
    held.set(about, known);
    const had = known.get(key);
    if (had !== undefined) return had;
    const made = make(about, key);
    known.set(key, made);
    return made;
  };
}

export const assetMatch = (draft: Draft) =>
  draft.matches.find((m) => m.kind === "asset");

/** The assets of a file, once its names have a column. */
export const assetsOf = (draft: Draft): readonly NamedAsset[] => named(draft);
const named = once((draft: Draft): NamedAsset[] => {
  const matching = assetMatch(draft);
  const table = matching && kindTable(draft, "asset");
  const name = matching?.columns.indexOf("name") ?? -1;
  if (!table || name === -1) return [];
  const identify = matching?.identify;
  const found = new Map<string, NamedAsset>();
  for (const { row, cells } of table.rows) {
    const text = (cells[name] ?? "").trim();
    const id =
      typeof identify === "number" ? (cells[identify] ?? "").trim() : "";
    const key = id || `#${row}`;
    const held = found.get(key);
    if (held) held.rows.push(row);
    else if (text) found.set(key, { row, rows: [row], name: text });
  }
  return [...found.values()];
});

export const coveredBy = (assets: readonly NamedAsset[], contains: string) =>
  covered(assets, contains);
const covered = once((assets: readonly NamedAsset[], contains) =>
  assets.filter(({ name }) => nameContains(name, contains)),
);

/** The assets the rules leave: those two types fit, and those none does. */
export const typesLeft = (
  assets: readonly NamedAsset[],
  types: ImportTypes | undefined,
) => left(assets, types && JSON.stringify(types));
const left = once((assets: readonly NamedAsset[], said) => {
  const types: ImportTypes | null = said ? JSON.parse(said) : null;
  const unclear: (NamedAsset & { fits: string[] })[] = [];
  const none: NamedAsset[] = [];
  for (const asset of assets) {
    if (types?.rows?.some(({ row }) => asset.rows.includes(row))) continue;
    const got = types ? typeFor(types, asset.rows, asset.name) : { type: null };
    if ("unclear" in got) unclear.push({ ...asset, fits: got.unclear });
    else if (got.type === null) none.push(asset);
  }
  return { unclear, none };
});

const sameWords = (a: string, b: string) =>
  wordsOf(a).join(" ") === wordsOf(b).join(" ");

/** Whether a rule for these words, or the edited one that began as them, is there. */
export const ruledBy = (
  types: ImportTypes | undefined,
  { contains }: Pick<ImportProposedType, "contains">,
) =>
  types?.rules.some(
    (r) => r.proposed === contains || sameWords(r.contains, contains),
  ) ?? false;

/** Adds a rule, in place of the one for the same words. */
export function withRule(matching: Matching, rule: ImportTypeRule): Matching {
  const { rules = [], rows } = matching.types ?? {};
  return {
    ...matching,
    types: {
      rules: [
        ...rules.filter((r) => !sameWords(r.contains, rule.contains)),
        rule,
      ],
      ...(rows && { rows }),
    },
  };
}

/** Why these rules can't be used yet, or null. */
export function ruleProblem(
  rules: readonly { contains: string; type: string }[],
): "words" | "type" | "twice" | null {
  const seen = new Set<string>();
  for (const { contains, type } of rules) {
    const key = wordsOf(contains).join(" ");
    if (!key) return "words";
    if (!type) return "type";
    if (seen.has(key)) return "twice";
    seen.add(key);
  }
  return null;
}

/** The Admin's own answers for single assets, beside those they gave before. */
export function withTypeRows(
  matching: Matching,
  answers: NonNullable<ImportTypes["rows"]>,
): Matching {
  const { rules = [], rows = [] } = matching.types ?? {};
  const fresh = new Set(answers.map(({ row }) => row));
  return {
    ...matching,
    types: {
      rules,
      rows: [...rows.filter(({ row }) => !fresh.has(row)), ...answers],
    },
  };
}

export interface ParentGroup {
  parent: FoundParent;
  children: { row: number; value: string; found: FoundParent }[];
}

/** Each parent with the assets under it, as the file orders them. */
export const parentGroups = (draft: Draft, parents: ImportParents) =>
  grouped(draft, JSON.stringify(parents));
const grouped = once((draft: Draft, said): ParentGroup[] => {
  const parents: ImportParents = JSON.parse(said);
  const matching = assetMatch(draft);
  const table = matching && kindTable(draft, "asset");
  if (!table || !matching) return [];
  const mapping = {
    kind: matching.kind,
    identify: matching.identify ?? null,
    columns: matching.columns.map((c) =>
      c === "" || c === "left_out" ? null : c,
    ),
    parents,
  };
  const cells = new Map(table.rows.map((r) => [r.row, r.cells]));
  const groups = new Map<string, ParentGroup>();
  const seen = new Set<string>();
  for (const [row, found] of parentsShown(table, mapping)) {
    const own = cells.get(row) ?? [];
    const id =
      typeof matching.identify === "number"
        ? (own[matching.identify] ?? "").trim()
        : "";
    // Several rows of one record are one asset.
    if (id && seen.has(id)) continue;
    seen.add(id);
    const key = JSON.stringify([found.value, found.rows]);
    const child = { row, value: (own[parents.column] ?? "").trim(), found };
    const group = groups.get(key);
    if (group) group.children.push(child);
    else groups.set(key, { parent: found, children: [child] });
  }
  return [...groups.values()];
});

export const childCount = (groups: readonly ParentGroup[]) =>
  groups.reduce((sum, { children }) => sum + children.length, 0);

/** The column whose names or numbers show the most parents, for an Admin with no AI. */
export function parentsByHand(draft: Draft): ImportParents | null {
  const matching = assetMatch(draft);
  if (!matching) return null;
  const columns = new Set([
    matching.columns.indexOf("name"),
    matching.identify ?? -1,
  ]);
  let best: ImportParents | null = null;
  let most = 0;
  for (const column of columns) {
    if (column === -1) continue;
    const count = childCount(parentGroups(draft, { column }));
    if (count > most) {
      best = { column };
      most = count;
    }
  }
  return best;
}

/** Whether the hierarchy's column still is one of the assets' names or numbers. */
export const parentsHold = ({ columns, identify, parents }: Matching) =>
  !!parents &&
  (parents.column === identify || columns[parents.column] === "name");
