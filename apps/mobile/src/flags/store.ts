import {
  applyFlagCommands,
  type Flag,
  type FlagActor,
  type FlagCommand,
  type FlagEdit,
  type FlagTextProblem,
  flagCommandProblem,
  flagNameProblem,
  flagNoteProblem,
  flagNoteValue,
  flagOf,
  flagPhotoProblem,
  type NewAssetRequest,
  parseFlagCommand,
} from "@hum/session";
import type { Json, RefusalReason } from "@hum/sync";
import type { DeviceStore, SyncState } from "@hum/sync/device";
import { editAssets } from "../assets/store.ts";

/**
 * Equipment flags on the phone (#98, Foundation rule 9). Raising, editing,
 * withdrawing and handling a flag all work with no signal: each is stored as
 * one sync change and the server judges it again when it arrives.
 */

const TABLE = "equipment_flag";
/** Reads only a flag's status; who acts doesn't change it. */
const STATUS_ONLY: FlagActor = { id: "this phone", name: "", role: null };
const PHOTOS = "equipment_flag_photo";

/** A change of this person's Hum did not apply to the flag (WO rule 21). */
export interface FlagRefusal {
  change_id: string;
  reason: RefusalReason;
  detail: string | null;
  /** The refused command, or null when the refused change raised the flag. */
  command: FlagCommand | null;
}

export interface FlagNode extends Flag {
  sync: SyncState;
  refusal: FlagRefusal | null;
}

/**
 * The flags this phone holds at a site, with its own queued commands shown
 * the way the server will apply them. The server sends a person only their
 * own flags, or every flag when they may handle flags there.
 */
export function flagsOf(
  store: DeviceStore,
  siteId: string,
  actor: FlagActor,
): FlagNode[] {
  const made = new Map<string, string>();
  for (const { change } of store.outbox())
    if (change.table === TABLE && change.op === "create")
      made.set(change.record_id, change.made_at);
  const nodes = store
    .recordsWithSync(TABLE)
    .flatMap(({ record, sync, refusal }) => {
      if (record.site_id !== siteId) return [];
      // A flag not yet on Hum: waiting, raised by this person when they saved it.
      const unsent =
        record.version === 0
          ? {
              status: "waiting",
              created_by: actor.id,
              raised_by_name: actor.name,
              created_at: made.get(record.id) ?? new Date(0).toISOString(),
            }
          : {};
      const flag = flagOf({
        ...unsent,
        ...record.data,
        version: record.version,
      });
      if (!flag) return [];
      return [
        {
          ...flag,
          sync,
          refusal: refusal
            ? {
                change_id: refusal.change.change_id,
                reason: refusal.reason,
                detail: refusal.detail ?? null,
                command:
                  refusal.change.op === "command"
                    ? parseFlagCommand(refusal.change.fields)
                    : null,
              }
            : null,
        },
      ];
    });
  const commands = store.commandsShown(TABLE).flatMap((change) => {
    const command =
      change.site_id === siteId ? parseFlagCommand(change.fields) : null;
    return command
      ? [{ flag_id: change.record_id, command, at: change.made_at }]
      : [];
  });
  const shown = applyFlagCommands(nodes, commands, actor);
  return shown.map((flag, i) => ({ ...(nodes[i] as FlagNode), ...flag }));
}

/** A photo's base64 JPEG, when this phone holds it. */
export function flagPhotoOf(
  store: DeviceStore,
  photoId: string,
): string | null {
  const data = store.record(PHOTOS, photoId)?.data.data;
  return typeof data === "string" ? data : null;
}

export type FlagProblem =
  | `name_${FlagTextProblem}`
  | `note_${FlagTextProblem}`
  | `reason_${FlagTextProblem}`
  | `photo_${FlagTextProblem}`
  | "flag_place_missing"
  | "flag_handled"
  | "flag_missing";

export type FlagResult =
  | { ok: true; id: string }
  | { ok: false; problem: FlagProblem };

export interface FlagDraft {
  name: string;
  location_id: string;
  near_asset_id: string | null;
  note: string | null;
  /** A new photo as base64 JPEG, or null for none. */
  photo: string | null;
}

function placeProblem(
  store: DeviceStore,
  siteId: string,
  draft: Pick<FlagDraft, "location_id" | "near_asset_id">,
): FlagProblem | null {
  const location = store.record("location", draft.location_id);
  if (
    !location ||
    location.site_id !== siteId ||
    location.data.deleted_at != null
  )
    return "flag_place_missing";
  if (draft.near_asset_id !== null) {
    const near = store.record("asset", draft.near_asset_id);
    if (!near || near.site_id !== siteId || near.data.deleted_at != null)
      return "flag_place_missing";
  }
  return null;
}

function textProblem(draft: Partial<FlagDraft>): FlagProblem | null {
  const name = draft.name === undefined ? null : flagNameProblem(draft.name);
  if (name) return `name_${name}`;
  const note = draft.note === undefined ? null : flagNoteProblem(draft.note);
  if (note) return `note_${note}`;
  const photo = draft.photo ? flagPhotoProblem(draft.photo) : null;
  return photo ? `photo_${photo}` : null;
}

