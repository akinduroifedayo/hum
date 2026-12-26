import { isDeepStrictEqual } from "node:util";
import { type ImportOutcome, nameplateFields } from "@hum/session";
import type { SiteRecord } from "./import-plan.ts";

// Links are resolved identities (including stable references to new rows), never display names.
const fields = [
  "name",
  "parent",
  "location",
  ...nameplateFields,
  "title",
  "description",
  "links",
] as const;
type Field = (typeof fields)[number];
type Values = Partial<Record<Exclude<Field, "links">, string | null>> & {
  links?: readonly string[];
};

export interface RefreshRow extends Pick<ImportOutcome, "source_id"> {
  kind: string;
  values: Values;
  omit?: boolean;
  error?: string;
}

export interface RefreshRecord<Editor>
  extends Pick<SiteRecord, "id" | "source_ids"> {
  site_id: string;
  kind: string;
  values: Values;
  /** Last edit to this record's own details since import, even if reverted. Includes enabling a PM. */
  editedBy: Editor | null;
  undone: boolean;
}

type Difference = { field: Field; hum: Values[Field]; file: Values[Field] };
type Decision<Editor> =
  | { kind: "new" | "left out" }
  | { kind: "error"; reason: string }
  | { kind: "matched"; id: string }
  | { kind: "skipped"; id: string; by: Editor; differences: Difference[] }
  | {
      kind: "refreshed";
      id: string;
      revive: boolean;
      differences: Difference[];
    };

/**
 * One source, after grouping files by the saved identifying
 * column. Supply only mapped values (null clears a field). The caller owns
 * validation and writes; differences are for comparison, never a row to save.
 */
export function decideRefresh<Editor extends string>(
  siteId: string,
  rows: readonly RefreshRow[],
  records: readonly RefreshRecord<Editor>[],
) {
  const keyOf = (kind: string, id: string) => JSON.stringify([kind, id]);
  const index = new Map<string, RefreshRecord<Editor>[]>();
  for (const record of records) {
    if (record.site_id !== siteId) continue;
    for (const id of new Set(record.source_ids)) {
      if (!id) continue;
      const key = keyOf(record.kind, id);
      const matches = index.get(key) ?? [];
      matches.push(record);
      index.set(key, matches);
    }
  }
  const seen = new Set<string>();
  const outcomes = rows.map(
    ({ kind, source_id, values, omit, error }): Decision<Editor> => {
      const key = source_id && keyOf(kind, source_id);
      if (key) seen.add(key);
      if (omit) return { kind: "left out" };
      if (error) return { kind: "error", reason: error };
      if (!key) return { kind: "error", reason: "source_id_missing" };
      const matches = index.get(key);
      if (!matches) return { kind: "new" };
      const [current] = matches;
      if (!current || matches.length > 1)
        return { kind: "error", reason: "source_id_ambiguous" };
      const { id, editedBy, undone } = current;
      const differences: Difference[] = [];
      for (const field of fields) {
        const file = values[field];
        const hum = current.values[field];
        if (file !== undefined && !isDeepStrictEqual(file, hum))
          differences.push({ field, hum, file });
      }
      if (!undone && editedBy !== null)
        return { kind: "skipped", id, by: editedBy, differences };
      if (!undone && !differences.length) return { kind: "matched", id };
      return { kind: "refreshed", id, revive: undone, differences };
    },
  );
  const missing = records
    .filter(
      (record) =>
        record.site_id === siteId &&
        record.source_ids.some(Boolean) &&
        !record.source_ids.some((id) => seen.has(keyOf(record.kind, id))),
    )
    .map((record) => record.id);
  return { outcomes, missing };
}
