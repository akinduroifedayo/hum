import {
  type ActorTx,
  createRecord,
  type RecordFields,
  removeRecord,
} from "@hum/db";
import type { Pool, PoolClient } from "pg";
import { actAs, type HeldRoles, mayDo, siteVisibleTo } from "./access.ts";
import type {
  OpeningStock,
  PartSite,
  PlannedPart,
  SiteBin,
} from "./import-parts.ts";
import {
  bookOpeningRows,
  type OpeningBalanceRowOutcome,
} from "./opening-balances.ts";
import { stockLedger } from "./stock-ledger.ts";

export type PartImportRefusal =
  | { code: "not_found" }
  | { code: "role_refused" }
  /** The site changed since the plan: these bins went, or these IDs came into use. */
  | { code: "bin_gone"; bin_ids: string[] }
  | { code: "source_id_taken"; source_ids: string[] }
  | {
      code: "stock_not_booked";
      /** The planned part's place in the plan's outcomes. */
      outcome: number;
      reason: OpeningBalanceRowOutcome["reason"];
    };

/** Thrown so the caller's whole transaction rolls back. */
export class PartImportRefused extends Error {
  readonly refusal: PartImportRefusal;
  constructor(refusal: PartImportRefusal) {
    super(`part import refused: ${refusal.code}`);
    this.refusal = refusal;
  }
}

export interface WrittenPart {
  /** Its place in the plan's outcomes. */
  outcome: number;
  source_id: string | null;
  part_id: string;
  /** Its opening entry, or null for a part with no opening stock. */
  entry_id: string | null;
}

/** What the planner needs to know of a site. */
export async function readPartSite(
  db: Pool | PoolClient,
  siteId: string,
): Promise<PartSite> {
  const bins = await db.query<SiteBin>(
    `SELECT b.id, b.name, b.storeroom_id, r.name AS storeroom_name
     FROM storeroom_bin b
     JOIN storeroom r ON r.id = b.storeroom_id AND r.deleted_at IS NULL
     WHERE b.site_id = $1 AND b.deleted_at IS NULL
     ORDER BY r.name, b.name, b.id`,
    [siteId],
  );
  const taken = await db.query<PartSite["taken"][number]>(
    `SELECT source_ref AS source_id, part_id, 'opening' AS origin FROM part_opening_balance
     WHERE site_id = $1 AND source_ref IS NOT NULL AND deleted_at IS NULL
     UNION
     SELECT r.source_id, p.id, 'import' FROM import_batch_row r
     JOIN part p ON p.id = r.record_id AND p.deleted_at IS NULL
     WHERE r.site_id = $1 AND r.result = 'new' AND r.source_id IS NOT NULL
     ORDER BY 1, 2, 3`,
    [siteId],
  );
  return { bins: bins.rows, taken: taken.rows };
}

