// i18n-ignore-file: development sample (dev preview data, or the design tokens page at /tokens), not product copy
import type { LocationRow } from "@hum/session";
import type { LocationsApi } from "../locations-api.ts";

/**
 * The development role preview's locations: an invented tree held in memory
 * for the sample session's first site, empty for its others. Adding,
 * renaming and moving change it until the page reloads; the role decides
 * what is shown.
 */
const sample: [name: string, parent: string | null][] = [
  ["Packaging Hall", null],
  ["Line 1", "Packaging Hall"],
  ["Line 2", "Packaging Hall"],
  ["Line 3", "Packaging Hall"],
  ["Infeed", "Line 3"],
  ["Filling Cell", "Line 3"],
  ["Case Packing Cell", "Line 3"],
  ["Palletiser Cell", "Line 3"],
  ["Processing Hall", null],
  ["Mixing Room", "Processing Hall"],
  ["Raw Materials", null],
  ["Utilities", null],
  ["Boiler Room", "Utilities"],
  ["Compressor House", "Utilities"],
];

const PREVIEW_SITE = "00000000-0000-4000-8000-000000000d02";

export function createPreviewLocationsApi(): LocationsApi {
  const sites = new Map<string, LocationRow[]>();
  const now = "2026-12-03T15:00:00.000Z";
  const rowsOf = (siteId: string) => {
    let rows = sites.get(siteId);
    if (!rows) {
      const ids = new Map<string, string>();
      rows =
        siteId === PREVIEW_SITE
          ? sample.map(([name, parent], i) => {
              const id = `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
              ids.set(name, id);
              return {
                id,
                site_id: siteId,
                parent_id: parent === null ? null : (ids.get(parent) ?? null),
                name,
                code: code(i + 1),
                version: 1,
                updated_at: now,
              };
            })
          : [];
      sites.set(siteId, rows);
    }
    return rows;
  };
  const code = (n: number) => `LOC-${String(n).padStart(4, "0")}`;

  return {
    list: async (siteId) => ({
      ok: true,
      value: { locations: [...rowsOf(siteId)], may_edit: true },
    }),
    create: async (siteId, input) => {
      const rows = rowsOf(siteId);
      const row: LocationRow = {
        id: input.id ?? crypto.randomUUID(),
        site_id: siteId,
        parent_id: input.parent_id,
        name: input.name,
        code: code(rows.length + 1),
        version: 1,
        updated_at: new Date().toISOString(),
      };
      rows.push(row);
      return { ok: true, value: row };
    },
    edit: async (id, changes) => {
      for (const rows of sites.values()) {
        const at = rows.findIndex((r) => r.id === id);
        const was = rows[at];
        if (!was) continue;
        const row = {
          ...was,
          ...changes,
          version: was.version + 1,
          updated_at: new Date().toISOString(),
        };
        rows[at] = row;
        return { ok: true, value: row };
      }
      return { ok: false, error: { error: "not_found" } };
    },
  };
}
