import {
  type AssetDowntime,
  assetDowntimeOf,
  type DowntimeCommand,
  type NewAssetDowntime,
  parseDowntimeCommand,
} from "@hum/session";
import type { DeviceStore, SyncState } from "@hum/sync/device";

const table = "asset_downtime";

/** One stop as this phone holds it, with what its page shows besides the times. */
export interface PhoneStop extends AssetDowntime {
  /** Null for one this phone recorded and hasn't sent. */
  recorded_by: string | null;
  /** When Hum first held it; null until then. */
  reached_at: string | null;
  sync: SyncState;
  /** The work order this person's own report of it named, when Hum already held the stop. */
  reported_on?: string | null;
}

const text = (value: unknown) => (typeof value === "string" ? value : null);

const latestFirst = (a: AssetDowntime, b: AssetDowntime) =>
  Number(b.restarted_at === null) - Number(a.restarted_at === null) ||
  b.stopped_at.localeCompare(a.stopped_at) ||
  a.id.localeCompare(b.id);

/**
 * Every stop of each asset, a running one first and then the latest, with this
 * phone's unsent stops, restarts, corrections and links applied.
 */
export function stopsByAsset(
  store: DeviceStore,
  siteId: string,
): Map<string, PhoneStop[]> {
  const rows = new Map<string, PhoneStop>();
  // Hum filed these under a stop it already held: that one shows instead.
  const shared = store.sharedStops();
  for (const { record, refusal, sync } of store.recordsWithSync(table)) {
    if (
      record.site_id !== siteId ||
      record.data.deleted_at != null ||
      (record.version === 0 && refusal)
    )
      continue;
    const parsed = assetDowntimeOf({
      ...record.data,
      id: record.id,
      site_id: record.site_id,
      version: record.version,
    });
    if (parsed)
      rows.set(record.id, {
        ...parsed,
        recorded_by: text(record.data.recorded_by_name),
        reached_at: record.version > 0 ? text(record.data.created_at) : null,
        sync,
      });
  }
  for (const [mine, { stop, work_order_id }] of shared) {
    const held = rows.get(stop);
    if (!held) continue;
    rows.delete(mine);
    rows.set(stop, { ...held, reported_on: work_order_id });
  }
  for (const change of store.onTheSpotStarts()) {
    const asset = change.fields.asset_id;
    const id = change.shared_downtime_id ?? change.record_id;
    if (change.shared_downtime_id)
      shared.set(change.record_id, {
        stop: id,
        work_order_id: change.record_id,
      });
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
      planned: "unknown",
      start_uncertain: false,
      version: 0,
      recorded_by: null,
      reached_at: null,
      sync: "queued",
    });
  }
  for (const pending of store.commandsShown(table)) {
    const existing = rows.get(
      shared.get(pending.record_id)?.stop ?? pending.record_id,
    );
    const command = existing && parseDowntimeCommand(pending.fields);
    if (existing && command)
      rows.set(existing.id, { ...existing, ...commandShown(command) });
  }
  const byAsset = new Map<string, PhoneStop[]>();
  for (const row of [...rows.values()].sort(latestFirst)) {
    const stops = byAsset.get(row.asset_id);
    if (stops) stops.push(row);
    else byAsset.set(row.asset_id, [row]);
  }
  return byAsset;
}

function commandShown(command: DowntimeCommand): Partial<AssetDowntime> {
  switch (command.kind) {
    case "downtime_restart":
      return { restarted_at: command.restarted_at };
    case "downtime_link":
      return { work_order_id: command.work_order_id };
    case "downtime_unlink":
      return { work_order_id: null };
    case "downtime_classify": {
      const { kind: _, ...answers } = command;
      return answers;
    }
    case "downtime_correct": {
      const {
        kind: _,
        reason: _r,
        from_version: _v,
        evidence: _e,
        ...facts
      } = command;
      return facts;
    }
  }
}

/** Each asset's running stop, or its latest. */
export function downtimeByAsset(
  store: DeviceStore,
  siteId: string,
): Map<string, AssetDowntime> {
  return new Map(
    [...stopsByAsset(store, siteId)].flatMap(([asset, [first]]) =>
      first ? [[asset, first] as const] : [],
    ),
  );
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
  // Hum knows this person's own report of a shared stop by the ID it was sent
  // under, and lets them end the stop or answer for it on the strength of it.
  const report =
    input.kind === "downtime_restart" || input.kind === "downtime_classify"
      ? [...store.sharedStops()].find(([, { stop }]) => stop === id)?.[0]
      : undefined;
  // A report that became a stop of its own would take the other's answer.
  const told =
    report && input.kind === "downtime_classify" && store.isOwnStop(report)
      ? undefined
      : report;
  store.command(
    table,
    pending?.record_id ?? told ?? id,
    { ...input },
    pending?.site_id,
  );
}
