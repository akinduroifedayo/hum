import {
  type ActorTx,
  createRecord,
  type RecordFields,
  updateRecord,
} from "@hum/db";
import type { Pool, PoolClient } from "pg";
import { mayDo, rolesAt, siteVisibleTo } from "./access.ts";

type Db = Pool | PoolClient;

export interface End {
  site_id: string;
  site_name: string;
  storeroom_id: string;
  storeroom_name: string;
  bin_id: string;
  bin_name: string;
  part_bin_id: string | null;
}
export interface Transfer extends RecordFields {
  site_id: string;
  received_by: string | null;
  destination_site_id: string;
  part_id: string;
  source_part_bin_id: string;
  destination_bin_id: string;
  dispatch_key: string;
  receipt_key: string | null;
  receipt_change_id: string | null;
  dispatched_at: Date;
  received_at: Date | null;
  quantity: string;
  serial_numbers: string[];
  original_currency: string;
  receiving_currency: string;
  original_value: string;
  shipment_day: string;
  converted_value: string | null;
  rate: string | null;
  has_cost_basis: boolean;
}
interface TransferDisplay extends Transfer {
  source: End;
  destination: End;
  part_name: string;
  part_code: string;
  rate_recorded_at: Date | null;
  rate_recorded_by: string | null;
  received_by: string | null;
}

export const TRANSFER = "part_transfer";
export const TRANSFER_SITE = "part_transfer_site";

export async function transferSite(db: Db, person: string, site: string) {
  const result = await db.query<{ currency: string; time_zone: string }>(
    `SELECT s.currency, s.time_zone FROM site s WHERE s.id = $2 AND ${siteVisibleTo("$1")}`,
    [person, site],
  );
  const row = result.rows[0];
  if (!row) return null;
  const roles = await rolesAt(db, person, site);
  return mayDo(roles, "readSiteRecords") ? { ...row, roles } : null;
}

export async function canReadTransferSnapshot(
  db: Db,
  person: string,
  id: string,
) {
  const result = await db.query<{ site_id: string }>(
    "SELECT site_id FROM part_transfer_site WHERE id = $1",
    [id],
  );
  const row = result.rows[0];
  return !!row && (await transferSite(db, person, row.site_id)) !== null;
}

export async function transferRecord(db: Db, id: string) {
  const result = await db.query<Transfer>(
    "SELECT *, to_char(shipment_date, 'YYYY-MM-DD') AS shipment_day FROM part_transfer WHERE id = $1 FOR UPDATE",
    [id],
  );
  return result.rows[0];
}

export async function transferForSnapshot(
  db: Db,
  site: string,
  snapshot: string,
) {
  const result = await db.query<{ transfer_id: string }>(
    "SELECT transfer_id FROM part_transfer_site WHERE site_id = $1 AND id = $2",
    [site, snapshot],
  );
  return result.rows[0]?.transfer_id;
}

function transferView(row: TransferDisplay, syncId: string, seesCost: boolean) {
  return {
    id: row.id,
    sync_id: syncId,
    part_id: row.part_id,
    part_name: row.part_name,
    part_code: row.part_code,
    quantity: Number(row.quantity),
    ...(row.serial_numbers.length > 0 && {
      serial_numbers: row.serial_numbers,
    }),
    in_transit_quantity: row.received_at ? 0 : Number(row.quantity),
    status: row.received_at ? ("received" as const) : ("in_transit" as const),
    shipment_date: row.shipment_day,
    dispatched_at: row.dispatched_at.toISOString(),
    dispatched_by: row.created_by,
    received_at: row.received_at?.toISOString() ?? null,
    received_by: row.received_by,
    needs_rate: row.converted_value === null,
    source: row.source,
    destination: row.destination,
    cost: seesCost
      ? {
          original_currency: row.original_currency,
          original_value: row.original_value,
          receiving_currency: row.receiving_currency,
          rate: row.rate,
          converted_value: row.converted_value,
          rate_recorded_at: row.rate_recorded_at?.toISOString() ?? null,
          rate_recorded_by: row.rate_recorded_by,
        }
      : null,
  };
}

export type TransferView = ReturnType<typeof transferView>;

const displaySql = `
  SELECT t.*, to_char(t.shipment_date, 'YYYY-MM-DD') AS shipment_day,
         p.name AS part_name, p.code AS part_code,
         jsonb_build_object('site_id', src.id, 'site_name', src.name,
           'storeroom_id', sr.id, 'storeroom_name', sr.name, 'bin_id', sb.id,
           'bin_name', sb.name, 'part_bin_id', pb.id) AS source,
         jsonb_build_object('site_id', dst.id, 'site_name', dst.name,
           'storeroom_id', dr.id, 'storeroom_name', dr.name, 'bin_id', db.id,
           'bin_name', db.name, 'part_bin_id', dpb.id) AS destination
  FROM part_transfer t
  JOIN part p ON p.id = t.part_id
  JOIN part_bin pb ON pb.id = t.source_part_bin_id
  JOIN storeroom_bin sb ON sb.id = pb.bin_id
  JOIN storeroom sr ON sr.id = sb.storeroom_id
  JOIN site src ON src.id = t.site_id
  JOIN storeroom_bin db ON db.id = t.destination_bin_id
  JOIN storeroom dr ON dr.id = db.storeroom_id
  JOIN site dst ON dst.id = t.destination_site_id
  LEFT JOIN part_bin dpb ON dpb.part_id = t.part_id AND dpb.bin_id = db.id
    AND (dpb.id = t.destination_part_bin_id OR (t.destination_part_bin_id IS NULL AND dpb.deleted_at IS NULL))
`;

export async function readTransfers(
  db: Db,
  site: string,
  seesCost: boolean,
  id: string | null,
  part: string | null,
) {
  const { rows } = await db.query<TransferDisplay & { sync_id: string }>(
    `SELECT shipment.*, projection.id AS sync_id FROM (${displaySql}) shipment
     JOIN part_transfer_site projection ON projection.transfer_id = shipment.id AND projection.site_id = $1
     WHERE ($2::uuid IS NULL OR shipment.id = $2 OR projection.id = $2)
       AND ($3::uuid IS NULL OR shipment.part_id = $3)
     ORDER BY shipment.dispatched_at DESC, shipment.id`,
    [site, id, part],
  );
  return rows.map((row) => transferView(row, row.sync_id, seesCost));
}

export async function publishTransfer(tx: ActorTx, id: string) {
  const result = await tx.client.query<TransferDisplay>(
    `${displaySql} WHERE t.id = $1`,
    [id],
  );
  const row = result.rows[0];
  if (!row) throw new Error("transfer missing");
  const sites = [...new Set([row.source.site_id, row.destination.site_id])];
  const projections = new Map<string, RecordFields>();
  for (const site of sites) {
    const current = await tx.client.query<{ id: string }>(
      "SELECT id FROM part_transfer_site WHERE transfer_id = $1 AND site_id = $2",
      [id, site],
    );
    const existing = current.rows[0];
    const local =
      existing?.id ?? (site === row.source.site_id ? id : crypto.randomUUID());
    const snapshot = JSON.stringify(transferView(row, local, false));
    const projection = existing
      ? await updateRecord(tx, TRANSFER_SITE, local, { snapshot })
      : await createRecord(tx, TRANSFER_SITE, {
          id: local,
          site_id: site,
          transfer_id: id,
          part_id: row.part_id,
          snapshot,
        });
    projections.set(site, projection);
  }
  return projections;
}

export async function lockTransferIdentity(tx: ActorTx, id: string) {
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('part-transfer:' || $1::uuid::text, 0))",
    [id],
  );
}
