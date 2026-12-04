import {
  buildTree,
  type LocationNameProblem,
  locationFromRecord,
  locationNameProblem,
  type TreeLocation,
} from "@hum/session";
import type { RefusalReason } from "@hum/sync";
import type { DeviceStore, SyncState } from "@hum/sync/device";

/** What the locations screens need of the phone's sync store. */
export type LocationStore = Pick<
  DeviceStore,
  "recordsWithSync" | "create" | "update"
>;

export interface Refusal {
  reason: RefusalReason;
  detail: string | null;
  /** The record never reached Hum (its create was refused): a label printed for it opens nothing. */
  neverAdded?: boolean;
}

/** A location as this phone shows it: the server's copy plus its own changes. */
export interface LocationNode extends TreeLocation {
  sync: SyncState;
  /** Why the server refused this location's latest refused change. */
  refusal: Refusal | null;
}

const TABLE = "location";

/** Every live location of a site on this phone, refused changes shown as entered. */
export function locationsOf(
  store: LocationStore,
  siteId: string,
): LocationNode[] {
  return store
    .recordsWithSync(TABLE)
    .filter(
      ({ record }) =>
        record.site_id === siteId && record.data.deleted_at == null,
    )
    .map(({ record, sync, refusal }) => ({
      ...locationFromRecord(record),
      sync,
      refusal: refusal
        ? {
            reason: refusal.reason,
            detail: refusal.detail ?? null,
            ...(record.version === 0 ? { neverAdded: true } : {}),
          }
        : null,
    }));
}

export type LocationEdit =
  | { kind: "add"; name: string; parentId: string | null }
  | { kind: "rename"; id: string; name: string }
  | { kind: "move"; id: string; parentId: string | null };

export type EditProblem = LocationNameProblem | "location_cycle";

export type EditResult =
  | { ok: true; id: string }
  | { ok: false; problem: EditProblem };

/** Adds a location under the site (`parentId` null) or inside another. Never waits for signal. */
export function addLocation(
  store: LocationStore,
  siteId: string,
  name: string,
  parentId: string | null,
): EditResult {
  const problem = locationNameProblem(name);
  if (problem) return { ok: false, problem };
  const { record_id } = store.create(TABLE, siteId, {
    name: name.trim(),
    parent_id: parentId,
  });
  return { ok: true, id: record_id };
}

export function renameLocation(
  store: LocationStore,
  siteId: string,
  id: string,
  name: string,
): EditResult {
  const problem = locationNameProblem(name);
  if (problem) return { ok: false, problem };
  const current = locationsOf(store, siteId).find((l) => l.id === id);
  if (current?.name !== name.trim())
    store.update(TABLE, id, { name: name.trim() });
  return { ok: true, id };
}

/** Refuses, before writing, a move into the location itself or one inside it. */
export function moveLocation(
  store: LocationStore,
  siteId: string,
  id: string,
  parentId: string | null,
): EditResult {
  const tree = buildTree(locationsOf(store, siteId));
  if (!tree.canMoveTo(id, parentId))
    return { ok: false, problem: "location_cycle" };
  if (tree.get(id)?.parent_id !== parentId)
    store.update(TABLE, id, { parent_id: parentId });
  return { ok: true, id };
}

export function editLocations(
  store: LocationStore,
  siteId: string,
  edit: LocationEdit,
): EditResult {
  switch (edit.kind) {
    case "add":
      return addLocation(store, siteId, edit.name, edit.parentId);
    case "rename":
      return renameLocation(store, siteId, edit.id, edit.name);
    case "move":
      return moveLocation(store, siteId, edit.id, edit.parentId);
  }
}
