import { createHash, randomUUID } from "node:crypto";
import {
  type ActorTx,
  createRecord,
  removeRecord,
  updateRecord,
} from "@hum/db";
import { pmSaveBody } from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  type MappedMeter,
  type MappedPm,
  unreadableCell,
} from "./import-pms.ts";
import { type Meter, readMeterHistory } from "./meter-history.ts";

/**
 * Writes the PMs and meters `mapPmRecord` mapped, and takes them back
 * (#1484; Import rules 1, 2, 5, 17 and 25). Each routine runs in the caller's
 * transaction. The caller keeps the batch: it checks the role, takes the
 * site's import lock, names the import as the audit source and creates the
 * `import_batch` row before the first write.
 */

type Cell = keyof MappedPm["safety"];

/** Why a record can't come in, in `mapPmRecord`'s terms. Nothing of it was written. */
interface Refused {
  kind: "error";
  field: "asset" | "meter" | "last_done_reading" | Cell;
  code: "unknown" | "invalid" | "conflict" | "too_long";
  /** The safety cell it is about, unchanged, when it holds nothing readable. */
  value?: string;
}
const refused = (field: Refused["field"], code: Refused["code"]): Refused => ({
  kind: "error",
  field,
  code,
});

/** The largest file part `document_part` takes, so each cell is one part. */
export const MAX_CELL_BYTES = 4_194_304;

const sha256Of = (data: Buffer) => createHash("sha256").update(data).digest();
/** The digest Hum records for a cell's file: the hash of its one part's hash. */
export const cellDigest = (data: Buffer) =>
  createHash("sha256").update(sha256Of(data)).digest("hex");

/**
 * Whether a last service can't have been read on this meter's dial: past its
 * reading, or, after a rollover or replacement, anywhere else on it.
 */
export const startConflicts = (
  start: number,
  last: number | null,
  reset: boolean,
) => last !== null && (start > last || (reset && start !== last));

export const wasReset = ({
  decisions,
}: Pick<Awaited<ReturnType<typeof readMeterHistory>>, "decisions">) =>
  decisions.some((d) => d.new_start !== null);

/** The organisation of the site this transaction is importing into. */
async function importingInto(tx: ActorTx, siteId: string): Promise<string> {
  const { rows } = await tx.client.query<{ organisation_id: string }>(
    `SELECT s.organisation_id FROM import_batch b JOIN site s ON s.id = b.site_id
     WHERE b.site_id = $1 AND current_setting('hum.source', true) = 'import'
       AND b.id::text = nullif(current_setting('hum.source_named', true), '')::jsonb ->> 'id'`,
    [siteId],
  );
  if (!rows[0]) throw new Error(`not inside an import at site ${siteId}`);
  return rows[0].organisation_id;
}

/** The asset's state, held until the transaction ends; undefined when the site has no such asset. */
async function assetState(tx: ActorTx, siteId: string, id: string) {
  const { rows } = await tx.client.query<{ state: string }>(
    `SELECT state FROM asset
     WHERE site_id = $1 AND id = $2 AND deleted_at IS NULL AND undone_at IS NULL FOR SHARE`,
    [siteId, id],
  );
  return rows[0]?.state;
}

/** Adds the meter, and its latest reading as its one confirmed reading, taken now. */
export async function writeImportedMeter(
  tx: ActorTx,
  siteId: string,
  {
    fields,
    starting_reading,
  }: Pick<MappedMeter, "fields" | "starting_reading">,
  now: Date,
  id: string = randomUUID(),
): Promise<{ id: string } | Refused> {
  await importingInto(tx, siteId);
  if (!(await assetState(tx, siteId, fields.asset_id)))
    return refused("asset", "unknown");
  await createRecord(tx, "meter", { ...fields, id, site_id: siteId });
  // A first reading has nothing to be checked against, so it carries no flag.
  if (starting_reading !== null)
    await tx.client.query(
      `INSERT INTO meter_reading (id, site_id, meter_id, value, source, recorded_at)
       VALUES ($1, $2, $3, $4, 'typed', $5)`,
      [randomUUID(), siteId, id, starting_reading, now],
    );
  return { id };
}

/**
 * Adds the PM Switched off with no schedule: the next sweep, or its
 * switch-on, starts one from its last service, never behind that day or
 * reading. `not_switched_on_yet` stays false, as the database keeps it for
 * copies of an asset type's default PMs.
 */
