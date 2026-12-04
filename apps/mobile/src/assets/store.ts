import {
  type AssetChanges,
  type AssetValues,
  assetFromRecord,
  isAssetState,
  type Nameplate,
  type NewAsset,
  type TreeAsset,
} from "@hum/session";
import type { DeviceStore, SyncState } from "@hum/sync/device";
import type { Refusal } from "../locations/store.ts";

export interface AssetNode extends TreeAsset, Nameplate {
  field_values: AssetValues;
  sync: SyncState;
  refusal: Refusal | null;
}

const TABLE = "asset";

export function assetsOf(store: DeviceStore, siteId: string): AssetNode[] {
  return store.recordsWithSync(TABLE).flatMap(({ record, sync, refusal }) => {
    const row = record.data;
    if (
      record.site_id !== siteId ||
      row.deleted_at != null ||
      typeof row.location_id !== "string" ||
      typeof row.name !== "string" ||
      !isAssetState(row.state)
    )
      return [];
    return [
      {
        ...assetFromRecord(record),
        sync,
        refusal: refusal
          ? { reason: refusal.reason, detail: refusal.detail ?? null }
          : null,
      },
    ];
  });
}

export type AssetEdit =
  | { kind: "add"; input: Omit<NewAsset, "id"> }
  | { kind: "edit"; id: string; changes: AssetChanges };

export type AssetEditResult =
  | { ok: true; id: string }
  | {
      ok: false;
      problem: "asset_retired" | "asset_place_missing" | "not_allowed";
    };

export function editAssets(
  store: DeviceStore,
  siteId: string,
  edit: AssetEdit,
): AssetEditResult {
  if (edit.kind === "add") {
    const input = edit.input;
    const parent =
      input.parent_id === null
        ? undefined
        : store.record(TABLE, input.parent_id);
    const locationId = parent?.data.location_id ?? input.location_id;
    const location =
      typeof locationId === "string"
        ? store.record("location", locationId)
        : undefined;
    if (
      !location ||
      location.site_id !== siteId ||
      location.data.deleted_at != null ||
      (input.parent_id !== null &&
        (!parent ||
          parent.site_id !== siteId ||
          parent.data.deleted_at != null))
    )
      return { ok: false, problem: "asset_place_missing" };
    if (parent?.data.state === "retired")
      return { ok: false, problem: "asset_retired" };
    const { record_id } = store.create(TABLE, siteId, {
      ...input,
      location_id: location.id,
      state: input.state ?? "in_service",
    });
    return { ok: true, id: record_id };
  }
  const current = store.record(TABLE, edit.id);
  if (!current || current.site_id !== siteId || current.data.deleted_at != null)
    return { ok: false, problem: "asset_place_missing" };
  if (current.data.state === "retired")
    return { ok: false, problem: "asset_retired" };
  if (Object.keys(edit.changes).length > 0)
    store.update(TABLE, edit.id, { ...edit.changes });
  return { ok: true, id: edit.id };
}
