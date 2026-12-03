import type { AssetDetail, AssetState } from "@hum/session";
import type { AssetTypesApi } from "../asset-types-api.ts";
import type { AssetsApi } from "../assets-api.ts";

const site = "00000000-0000-4000-8000-000000000d02";
const locationId = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const assetId = (n: number) =>
  `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;
const code = (n: number) => `AST-${String(n).padStart(4, "0")}`;
const added = "2026-06-04T12:00:00.000Z";

const sample: [
  number,
  string,
  string | null,
  number,
  number | null,
  AssetState?,
][] = [
  [300, "Main Conveyor C-3", "Conveyor", 4, null],
  [301, "Drive Motor DM-3", "Motor", 4, 300],
  [302, "Gear Reducer GR-3", "Gearbox", 4, 300],
  [303, "Drive VSD-3A", "Variable speed drive", 4, 300],
  [304, "Drive Motor M-304", "Motor", 4, null],
  [305, "Belt Tracking Sensor BT-3", "Sensor or instrument", 4, 300],
  [306, "Head Pulley HP-3", null, 4, 300],
  [307, "Conveyor Belt CB-3", "Conveyor", 4, 300, "in_storage"],
  [308, "Drive Coupling DC-3", "Coupling", 4, 301],
  [309, "Coupling Guard CG-3", null, 4, 308],
  [310, "Guard Bracket GB-3", null, 4, 309],
  [311, "Mounting Plate MP-3", null, 4, 310],
  [312, "Mounting Insert MI-3", null, 4, 311],
  [418, "Case Packer CP-04", "Packaging machine", 4, null],
  [421, "Rotary Filler RF-3", "Packaging machine", 4, null],
  [430, "Capper CP-3", "Packaging machine", 4, null],
  [436, "Labeller LB-3", "Packaging machine", 7, null],
  [447, "Metal Detector MD-3", "Sensor or instrument", 4, null],
  [463, "Air Compressor AC-03", "Compressor", 14, null, "out_of_service"],
  [466, "Vacuum Pump VP-3", "Pump", 4, null],
  [491, "Bander BD-1", "Packaging machine", 4, null, "retired"],
];

export function createPreviewAssetsApi(
  types: AssetTypesApi,
  editable: boolean,
): AssetsApi {
  const assets = new Map<string, AssetDetail>();
  let cursor = 491;
  let loaded: Promise<void> | undefined;
  const seed = () => {
    loaded ??= types.list(site).then((result) => {
      const catalog = result.ok ? result.value.types : [];
      for (const [n, name, typeName, place, parent, state] of sample) {
        const type = catalog.find((item) => item.name === typeName);
        const values =
          n === 300 ? [800, 24.6, 1.8, 7.5] : n === 307 ? [800] : [];
        const field_values = Object.fromEntries(
          type?.fields.flatMap((field, index) =>
            values[index] === undefined ? [] : [[field.id, values[index]]],
          ) ?? [],
        );
        const id = assetId(n);
        assets.set(id, {
          id,
          site_id: site,
          code: code(n),
          name,
          asset_type_id: type?.id ?? null,
          location_id: locationId(place),
          parent_id: parent ? assetId(parent) : null,
          state: state ?? "in_service",
          version: 1,
          make: n === 300 ? "Interroll" : null,
          model: n === 300 ? "BM 8400" : null,
          serial_number: n === 300 ? "IR-84-22917" : null,
          installed_on: n === 300 ? "2019-03-12" : null,
          field_values,
          created_by: "Dana Reyes",
          created_at: added,
          updated_at: added,
          may_edit: editable && state !== "retired",
        });
      }
    });
    return loaded;
  };
  return {
    async list(siteId) {
      await seed();
      return {
        ok: true,
        value: {
          assets: [...assets.values()]
            .filter((asset) => asset.site_id === siteId)
            .map(
              ({
                id,
                site_id,
                code,
                name,
                asset_type_id,
                location_id,
                parent_id,
                state,
                version,
              }) => ({
                id,
                site_id,
                code,
                name,
                asset_type_id,
                location_id,
                parent_id,
                state,
                version,
              }),
            ),
          may_edit: editable,
        },
      };
    },
    async detail(id) {
      await seed();
      const asset = assets.get(id);
      return asset
        ? { ok: true, value: asset }
        : { ok: false, error: { error: "not_found" } };
    },
    async create(siteId, input) {
      await seed();
      if (!editable) return { ok: false, error: { error: "role_refused" } };
      const id = input.id ?? crypto.randomUUID();
      const known = assets.get(id);
      if (known) return { ok: true, value: known };
      const now = new Date().toISOString();
      const asset: AssetDetail = {
        ...input,
        id,
        state: input.state ?? "in_service",
        code: code(++cursor),
        version: 1,
        site_id: siteId,
        created_at: now,
        updated_at: now,
        created_by: "Dana Reyes",
        may_edit: true,
      };
      assets.set(id, asset);
      return { ok: true, value: asset };
    },
    async edit(id, changes) {
      const current = assets.get(id);
      if (!current) return { ok: false, error: { error: "not_found" } };
      if (!editable) return { ok: false, error: { error: "role_refused" } };
      if (!current.may_edit)
        return { ok: false, error: { error: "asset_retired" } };
      const asset = {
        ...current,
        ...changes,
        version: current.version + 1,
        updated_at: new Date().toISOString(),
      };
      if (
        changes.field_values &&
        (changes.asset_type_id === undefined ||
          changes.asset_type_id === current.asset_type_id)
      ) {
        const catalog = await types.list(current.site_id);
        const removed = catalog.ok
          ? (catalog.value.types.find(
              (type) => type.id === current.asset_type_id,
            )?.removedFields ?? [])
          : [];
        for (const field of removed) {
          const value = current.field_values[field.id];
          if (value !== undefined) asset.field_values[field.id] = value;
        }
      }
      assets.set(id, asset);
      return { ok: true, value: asset };
    },
  };
}
