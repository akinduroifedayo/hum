import {
  type AssetChanges,
  type AssetCommand,
  type AssetEvent,
  type AssetReasonProblem,
  type AssetValues,
  applyAssetCommands,
  assetEventOf,
  assetFromRecord,
  assetReasonProblem,
  isAssetState,
  type Nameplate,
  type NewAsset,
  parseAssetCommand,
  type TreeAsset,
} from "@hum/session";
import type { Json } from "@hum/sync";
import type { DeviceStore, SyncState } from "@hum/sync/device";
import type { Refusal } from "../locations/store.ts";

export interface AssetNode extends TreeAsset, Nameplate {
  field_values: AssetValues;
  sync: SyncState;
  refusal: Refusal | null;
}

const TABLE = "asset";

/**
 * Every live asset of a site on this phone, with the state, move, retire and
 * restore commands it hasn't heard back on applied the way the server will
 * apply them (#71). A refused command isn't applied: its asset shows where
 * it really is, with Needs review.
 */
export function assetsOf(store: DeviceStore, siteId: string): AssetNode[] {
  const nodes = store
    .recordsWithSync(TABLE)
    .flatMap(({ record, sync, refusal }) => {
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
            ? {
                reason: refusal.reason,
                detail: refusal.detail ?? null,
                ...(record.version === 0 ? { neverAdded: true } : {}),
              }
            : null,
        },
      ];
    });
  const commands = store.commandsShown(TABLE).flatMap((change) => {
    const command =
      change.site_id === siteId ? parseAssetCommand(change.fields) : null;
    return command ? [{ asset_id: change.record_id, command }] : [];
  });
  return applyAssetCommands(nodes, commands);
}

/** What each command did, newest first, as this phone last pulled it. */
export function assetEventsOf(
  store: Pick<DeviceStore, "records">,
  siteId: string,
): AssetEvent[] {
  return store
    .records("asset_event")
    .flatMap((record) => {
      const event =
        record.site_id === siteId ? assetEventOf(record.data) : null;
      return event ? [event] : [];
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** Names of a site's assets and locations, removed and Retired ones included, for Activity. */
export function placeNamesOf(
  store: Pick<DeviceStore, "records">,
  siteId: string,
): Map<string, string> {
  const names = new Map<string, string>();
  for (const table of ["location", "asset"])
    for (const record of store.records(table))
      if (record.site_id === siteId && typeof record.data.name === "string")
        names.set(record.id, record.data.name);
  return names;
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
    // The parent as the person sees it, queued moves included.
    const parent =
      input.parent_id === null
        ? undefined
        : assetsOf(store, siteId).find((a) => a.id === input.parent_id);
    const locationId = parent?.location_id ?? input.location_id;
    const location = store.record("location", locationId);
    if (
      !location ||
      location.site_id !== siteId ||
      location.data.deleted_at != null ||
      (input.parent_id !== null && !parent)
    )
      return { ok: false, problem: "asset_place_missing" };
    if (parent?.state === "retired")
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
  const shown = assetsOf(store, siteId).find((a) => a.id === edit.id);
  if (shown?.state === "retired")
    return { ok: false, problem: "asset_retired" };
  if (Object.keys(edit.changes).length > 0)
    store.update(TABLE, edit.id, { ...edit.changes });
  return { ok: true, id: edit.id };
}

export type AssetCommandProblem =
  | "not_allowed"
  | "asset_place_missing"
  | "asset_retired"
  | "asset_not_retired"
  | "asset_parent_retired"
  | "asset_move_cycle"
  | `reason_${AssetReasonProblem}`;

export type AssetCommandResult =
  | { ok: true }
  | { ok: false; problem: AssetCommandProblem };

/**
 * Queues one command on the phone (Foundation rule 6: asset changes work with
 * no signal). It is checked against what the person sees, then stored whole
 * as one sync change; the server judges it again when it arrives.
 */
export function commandAsset(
  store: DeviceStore,
  siteId: string,
  id: string,
  command: AssetCommand,
): AssetCommandResult {
  const assets = assetsOf(store, siteId);
  const asset = assets.find((a) => a.id === id);
  if (!asset) return { ok: false, problem: "asset_place_missing" };
  if (command.kind !== "move") {
    const problem = assetReasonProblem(
      command.reason,
      command.kind !== "state",
    );
    if (problem) return { ok: false, problem: `reason_${problem}` };
  }
  if (command.kind === "restore") {
    if (asset.state !== "retired")
      return { ok: false, problem: "asset_not_retired" };
    const parent = assets.find((a) => a.id === asset.parent_id);
    if (parent?.state === "retired")
      return { ok: false, problem: "asset_parent_retired" };
  } else if (asset.state === "retired") {
    return { ok: false, problem: "asset_retired" };
  }
  if (command.kind === "move") {
    const { to } = command;
    const location = store.record("location", to.location_id);
    if (
      !location ||
      location.site_id !== siteId ||
      location.data.deleted_at != null
    )
      return { ok: false, problem: "asset_place_missing" };
    if (to.parent_id !== null) {
      const parent = assets.find((a) => a.id === to.parent_id);
      if (!parent || parent.location_id !== to.location_id)
        return { ok: false, problem: "asset_place_missing" };
      if (parent.state === "retired")
        return { ok: false, problem: "asset_parent_retired" };
      const seen = new Set<string>();
      for (
        let up: AssetNode | undefined = parent;
        up && !seen.has(up.id);
        up = assets.find((a) => a.id === up?.parent_id)
      ) {
        if (up.id === id) return { ok: false, problem: "asset_move_cycle" };
        seen.add(up.id);
      }
    }
  }
  store.command(TABLE, id, command as unknown as Record<string, Json>);
  return { ok: true };
}
