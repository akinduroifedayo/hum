import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AssetDowntime,
  assetDowntimeOf,
  type DowntimeCommand,
  downtimeCommandAction,
  mayRecordDowntimeOn,
  type NewAssetDowntime,
  newAssetDowntimeOf,
  workOrderPlanOf,
} from "@hum/session";
import pg, { type Pool } from "pg";
import { actAs, heldList, mayDo, rolesAt, siteVisibleTo } from "./access.ts";
import { crewsOf } from "./schedule.ts";

export type DowntimeError = {
  error:
    | "not_found"
    | "wrong_site"
    | "role_refused"
    | "downtime_not_assigned"
    | "downtime_asset_retired"
    | "downtime_restart_before_stop"
    | "downtime_already_restarted"
    | "downtime_already_stopped"
    | "downtime_id_taken"
    | "downtime_changed";
};

interface DowntimeRow extends RecordFields {
  stopped_at: Date;
  restarted_at: Date | null;
  site_id: string;
  asset_id: string;
  work_order_id: string;
}

export async function downtimeAccess(
  tx: ActorTx,
  person: string,
  site: string,
  asset: string,
  order: string,
  action: (typeof downtimeCommandAction)[keyof typeof downtimeCommandAction],
  madeAt: Date | null,
): Promise<DowntimeError | null> {
  const match = await tx.client.query(
    `SELECT w.lead_id, w.assignee_ids, w.crew_id, a.state FROM work_order w
     JOIN asset a ON a.id = w.asset_id JOIN site s ON s.id = w.site_id
     WHERE w.id = $2 AND a.id = $3 AND w.site_id = $4 AND a.site_id = s.id
       AND w.deleted_at IS NULL AND a.deleted_at IS NULL AND ${siteVisibleTo("$1")}
     FOR SHARE OF w, a`,
    [person, order, asset, site],
  );
  const linked = match.rows[0];
  if (!linked) return { error: "not_found" };
  const held = await rolesAt(tx.client, person, site);
  if (!mayDo(held, action)) return { error: "role_refused" };
  if (linked.state === "retired") return { error: "downtime_asset_retired" };
  if (
    action === "recordAssetDowntime" &&
    !mayRecordDowntimeOn(
      heldList(held),
      workOrderPlanOf(linked),
      person,
      await crewsOf(tx.client, site),
    )
  )
    return { error: "downtime_not_assigned" };
  await actAs(tx, held, action, { siteId: site, madeAt });
  return null;
}

export async function insertAssetDowntime(
  tx: ActorTx,
  person: string,
  site: string,
  id: string,
  input: NewAssetDowntime,
  madeAt: Date | null = null,
): Promise<{ row: DowntimeRow } | DowntimeError> {
  const refusal = await downtimeAccess(
    tx,
    person,
    site,
    input.asset_id,
    input.work_order_id,
    "recordAssetDowntime",
    madeAt,
  );
  if (refusal) return refusal;
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('downtime:' || $1::text, 0))",
    [id],
  );
  const previous = await tx.client.query<DowntimeRow>(
    "SELECT * FROM asset_downtime WHERE id = $1",
    [id],
  );
  const row = previous.rows[0];
  if (row) {
    if (row.site_id !== site || row.created_by !== person)
      return { error: "downtime_id_taken" };
    const created = await tx.client.query<{ after_value: unknown }>(
      "SELECT after_value FROM audit_entry WHERE table_name = 'asset_downtime' AND record_id = $1 AND action = 'create'",
      [id],
    );
    const original = newAssetDowntimeOf(created.rows[0]?.after_value);
    const matches =
      original?.asset_id === input.asset_id &&
      original.work_order_id === input.work_order_id &&
      original.stopped_at === input.stopped_at &&
      original.restarted_at === input.restarted_at;
    return matches ? { row } : { error: "downtime_id_taken" };
  }
  return {
    row: await createRecord<DowntimeRow>(tx, "asset_downtime", {
      id,
      site_id: site,
      ...input,
    }),
  };
}

export async function applyDowntimeCommand(
  tx: ActorTx,
  person: string,
  id: string,
  command: DowntimeCommand,
  site?: string,
  madeAt: Date | null = null,
): Promise<{ row: DowntimeRow } | DowntimeError> {
  const shared =
    site && command.kind === "downtime_restart"
      ? (
          await tx.client.query<{ id: string }>(
            `SELECT response->>'downtime_id' AS id FROM sync_change
       WHERE table_name='work_order' AND record_id=$1 AND site_id=$2 AND person_id=$3
         AND outcome='applied' AND payload->>'op'='create'
         AND payload#>>'{on_the_spot,machine_stopped}'='true' AND response ? 'downtime_id'`,
            [id, site, person],
          )
        ).rows[0]
      : undefined;
  const found = await tx.client.query<DowntimeRow>(
    `SELECT d.* FROM asset_downtime d JOIN site s ON s.id = d.site_id
     WHERE d.id = $2 AND ${siteVisibleTo("$1")} FOR NO KEY UPDATE OF d`,
    [person, shared?.id ?? id],
  );
  const row = found.rows[0];
  if (!row) return { error: "not_found" };
  if (site && site !== row.site_id) return { error: "wrong_site" };
  const refusal = await downtimeAccess(
    tx,
    person,
    row.site_id,
    row.asset_id,
    shared ? id : row.work_order_id,
    downtimeCommandAction[command.kind],
    madeAt,
  );
  if (refusal) return refusal;
  if (command.kind === "downtime_restart") {
    if (row.restarted_at?.toISOString() === command.restarted_at)
      return { row };
    if (row.restarted_at) return { error: "downtime_already_restarted" };
    if (new Date(command.restarted_at) <= row.stopped_at)
      return { error: "downtime_restart_before_stop" };
    return {
      row: await updateRecord<DowntimeRow>(tx, "asset_downtime", row.id, {
        restarted_at: command.restarted_at,
      }),
    };
  }
  if (row.version !== command.from_version)
    return { error: "downtime_changed" };
  return {
    row: await updateRecord<DowntimeRow>(tx, "asset_downtime", id, {
      stopped_at: command.stopped_at,
      restarted_at: command.restarted_at,
      correction_reason: command.reason,
    }),
  };
}

function asAnswer(
  result: { row: DowntimeRow } | DowntimeError,
): AssetDowntime | DowntimeError {
  if ("error" in result) return result;
  const { row } = result;
  const view = assetDowntimeOf({
    ...row,
    stopped_at: row.stopped_at.toISOString(),
    restarted_at: row.restarted_at?.toISOString() ?? null,
  });
  if (!view) throw new Error("Downtime writer returned an invalid record");
  return view;
}

function domainError(err: unknown): DowntimeError {
  if (
    err instanceof pg.DatabaseError &&
    err.constraint === "asset_downtime_one_open"
  )
    return { error: "downtime_already_stopped" };
  throw err;
}

export function createDowntimeService(pool: Pool) {
  return {
    async record(
      person: string,
      site: string,
      id: string,
      input: NewAssetDowntime,
    ) {
      try {
        return asAnswer(
          await withActor(pool, person, (tx) =>
            insertAssetDowntime(tx, person, site, id, input),
          ),
        );
      } catch (err) {
        return domainError(err);
      }
    },
    async command(person: string, id: string, command: DowntimeCommand) {
      try {
        return asAnswer(
          await withActor(pool, person, (tx) =>
            applyDowntimeCommand(tx, person, id, command),
          ),
        );
      } catch (err) {
        return domainError(err);
      }
    },
  };
}