export async function writeImportedPm(
  tx: ActorTx,
  siteId: string,
  { draft, safety }: Pick<MappedPm, "draft" | "safety">,
  now: Date,
  id: string = randomUUID(),
): Promise<{ id: string } | Refused> {
  const organisationId = await importingInto(tx, siteId);
  const unreadable = unreadableCell(safety);
  if (unreadable) return { kind: "error", ...unreadable };
  const body = pmSaveBody(draft, { editTolerance: false });
  const cells = Object.entries(safety).flatMap(([field, text]) =>
    text ? [{ field: field as Cell, text, data: Buffer.from(text) }] : [],
  );
  for (const { field, text, data } of cells) {
    if (data.toString() !== text) return refused(field, "invalid");
    if (data.length > MAX_CELL_BYTES) return refused(field, "too_long");
  }

  // The meter before the asset, as saving a PM locks them.
  let meter_adjustment = 0;
  if (body.meter_id) {
    const { rows } = await tx.client.query<Meter>(
      `SELECT id, site_id, asset_id, name, unit, kind, flag_multiple, created_at
       FROM meter WHERE site_id = $1 AND id = $2 AND asset_id = $3
         AND deleted_at IS NULL FOR SHARE`,
      [siteId, body.meter_id, draft.asset_id],
    );
    if (!rows[0]) return refused("meter", "unknown");
    const history = await readMeterHistory(tx.client, rows[0], now);
    if (
      startConflicts(
        Number(body.start_reading),
        history.last_confirmed?.value ?? null,
        wasReset(history),
      )
    )
      return refused("last_done_reading", "conflict");
    meter_adjustment = history.rollover_adjustment;
  }
  const state = await assetState(tx, siteId, draft.asset_id);
  if (!state) return refused("asset", "unknown");
  if (state === "retired") return refused("asset", "invalid");

  await createRecord(tx, "pm", {
    ...body,
    checklist: JSON.stringify(body.checklist),
    parts: JSON.stringify(body.parts),
    id,
    site_id: siteId,
    meter_adjustment,
    switched_off: true,
    switched_off_reason: "import",
  });
  for (const { field, data } of cells)
    await writeProcedure(tx, organisationId, siteId, id, {
      title: String(body.title),
      file_name: `${field}.txt`,
      data,
    });
  return { id };
}

/**
 * Keeps a steps, checklist or procedure cell as the file's own bytes, in a
 * safety procedure the PM owns. It waits for a person's approval, and until
 * then no work order carries it.
 */
async function writeProcedure(
  tx: ActorTx,
  organisation_id: string,
  site_id: string,
  pm_id: string,
  {
    title,
    file_name,
    data,
  }: { title: string; file_name: string; data: Buffer },
) {
  const scope = { organisation_id, site_id };
  const document_id = randomUUID();
  const version_id = randomUUID();
  await createRecord(tx, "document", {
    ...scope,
    id: document_id,
    pm_id,
    kind: "instruction",
    safety: true,
    title,
  });
  await createRecord(tx, "document_version", {
    ...scope,
    id: version_id,
    document_id,
    file_name,
    mime_type: "text/plain",
    byte_size: data.length,
    part_size: MAX_CELL_BYTES,
    part_count: 1,
    digest: cellDigest(data),
  });
  await createRecord(tx, "document_part", {
    ...scope,
    version_id,
    part_index: 0,
    byte_size: data.length,
    sha256: sha256Of(data).toString("hex"),
    data,
  });
  await updateRecord(tx, "document_version", version_id, {
    verified_at: new Date(),
  });
}

export interface PmImportDependent {
  kind:
    | "work_order"
    | "pm_cycle_outcome"
    | "document"
    | "pm"
    | "meter_reading"
    | "meter_decision";
  id: string;
  /** The batch's PM or meter it depends on. */
  on: string;
}

/**
 * What the batch `$2` created at the site `$1`, from the audit trail its
 * transaction wrote, so no other record can pass for its own.
 */
const OWN = `own AS MATERIALIZED (
  SELECT a.table_name, a.record_id AS id FROM audit_entry b
  JOIN audit_entry a ON a.site_id = b.site_id AND a.id > b.id
    AND a.sync_txid = b.sync_txid AND hum_sync_era(a.sync_seq) = hum_sync_era(b.sync_seq)
    AND a.source = 'import' AND a.source_id = b.record_id
  WHERE b.table_name = 'import_batch' AND b.record_id = $2 AND b.site_id = $1
    AND b.action = 'create' AND a.action = 'create'
    AND a.table_name IN ('pm', 'meter', 'meter_reading', 'document'))`;

/**
 * What was made since on the batch's PMs and meters, which blocks its undo.
 * A cycle that only passed while the PM was off or paused is nobody's work,
 * so it doesn't count.
 */