/** The site's company, once the person may import here. */
async function importSite(
  tx: ActorTx,
  held: HeldRoles,
  siteId: string,
): Promise<string> {
  const found = await tx.client.query<{ organisation_id: string }>(
    `SELECT s.organisation_id FROM site s
     WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [tx.actor, siteId],
  );
  const site = found.rows[0];
  if (!site) throw new PartImportRefused({ code: "not_found" });
  if (!mayDo(held, "importRecords") || !mayDo(held, "editParts"))
    throw new PartImportRefused({ code: "role_refused" });
  return site.organisation_id;
}

/**
 * Creates the planned parts and books their opening stock in the caller's
 * transaction, or throws `PartImportRefused`. The caller sets the import as
 * the audit source first, which also keeps the import quiet.
 */
export async function writePartImport(
  tx: ActorTx,
  held: HeldRoles,
  siteId: string,
  batchId: string,
  records: readonly PlannedPart[],
): Promise<WrittenPart[]> {
  const organisation_id = await importSite(tx, held, siteId);
  await stockLedger(tx).lockSites([siteId]);

  const now = await readPartSite(tx.client, siteId);
  const bins = new Map(now.bins.map((b) => [b.id, b.storeroom_id]));
  const gone = records.flatMap(({ stock }) =>
    stock && bins.get(stock.bin_id) !== stock.storeroom_id
      ? [stock.bin_id]
      : [],
  );
  if (gone.length)
    throw new PartImportRefused({
      code: "bin_gone",
      bin_ids: [...new Set(gone)],
    });
  const taken = new Set(now.taken.map(({ source_id }) => source_id));
  const source_ids = records.flatMap(({ source_id }) =>
    source_id !== null && taken.has(source_id) ? [source_id] : [],
  );
  if (source_ids.length)
    throw new PartImportRefused({ code: "source_id_taken", source_ids });

  await actAs(tx, held, "editParts");
  const written: WrittenPart[] = [];
  const stocked: { part: WrittenPart; stock: OpeningStock }[] = [];
  for (const planned of records) {
    const { outcome, source_id } = planned;
    const { id: part_id } = await createRecord(tx, "part", {
      organisation_id,
      site_id: siteId,
      name: planned.name,
      description: planned.description,
      manufacturer: planned.manufacturer,
      manufacturer_part_number: planned.manufacturer_part_number,
      stock_unit: planned.stock_unit,
    });
    const part = { outcome, source_id, part_id, entry_id: null };
    written.push(part);
    if (planned.stock) stocked.push({ part, stock: planned.stock });
  }
  if (!stocked.length) return written;

  const booked = await bookOpeningRows(tx, held, siteId, {
    batchId,
    source: "import",
    sourceRefOptional: true,
    rows: stocked.map(({ part, stock }) => ({
      source_ref: part.source_id,
      part_id: part.part_id,
      bin_id: stock.bin_id,
      quantity: stock.quantity,
      unit_cost: stock.unit_cost,
    })),
  });
  if ("error" in booked)
    throw new PartImportRefused({
      code: booked.error === "not_found" ? "not_found" : "role_refused",
    });
  stocked.forEach(({ part }, i) => {
    const row = booked.rows[i];
    if (row?.status !== "posted" || row.part_id !== part.part_id)
      throw new PartImportRefused({
        code: "stock_not_booked",
        outcome: part.outcome,
        reason: row?.reason ?? null,
      });
    part.entry_id = row.entry_id;
  });
  return written;
}

/**
 * Every table with a foreign key to a part or its bin, other than what an
 * import makes itself and the two tables that only extend a `part_movement`
 * row. `via` is the column that leads to the part.
 */
export const PART_DEPENDENTS = {
  part_movement: { kind: "movement", via: "part_id" },
  part_transfer: { kind: "transfer", via: "part_id" },
  part_transfer_site: { kind: "transfer", via: "part_id" },
  part_bin_count: { kind: "count", via: "part_bin_id" },
  work_order_bin_count_assignment: { kind: "count", via: "part_bin_id" },
  work_order_part_reservation: { kind: "reservation", via: "part_bin_id" },
  work_order_part_pick: { kind: "pick", via: "part_bin_id" },
  purchase_terms: { kind: "purchase", via: "part_id" },
  purchase_request: { kind: "purchase", via: "part_id" },
  serial_spare_repair_cycle: { kind: "repair", via: "part_id" },
  part_vendor: { kind: "vendor", via: "part_id" },
  asset_part: { kind: "asset", via: "part_id" },
  asset_type_part: { kind: "asset_type", via: "part_id" },
  document: { kind: "document", via: "part_id" },
  part_stock_target: { kind: "stock_target", via: "part_id" },
} as const satisfies Record<
  string,
  { kind: string; via: "part_id" | "part_bin_id" }
>;

export interface PartDependents {
  part_id: string;
  kind:
    | (typeof PART_DEPENDENTS)[keyof typeof PART_DEPENDENTS]["kind"]
    /** Opening stock booked outside this batch. */
    | "opening_stock"
    /** A bin someone put the part in after the import. */
    | "placement"
    | "pm"
    | "work_order";
  table: string;
  record_ids: string[];
}

export type PartImportUndo =
  /** The parts this call removed, so a second undo lists none. */
  | { result: "undone"; part_ids: string[] }
  | { result: "blocked"; dependents: PartDependents[] };

const DEPENDENT_QUERIES = [
  ...Object.entries(PART_DEPENDENTS).map(([table, { kind, via }]) =>
    via === "part_id"
      ? `SELECT '${kind}' AS kind, '${table}' AS "table", d.part_id, d.id
         FROM ${table} d
         WHERE d.part_id = ANY ($1::uuid[]) AND d.deleted_at IS NULL`
      : `SELECT '${kind}' AS kind, '${table}' AS "table", b.part_id, d.id
         FROM ${table} d JOIN part_bin b ON b.id = d.part_bin_id
         WHERE b.part_id = ANY ($1::uuid[]) AND d.deleted_at IS NULL`,
  ),
  `SELECT 'purchase', 'purchase_receipt', q.part_id, d.id
   FROM purchase_receipt d JOIN purchase_request q ON q.id = d.request_id
   WHERE q.part_id = ANY ($1::uuid[]) AND d.deleted_at IS NULL`,
  `SELECT 'opening_stock', 'part_opening_balance', d.part_id, d.id
   FROM part_opening_balance d
   WHERE d.part_id = ANY ($1::uuid[]) AND d.batch_id <> $2 AND d.deleted_at IS NULL`,
  `SELECT 'placement', 'part_bin', d.part_id, d.id FROM part_bin d
   WHERE d.part_id = ANY ($1::uuid[]) AND d.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM part_opening_balance o
       WHERE o.part_bin_id = d.id AND o.deleted_at IS NULL)`,
  // PMs and work orders name their planned parts in JSON, with no foreign key.
  `SELECT 'pm', 'pm', p.id, d.id FROM pm d
   CROSS JOIN LATERAL jsonb_array_elements(d.parts) i
   JOIN part p ON p.id::text = i ->> 'part_id'
   WHERE p.id = ANY ($1::uuid[]) AND d.site_id = $3 AND d.deleted_at IS NULL`,
  `SELECT 'work_order', 'work_order', p.id, d.id FROM work_order d
   CROSS JOIN LATERAL jsonb_array_elements(d.planned_parts || d.pm_unplaced_parts) i
   JOIN part p ON p.id::text = i ->> 'part_id'
   WHERE p.id = ANY ($1::uuid[]) AND d.site_id = $3 AND d.deleted_at IS NULL`,
];
// i18n-ignore: SQL syntax
const DEPENDENTS_SQL = DEPENDENT_QUERIES.join(" UNION ");

/**
 * Removes the parts one import batch created with their opening stock, or
 * changes nothing and says what depends on them. The database would let
 * stock go after a movement used it, so this check is the only guard. The
 * caller names the parts the batch created and sets the audit source.
 */
export async function undoPartImport(
  tx: ActorTx,
  held: HeldRoles,
  siteId: string,
  batchId: string,
  partIds: readonly string[],
): Promise<PartImportUndo> {
  await importSite(tx, held, siteId);
  await stockLedger(tx).lockSites([siteId]);

  const parts = await tx.client.query<{ id: string; live: boolean }>(
    `SELECT id, deleted_at IS NULL AS live FROM part
     WHERE id = ANY ($1::uuid[]) AND site_id = $2 ORDER BY id FOR UPDATE`,
    [partIds, siteId],
  );
  if (parts.rows.length !== new Set(partIds).size)
    throw new PartImportRefused({ code: "not_found" });
  const part_ids = parts.rows.flatMap(({ id, live }) => (live ? [id] : []));
  await tx.client.query(
    `SELECT 1 FROM part_bin
     WHERE part_id = ANY ($1::uuid[]) AND deleted_at IS NULL
     ORDER BY id FOR UPDATE`,
    [part_ids],
  );

  const dependents = await tx.client.query<PartDependents>(
    `SELECT part_id, kind, "table", array_agg(id::text ORDER BY id) AS record_ids
     FROM (${DEPENDENTS_SQL}) d
     GROUP BY part_id, kind, "table" ORDER BY part_id, kind, "table"`,
    [part_ids, batchId, siteId],
  );
  if (dependents.rows.length)
    return { result: "blocked", dependents: dependents.rows };

  await actAs(tx, held, "importRecords");
  for (const table of ["part_opening_balance", "part_bin", "part_site_cost"]) {
    const live = await tx.client.query<Pick<RecordFields, "id">>(
      `SELECT id FROM ${table}
       WHERE part_id = ANY ($1::uuid[]) AND deleted_at IS NULL ORDER BY id`,
      [part_ids],
    );
    for (const { id } of live.rows) await removeRecord(tx, table, id);
  }
  for (const id of part_ids) await removeRecord(tx, "part", id);
  return { result: "undone", part_ids };
}
