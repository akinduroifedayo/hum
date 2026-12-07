import {
  type AssetDowntime,
  assetDowntimeOf,
  type DowntimeCommand,
  type NewAssetDowntime,
  parseDowntimeCommand,
} from "@hum/session";
import type { DeviceStore } from "@hum/sync/device";

const table = "asset_downtime";

/** Project device writes onto the same asset the server projects. */
export function downtimeByAsset(
  store: DeviceStore,
  siteId: string,
): Map<string, AssetDowntime> {
  const rows = new Map<string, AssetDowntime>();
  for (const { record, refusal } of store.recordsWithSync(table)) {
    if (record.site_id !== siteId || (record.version === 0 && refusal))
      continue;
    const parsed = assetDowntimeOf({
      ...record.data,
      id: record.id,
      site_id: record.site_id,
      version: record.version,
    });
    if (parsed) rows.set(record.id, parsed);
  }
  const sharedStops = new Map<string, string>();
  for (const change of store.onTheSpotStarts()) {
    const asset = change.fields.asset_id;
    const id = change.shared_downtime_id ?? change.record_id;
    if (change.shared_downtime_id) sharedStops.set(change.record_id, id);
    if (
      change.site_id !== siteId ||
      !change.on_the_spot?.machine_stopped ||
      typeof asset !== "string" ||
      rows.has(id) ||
      [...rows.values()].some(
        (row) => row.asset_id === asset && row.restarted_at === null,
      )
    )
      continue;
    rows.set(id, {
      id,
      site_id: siteId,
      asset_id: asset,
      work_order_id: change.record_id,
      stopped_at: change.made_at,
      restarted_at: null,
      version: 0,
    });
  }
  for (const pending of store.commandsShown(table)) {
    const existing = rows.get(
      sharedStops.get(pending.record_id) ?? pending.record_id,
    );
    const command = existing && parseDowntimeCommand(pending.fields);
    if (!existing || !command) continue;
    rows.set(existing.id, {
      ...existing,
      ...(command.kind === "downtime_correct"
        ? { stopped_at: command.stopped_at }
        : {}),
      restarted_at: command.restarted_at,
    });
  }
  const byAsset = new Map<string, AssetDowntime>();
  for (const row of rows.values()) {
    const known = byAsset.get(row.asset_id);
    if (
      !known ||
      (row.restarted_at === null && known.restarted_at !== null) ||
      ((row.restarted_at === null) === (known.restarted_at === null) &&
        row.stopped_at > known.stopped_at)
    )
      byAsset.set(row.asset_id, row);
  }
  return byAsset;
}

export function saveAssetDowntime(
  store: DeviceStore,
  siteId: string,
  input: NewAssetDowntime,
) {
  store.create(table, siteId, { ...input });
}

export function changeAssetDowntime(
  store: DeviceStore,
  id: string,
  input: DowntimeCommand,
) {
  const pending = store
    .onTheSpotStarts()
    .find(
      (change) =>
        (change.record_id === id || change.shared_downtime_id === id) &&
        change.on_the_spot.machine_stopped,
    );
  store.command(
    table,
    pending?.record_id ?? id,
    { ...input },
    pending?.site_id,
  );
}