export async function pmImportDependents(
  db: Pool | PoolClient,
  siteId: string,
  batchId: string,
): Promise<PmImportDependent[]> {
  const { rows } = await db.query<PmImportDependent>(
    `WITH ${OWN},
     p AS (SELECT x.id FROM pm x JOIN own o ON o.table_name = 'pm' AND o.id = x.id
           WHERE x.deleted_at IS NULL),
     m AS (SELECT x.id FROM meter x JOIN own o ON o.table_name = 'meter' AND o.id = x.id
           WHERE x.deleted_at IS NULL)
     SELECT 'work_order' AS kind, x.id, p.id AS on FROM work_order x JOIN p ON p.id = x.pm_id
       WHERE x.deleted_at IS NULL
     UNION ALL
     SELECT 'pm_cycle_outcome', x.id, p.id FROM pm_cycle_outcome x JOIN p ON p.id = x.pm_id
       WHERE x.outcome NOT IN ('switched_off', 'paused') AND x.work_order_id IS NULL
     UNION ALL
     SELECT 'document', x.id, p.id FROM document x JOIN p ON p.id = x.pm_id
       WHERE NOT EXISTS (SELECT 1 FROM own o WHERE o.table_name = 'document' AND o.id = x.id)
         OR EXISTS (SELECT 1 FROM document_version v WHERE v.document_id = x.id
                    AND (v.approved_at IS NOT NULL OR v.number IS DISTINCT FROM 1))
         OR EXISTS (SELECT 1 FROM document_note n WHERE n.document_id = x.id)
     UNION ALL
     SELECT 'document', x.document_id, p.id FROM pm_procedure x JOIN p ON p.id = x.pm_id
       WHERE x.deleted_at IS NULL
     UNION ALL
     SELECT 'pm', x.id, m.id FROM pm x JOIN m ON m.id = x.meter_id
       OR x.checkpoints @> jsonb_build_array(jsonb_build_object('readings',
            jsonb_build_array(jsonb_build_object('meter_id', m.id))))
       WHERE x.site_id = $1 AND x.deleted_at IS NULL AND x.id NOT IN (SELECT id FROM p)
     UNION ALL
     SELECT 'work_order', x.work_order_id, m.id FROM work_order_checkpoint x
       JOIN m ON x.readings @> jsonb_build_array(jsonb_build_object('meter_id', m.id))
       WHERE x.site_id = $1 AND x.deleted_at IS NULL
     UNION ALL
     SELECT 'meter_reading', x.id, m.id FROM meter_reading x JOIN m ON m.id = x.meter_id
       WHERE x.site_id = $1
         AND NOT EXISTS (SELECT 1 FROM own o WHERE o.table_name = 'meter_reading' AND o.id = x.id)
     UNION ALL
     SELECT 'meter_decision', x.id, m.id FROM meter_decision x JOIN m ON m.id = x.meter_id
       WHERE x.site_id = $1
     ORDER BY 1, 2`,
    [siteId, batchId],
  );
  return rows;
}

/**
 * Takes the batch's PMs and meters back out, or changes nothing and says
 * what depends on them. Their procedures are archived, as a document is
 * never removed. Sent twice, the second finds nothing left. Call it before
 * the batch's assets are locked or removed.
 */
export async function undoPmImport(
  tx: ActorTx,
  siteId: string,
  batchId: string,
): Promise<
  { blocked: PmImportDependent[] } | { pms: string[]; meters: string[] }
> {
  // Meters before PMs, each in id order, as a reading locks them. A write
  // under way on one ends first, and the check below then sees it; a later
  // one finds the record removed.
  const lock = async (table: "meter" | "pm") => {
    const { rows } = await tx.client.query<{ id: string }>(
      `WITH ${OWN}
       SELECT x.id FROM ${table} x WHERE x.deleted_at IS NULL
         AND x.id IN (SELECT id FROM own WHERE table_name = $3)
       ORDER BY x.id FOR UPDATE`,
      [siteId, batchId, table],
    );
    return rows.map(({ id }) => id);
  };
  const meters = await lock("meter");
  const pms = await lock("pm");
  const documents = await tx.client.query<{ id: string }>(
    `SELECT id FROM document WHERE pm_id = ANY ($1::uuid[])
       AND archived_at IS NULL ORDER BY id FOR UPDATE`,
    [pms],
  );
  const blocked = await pmImportDependents(tx.client, siteId, batchId);
  if (blocked.length > 0) return { blocked };
  // An undo raises no events (Event rules 5), for the rest of the transaction.
  await tx.client.query("SELECT set_config('hum.quiet', 'true', true)");
  for (const { id } of documents.rows)
    await updateRecord(tx, "document", id, {
      archived_at: new Date(),
      archived_by: tx.actor,
    });
  for (const id of pms) await removeRecord(tx, "pm", id);
  for (const id of meters) await removeRecord(tx, "meter", id);
  return { pms, meters };
}