function savePhoto(store: DeviceStore, siteId: string, jpeg: string): string {
  return store.create(PHOTOS, siteId, { data: jpeg }).record_id;
}

/** Raises a flag on this phone; it uploads when there is signal. */
export function raiseFlag(
  store: DeviceStore,
  siteId: string,
  draft: FlagDraft,
): FlagResult {
  const problem = textProblem(draft) ?? placeProblem(store, siteId, draft);
  if (problem) return { ok: false, problem };
  const photoId = draft.photo ? savePhoto(store, siteId, draft.photo) : null;
  const { record_id } = store.create(TABLE, siteId, {
    name: draft.name.trim(),
    location_id: draft.location_id,
    near_asset_id: draft.near_asset_id,
    note: flagNoteValue(draft.note),
    photo_id: photoId,
  });
  return { ok: true, id: record_id };
}

/**
 * The raiser changes their waiting flag. `photo`: a new JPEG, null to remove
 * the photo, or left out to keep it.
 */
export function editFlag(
  store: DeviceStore,
  siteId: string,
  flagId: string,
  changes: Omit<FlagEdit, "photo_id">,
  photo?: string | null,
): FlagResult {
  const problem =
    textProblem({ ...changes, ...(photo ? { photo } : {}) }) ??
    (changes.location_id || changes.near_asset_id
      ? placeProblem(store, siteId, {
          location_id:
            changes.location_id ??
            String(store.record(TABLE, flagId)?.data.location_id ?? ""),
          near_asset_id: changes.near_asset_id ?? null,
        })
      : null);
  if (problem) return { ok: false, problem };
  const shown = flagsOf(store, siteId, STATUS_ONLY).find(
    (f) => f.id === flagId,
  );
  // Checked before a new photo is stored, so a refused edit leaves none behind.
  if (shown?.status !== "waiting")
    return { ok: false, problem: "flag_handled" };
  const edit: FlagEdit = {
    ...changes,
    ...(changes.name === undefined ? {} : { name: changes.name.trim() }),
    ...(photo === undefined
      ? {}
      : { photo_id: photo === null ? null : savePhoto(store, siteId, photo) }),
  };
  return commandFlag(store, siteId, flagId, { kind: "edit", changes: edit });
}

/**
 * Queues one command on a flag. It is checked against what the person sees
 * (a flag shown handled takes nothing more), then stored whole.
 */
export function commandFlag(
  store: DeviceStore,
  siteId: string,
  flagId: string,
  command: FlagCommand,
  actor?: FlagActor,
): FlagResult {
  // Who acts only names the handler on the phone's view; the status is the same.
  const viewer = actor ?? STATUS_ONLY;
  const flag = flagsOf(store, siteId, viewer).find((f) => f.id === flagId);
  if (!store.record(TABLE, flagId))
    return { ok: false, problem: "flag_missing" };
  const text = flagCommandProblem(command);
  if (text) return { ok: false, problem: `${text.field}_${text.problem}` };
  if (flag) {
    const from =
      command.kind === "attach" && command.from === "dismissed"
        ? "dismissed"
        : "waiting";
    if (flag.status !== from) return { ok: false, problem: "flag_handled" };
  }
  store.command(TABLE, flagId, command as unknown as Record<string, Json>);
  return { ok: true, id: flagId };
}

/**
 * `Add asset from this flag`: queues the asset's create, then the flag's add
 * naming it. They are two changes on purpose: if another handler acted on the
 * flag first, the add is refused but the asset stays an asset (rule 9).
 */
export function addAssetFromFlag(
  store: DeviceStore,
  siteId: string,
  flagId: string,
  asset: Omit<NewAssetRequest, "id">,
  keepPhoto: boolean,
  actor: FlagActor,
):
  | FlagResult
  | {
      ok: false;
      problem: "asset_place_missing" | "asset_retired" | "not_allowed";
    } {
  const flag = flagsOf(store, siteId, actor).find((f) => f.id === flagId);
  if (!flag) return { ok: false, problem: "flag_missing" };
  if (flag.status !== "waiting") return { ok: false, problem: "flag_handled" };
  const made = editAssets(store, siteId, { kind: "add", input: asset });
  if (!made.ok) return made;
  const added = commandFlag(store, siteId, flagId, {
    kind: "add",
    asset_id: made.id,
    keep_photo: keepPhoto,
  });
  return added.ok ? { ok: true, id: made.id } : added;
}

/**
 * After another handler acted first: attach the flag to the asset this person
 * added anyway, and drop the refused add (rule 9, two handlers).
 */
export function attachAfterRefusal(
  store: DeviceStore,
  siteId: string,
  flag: FlagNode,
  assetId: string,
): FlagResult {
  if (!flag.refusal) return { ok: false, problem: "flag_missing" };
  const attached = commandFlag(store, siteId, flag.id, {
    kind: "attach",
    asset_id: assetId,
    from: flag.status === "dismissed" ? "dismissed" : "waiting",
  });
  if (attached.ok) store.discard(flag.refusal.change_id);
  return attached;
}

/** `Leave it`: drop the refused change; the first action stands. */
export function leaveRefusal(store: DeviceStore, flag: FlagNode): void {
  if (flag.refusal) store.discard(flag.refusal.change_id);
}
