// i18n-ignore-file: development sample (dev preview data, or the design tokens page at /tokens), not product copy
import {
  type AssetDetail,
  type AssetEvent,
  type AssetEventKind,
  type AssetState,
  applyAssetCommands,
  can,
  enteredPlace,
  leftPlace,
  type Role,
  sameAnswers,
  scoredBy,
  startingCriticality,
} from "@hum/session";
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
  role: Role,
): AssetsApi {
  const editable = can(role, "editAssetsAndLocations");
  const movable = can(role, "moveAsset");
  const retirable = can(role, "retireAsset");
  const scorable = can(role, "scoreCriticality");
  const flags = (state: AssetState) => ({
    may_edit: editable && state !== "retired",
    may_move: movable && state !== "retired",
    may_retire: retirable,
    may_score: scorable && state !== "retired",
  });
  const assets = new Map<string, AssetDetail>();
  const events: AssetEvent[] = [];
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
        const start = startingCriticality(
          parent ? (assets.get(assetId(parent)) ?? null) : null,
          type ?? null,
        );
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
          ...start,
          criticality_by: {},
          created_by: "Dana Reyes",
          created_at: added,
          updated_at: added,
          ...flags(state ?? "in_service"),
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
                criticality,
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
                criticality,
              }),
            ),
          may_edit: editable,
          may_move: movable,
          may_retire: retirable,
          may_score: scorable,
          recent_moves: events.filter((e) =>
            ["move", "moved_up", "moved_with_parent"].includes(e.kind),
          ),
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
      const catalog = await types.list(siteId);
      const asset: AssetDetail = {
        ...input,
        ...startingCriticality(
          input.parent_id ? (assets.get(input.parent_id) ?? null) : null,
          (catalog.ok &&
            catalog.value.types.find((t) => t.id === input.asset_type_id)) ||
            null,
        ),
        criticality_by: {},
        id,
        state: input.state ?? "in_service",
        code: code(++cursor),
        version: 1,
        site_id: siteId,
        created_at: now,
        updated_at: now,
        created_by: "Dana Reyes",
        ...flags(input.state ?? "in_service"),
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
    async command(id, command) {
      await seed();
      const current = assets.get(id);
      if (!current) return { ok: false, error: { error: "not_found" } };
      if (command.kind === "score") {
        if (!scorable) return { ok: false, error: { error: "role_refused" } };
        if (current.state === "retired")
          return { ok: false, error: { error: "asset_retired" } };
        if (sameAnswers(current.criticality, command.to))
          return { ok: true, value: current };
        if (!sameAnswers(current.criticality, command.from))
          return { ok: false, error: { error: "asset_criticality_changed" } };
        const value: AssetDetail = {
          ...current,
          criticality: command.to,
          criticality_by: scoredBy(current, command.to, {
            person_id: "preview",
            name: "Dana Reyes",
            changed_at: new Date().toISOString(),
          }),
          version: current.version + 1,
          updated_at: new Date().toISOString(),
        };
        assets.set(id, value);
        return { ok: true, value };
      }
      if (
        !can(
          role,
          command.kind === "retire" || command.kind === "restore"
            ? "retireAsset"
            : "moveAsset",
        )
      )
        return { ok: false, error: { error: "role_refused" } };
      const before = [...assets.values()];
      const after = applyAssetCommands(before, [{ asset_id: id, command }]);
      const at = new Date().toISOString();
      const reason =
        "reason" in command ? command.reason?.trim() || null : null;
      for (const [i, next] of after.entries()) {
        const was = before[i];
        if (
          !was ||
          (was.state === next.state &&
            was.location_id === next.location_id &&
            was.parent_id === next.parent_id)
        )
          continue;
        const kind: AssetEventKind =
          next.id === id
            ? command.kind
            : command.kind === "move"
              ? "moved_with_parent"
              : command.kind === "retire" && command.children === "move_up"
                ? "moved_up"
                : "retired_with_parent";
        events.unshift({
          id: crypto.randomUUID(),
          site_id: site,
          asset_id: next.id,
          kind,
          cause_asset_id: next.id === id ? null : id,
          from_state: was.state,
          to_state: next.state,
          from_location_id: was.location_id,
          from_parent_id: was.parent_id,
          to_location_id: next.location_id,
          to_parent_id: next.parent_id,
          reason:
            kind === "move" ||
            kind === "moved_up" ||
            kind === "moved_with_parent"
              ? null
              : reason,
          children: null,
          child_count: null,
          role,
          company_role: false,
          actor_name: "Dana Reyes",
          created_at: at,
        });
        assets.set(next.id, {
          ...next,
          version: next.version + 1,
          updated_at: at,
          ...flags(next.state),
        });
      }
      const value = assets.get(id);
      return value
        ? { ok: true, value }
        : { ok: false, error: { error: "not_found" } };
    },
    async activity(place) {
      await seed();
      const shown = events.filter((e) =>
        place.kind === "asset"
          ? e.asset_id === place.id ||
            leftPlace(e, place) ||
            enteredPlace(e, place)
          : leftPlace(e, place) || enteredPlace(e, place),
      );
      const names: Record<string, { name: string; code: string }> = {};
      for (const asset of assets.values())
        names[asset.id] = { name: asset.name, code: asset.code };
      return { ok: true, value: { events: shown, names } };
    },
    // The preview has no AI: the photo panel shows as AI off.
    async nameplateAvailability() {
      return { ok: true, value: { reading: false } };
    },
    async readNameplate() {
      return { ok: false, error: { error: "ai_off" } };
    },
    async photos(id) {
      await seed();
      const asset = assets.get(id);
      if (!asset) return { ok: false, error: { error: "not_found" } };
      return {
        ok: true,
        value: { main_photo: null, photos: [], may_edit: asset.may_edit },
      };
    },
  };
}
