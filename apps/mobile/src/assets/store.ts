import { recordText } from "@hum/i18n/session";
import {
  type AssetChanges,
  type AssetCommand,
  type AssetCriticality,
  type AssetDowntime,
  type AssetEvent,
  type AssetReasonProblem,
  type AssetType,
  type AssetValues,
  applyAssetCommands,
  assetEventOf,
  assetFromRecord,
  assetPlaceFields,
  assetReasonProblem,
  type CriticalityChanger,
  commandReason,
  isAssetState,
  type MainPhoto,
  type Nameplate,
  type NewAssetRequest,
  parseAssetCommand,
  sameAnswers,
  scoredBy,
  startingCriticality,
  type TreeAsset,
} from "@hum/session";
import type { Json } from "@hum/sync";
import type { DeviceStore, OutboxEntry, SyncState } from "@hum/sync/device";
import type { Refusal } from "../locations/store.ts";
import { downtimeByAsset } from "./downtime.ts";

export interface AssetNode
  extends Omit<TreeAsset, "criticality">,
    Nameplate,
    AssetCriticality {
  field_values: AssetValues;
  main_photo: MainPhoto | null;
  version: number;
  sync: SyncState;
  refusal: Refusal | null;
  downtime?: AssetDowntime | null;
}

const TABLE = "asset";

/**
 * Every live asset of a site on this phone, with the state, move, retire,
 * restore and score commands it hasn't heard back on applied the way the
 * server will apply them (#71, #72). A refused command isn't applied: its
 * asset shows where it really is, with Needs review.
 */
export function assetsOf(
  store: DeviceStore,
  siteId: string,
  {
    types,
    me,
  }: { types?: readonly AssetType[] | null; me?: CriticalityChanger } = {},
): AssetNode[] {
  const downtime = downtimeByAsset(store, siteId);
  const unpulled = new Set<string>();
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
      if (!("criticality_source" in row)) unpulled.add(record.id);
      return [
        {
          ...assetFromRecord(record),
          downtime: downtime.get(record.id) ?? null,
          version: record.version,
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
    return command
      ? [{ asset_id: change.record_id, command, change_id: change.change_id }]
      : [];
  });
  const started =
    unpulled.size > 0
      ? previewStartingCriticality(
          nodes,
          unpulled,
          types ?? [],
          store.outbox(),
          commands,
        )
      : nodes;
  const shown = applyAssetCommands(started, commands);
  if (!me) return shown;
  return shown.map((node, i) => {
    const saved = started[i] as AssetNode;
    return node.criticality && !sameAnswers(node.criticality, saved.criticality)
      ? { ...node, criticality_by: scoredBy(saved, node.criticality, me) }
      : node;
  });
}

function previewStartingCriticality(
  nodes: AssetNode[],
  unpulled: ReadonlySet<string>,
  types: readonly AssetType[],
  outbox: readonly OutboxEntry[],
  commands: ReadonlyArray<{
    asset_id: string;
    command: AssetCommand;
    change_id: string;
  }>,
): AssetNode[] {
  const creates = new Map<string, OutboxEntry>();
  const order = new Map<string, number>();
  for (const entry of outbox) {
    if (entry.change.table !== TABLE) continue;
    order.set(entry.change.change_id, entry.seq);
    if (entry.change.op === "create")
      creates.set(entry.change.record_id, entry);
  }
  const scores = new Map<
    string,
    Array<{ at: number; score: Extract<AssetCommand, { kind: "score" }> }>
  >();
  for (const { asset_id, command, change_id } of commands) {
    if (command.kind !== "score") continue;
    const at = order.get(change_id);
    if (at === undefined) continue;
    const list = scores.get(asset_id) ?? [];
    list.push({ at, score: command });
    scores.set(asset_id, list);
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const done = new Map<string, AssetNode>();
  const start = (node: AssetNode, seen: Set<string>): AssetNode => {
    const ready = done.get(node.id);
    if (ready) return ready;
    if (!unpulled.has(node.id) || seen.has(node.id)) return node;
    seen.add(node.id);
    const create = creates.get(node.id);
    const parent = node.parent_id ? byId.get(node.parent_id) : undefined;
    const typeId = create
      ? create.change.fields.asset_type_id
      : node.asset_type_id;
    const type = types.find((t) => t.id === typeId) ?? null;
    const parentStart = parent ? start(parent, seen) : null;
    let inherited = parentStart?.criticality ?? null;
    if (parentStart && create) {
      for (const { at, score } of scores.get(parentStart.id) ?? []) {
        if (at >= create.seq) break;
        if (sameAnswers(inherited, score.from)) inherited = score.to;
      }
    }
    const shown = {
      ...node,
      ...startingCriticality(
        parentStart ? { ...parentStart, criticality: inherited } : null,
        type,
      ),
      criticality_by: {},
    };
    done.set(node.id, shown);
    return shown;
  };
  return nodes.map((node) => start(node, new Set()));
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
        names.set(
          record.id,
          recordText(record.data.name_message_key, record.data.name),
        );
  return names;
}

export type AssetEdit =
  | { kind: "add"; input: Omit<NewAssetRequest, "id"> }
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
    const { nameplate, ...input } = edit.input;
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
    const { record_id } = store.create(
      TABLE,
      siteId,
      {
        ...input,
        location_id: location.id,
        state: input.state ?? "in_service",
      },
      nameplate,
    );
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
  const reason = commandReason(command);
  if (reason) {
    const problem = assetReasonProblem(reason.text, reason.required);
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
  store.command(
    TABLE,
    id,
    command as unknown as Record<string, Json>,
    siteId,
    command.kind === "move" ? assetPlaceFields : [],
  );
  return { ok: true };
}
