import { createHash } from "node:crypto";
import { type ActorTx, removeRecord, updateRecord } from "@hum/db";
import { recordText } from "@hum/i18n/session";
import {
  type ImportBatchName,
  type ImportDependentKind,
  type ImportDependents,
  type ImportKeptReason,
  type ImportKind,
  type ImportLeftAlone,
  type ImportUndo,
  importDependentKinds,
  importKinds,
  MAX_IMPORT_DEPENDENTS,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import { editsSince } from "./import-history.ts";
import {
  inspectPeople,
  type PersonUndo,
  type StayingWork,
  writePeopleUndo,
} from "./import-person-store.ts";
import { pmImportDependents, undoPmImport } from "./import-pm-writes.ts";
import {
  type PlacedRecord,
  planRefreshUndo,
  type RefreshBefore,
  type RefreshUndoPlan,
} from "./import-refresh-undo.ts";
import {
  hideOrdersAgain,
  importedOrders,
  type KeptRecord,
  plannedOrderUndo,
  type WorkOrderDependents,
  waitingEdits,
} from "./import-work-order-undo.ts";
import { refreshImportedPm } from "./pms.ts";
import { stockLedger } from "./stock-ledger.ts";
import { lockAssets } from "./sync/shared.ts";

type Db = Pool | PoolClient;

/** The column that holds each link an import can write. */
export const columnOf = {
  parent: "parent_id",
  location: "location_id",
} as const;
export const isLink = (field: string): field is keyof typeof columnOf =>
  field in columnOf;

/**
 * Whether batch `b` was in Hum before its last restore. A new install identity
 * marks one, for a database backup too. The receipt of a restored export also
 * covers a source clock that ran ahead of this one.
 */
export const RESTORED_BATCH = `(
  b.sync_seq <= (SELECT base_seq FROM sync_epoch)
  OR EXISTS (
    SELECT FROM restore_completion r
    WHERE b.created_at <= r.undo_cutoff OR b.sync_seq <= r.restored_sync_seq
  )
)`;

/** One record a batch created and still has at the site. */
interface Created {
  kind: ImportKind;
  location_id: string | null;
  id: string;
  parent_id: string | null;
  retired: boolean;
}

/**
 * A record outside the import's own rows that the same undo removes, so its
 * links to them don't count. Its kind's writer removes it.
 */
export interface RemovedRecord {
  table: "pm" | "work_order" | "meter";
  id: string;
}

/** Thrown so the caller's whole transaction rolls back. */
export class UndoRefused extends Error {
  readonly refusal:
    | { code: "not_from_batch"; records: RemovedRecord[] }
    /** The other records went, and something still uses what the batch made. */
    | { code: "still_used"; dependents: ImportDependents[] };
  constructor(refusal: UndoRefused["refusal"]) {
    super(`import undo refused: ${refusal.code}`);
    this.refusal = refusal;
  }
}

export interface UndoPlan {
  undo: ImportUndo;
  /** To soft-delete, each record before the one it goes under. */
  remove: Created[];
  created: Map<string, Created>;
  /** To mark and keep, with why. */
  keep: Map<string, ImportKeptReason>;
  /** The people it brought in: who goes, and who was invited since and stays. */
  people: PersonUndo;
  /** All batch links stay exempt on recheck, even files already archived. */
  linkedDocuments: string[];
  documents: string[];
  /** The default PMs its new assets got with their type, which nobody has touched. */
  defaultPms: string[];
  /** What becomes of the records the batch refreshed. */
  refresh: Refresh;
  /** The work orders it brought in, as the database decides: which go, and which stay with what they lead to. */
  orders: OrderUndo | null;
}

type Refresh = Omit<RefreshUndoPlan, "inTheWay">;

const noRefresh = (): Refresh => ({
  restore: [],
  edited: [],
  placed: new Map(),
});

/** A live record of the site, with what names it to a person. */
interface SitePlaced extends PlacedRecord {
  version: number;
  code: string;
  name: string;
  key: string | null;
}

export interface OrderUndo {
  removed: string[];
  kept: KeptRecord[];
}

const keptIds = (orders: OrderUndo | null, kind: KeptRecord["kind"]) =>
  (orders?.kept ?? []).flatMap((k) => (k.kind === kind ? [k.id] : []));

/** What stays for the import's own Cancelled orders, so its links to them don't count. */
interface Staying extends StayingWork {
  records: readonly string[];
}

const stayingFor = (orders: OrderUndo | null): Staying => ({
  orders: keptIds(orders, "work_order"),
  people: keptIds(orders, "person"),
  records: (orders?.kept ?? []).map(({ id }) => id),
});

/** The newest import still in Hum at the site: the only one that can be undone. */
export async function newestBatch(
  db: Db,
  siteId: string,
): Promise<ImportBatchName | null> {
  const { rows } = await db.query<ImportBatchName>(
    `SELECT id, number FROM import_batch
     WHERE site_id = $1 AND undone_at IS NULL ORDER BY number DESC LIMIT 1`,
    [siteId],
  );
  return rows[0] ?? null;
}

/**
 * What the batch created, but for people, who `inspectPeople` finds, and work
 * orders, which `plannedOrderUndo` does. A kind that a later import brings in
 * (PMs) adds its table here, then its links and what an undo has to keep of it
 * in `keptOf`.
 */
async function createdBy(db: Db, batchId: string): Promise<Created[]> {
  const { rows } = await db.query<Created>(
    `SELECT coalesce(r.kind,b.kind) AS kind,r.record_id AS id,
    coalesce(a.parent_id,l.parent_id) AS parent_id, a.location_id, coalesce(a.state='retired',false) AS retired
 FROM import_batch_row r JOIN import_batch b ON b.id=r.batch_id
 LEFT JOIN asset a ON coalesce(r.kind,b.kind)='asset' AND a.id=r.record_id AND a.deleted_at IS NULL
 LEFT JOIN location l ON coalesce(r.kind,b.kind)='location' AND l.id=r.record_id AND l.deleted_at IS NULL
 LEFT JOIN part p ON coalesce(r.kind,b.kind)='part' AND p.id=r.record_id AND p.deleted_at IS NULL
 LEFT JOIN meter m ON coalesce(r.kind,b.kind)='meter' AND m.id=r.record_id AND m.deleted_at IS NULL
 LEFT JOIN pm ON coalesce(r.kind,b.kind)='pm' AND pm.id=r.record_id AND pm.deleted_at IS NULL
 WHERE r.batch_id=$1 AND r.result='new' AND coalesce(a.id,l.id,p.id,m.id,pm.id) IS NOT NULL
 ORDER BY r.position`,
    [batchId],
  );
  return rows;
}

interface ImportedDocument extends DependentRow {
  touched: boolean;
  archived: boolean;
}

/**
 * The photos and documents the batch attached that hold nothing of anyone
 * else's: no later version, note or setting. They go with their records. Any
 * other one stops the undo, like a document added since.
 */
async function documentsOf(
  db: Db,
  batchId: string,
): Promise<ImportedDocument[]> {
  const { rows } = await db.query<ImportedDocument>(
    `SELECT 'document' AS kind, d.id, d.title AS name, d.title_message_key AS key,
            NULL AS code, NULL AS kept, coalesce(d.asset_id,d.location_id)::text AS link,
            d.archived_at IS NOT NULL AS archived,
            ((d.archived_at IS NULL AND d.version <> 1)
             OR EXISTS (SELECT 1 FROM document_version v
               WHERE v.document_id = d.id AND v.id <> original.id)
             OR EXISTS (SELECT 1 FROM document_note n WHERE n.document_id = d.id)
             OR EXISTS (SELECT 1 FROM asset a JOIN import_batch_refresh r
               ON r.record_id=a.id AND r.batch_id=b.id
               WHERE a.id=d.asset_id AND a.main_photo->>'kind'='document_version'
                 AND a.main_photo->>'id'=original.id::text)) AS touched
     FROM import_batch b
     CROSS JOIN LATERAL jsonb_array_elements(b.attachments -> 'links') link
     JOIN document d ON d.id = (link ->> 'document')::uuid
     JOIN document_version original ON original.document_id=d.id
       AND original.id=(link ->> 'version')::uuid
     WHERE b.id = $1 AND d.site_id=b.site_id
     ORDER BY d.id`,
    [batchId],
  );
  return rows;
}

/**
 * The PMs and meters the batch brought in, which its undo removes through
 * their own writer (`removeUpkeep`). Every other undo step is told of them.
 */
export async function upkeepOf(
  db: Db,
  batchId: string,
): Promise<RemovedRecord[]> {
  return (await createdBy(db, batchId)).flatMap(({ kind, id }) =>
    kind === "pm" || kind === "meter" ? [{ table: kind, id }] : [],
  );
}

/**
 * The default PMs the batch's new assets got from their type as they came in
 * and nobody has changed, switched on or added to since. Hum made them for the
 * import, so they go with it. Any other PM on those assets stops the undo.
 */
async function defaultPmsOf(
  db: Db,
  batchId: string,
  lock = false,
): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `SELECT x.id FROM pm x
     JOIN import_batch_row r ON r.record_id = x.asset_id AND r.batch_id = $1
       AND r.result = 'new'
     JOIN audit_entry e ON e.table_name = 'pm' AND e.record_id = x.id
       AND e.action = 'create' AND e.sync_txid = (SELECT a.sync_txid FROM audit_entry a
         WHERE a.table_name = 'asset' AND a.record_id = x.asset_id
           AND a.action = 'create' AND a.source = 'import')
     WHERE x.deleted_at IS NULL AND x.copied_from_type_id IS NOT NULL
       AND x.not_switched_on_yet AND x.version = 1
       AND NOT EXISTS (SELECT 1 FROM document d WHERE d.pm_id = x.id)
       AND NOT EXISTS (SELECT 1 FROM pm_procedure p WHERE p.pm_id = x.id)
       AND NOT EXISTS (SELECT 1 FROM work_order w WHERE w.pm_id = x.id)
     ORDER BY x.id ${lock ? "FOR UPDATE OF x" : ""}`,
    [batchId],
  );
  return rows.map(({ id }) => id);
}

/** The Retired assets, and what of the same batch each one or a Cancelled order leads to. */
function keptOf(
  created: ReadonlyMap<string, Created>,
  orders: OrderUndo | null,
): Map<string, ImportKeptReason> {
  const kept = new Map<string, ImportKeptReason>();
  for (const { id, retired } of created.values())
    if (retired) kept.set(id, "retired");
  for (const id of kept.keys()) {
    const record = created.get(id);
    for (const parent of [record?.parent_id, record?.location_id])
      if (parent && created.has(parent) && !kept.has(parent))
        kept.set(parent, "linked");
  }
  for (const { id } of orders?.kept ?? [])
    if (created.has(id) && !kept.has(id)) kept.set(id, "linked");
  return kept;
}

const removalOrder: readonly ImportKind[] = [
  "pm",
  "meter",
  "work_order",
  "part",
  "asset",
  "location",
  "person",
];

function childrenFirst(created: ReadonlyMap<string, Created>): Created[] {
  const depthOf = (id: string) => {
    let depth = 0;
    let above = created.get(id)?.parent_id;
    while (above && created.has(above)) {
      depth++;
      above = created.get(above)?.parent_id;
    }
    return depth;
  };
  return [...created.values()]
    .map((record) => ({ record, depth: depthOf(record.id) }))
    .sort(
      (a, b) =>
        removalOrder.indexOf(a.record.kind) -
          removalOrder.indexOf(b.record.kind) || b.depth - a.depth,
    )
    .map(({ record }) => record);
}

/** A record made at the site that names what an import can create: SQL on row `x`. */
interface Dependent {
  from: string;
  links: string;
  code: string;
  name: string;
  /** The record it is counted as, when not `x` itself. */
  id?: string;
  key?: string;
  /** Why an undone import kept it, hidden. */
  kept?: string;
  /** Rows never taken away, so they have no `deleted_at`. */
  addOnly?: true;
  /** A refreshed one is judged where the undo puts it back, given in `$5`. */
  moves?: true;
  where?: string;
}

const ON_ASSET = {
  links: "x.asset_id",
  code: "a.code",
  name: "a.name",
} as const;

const OF_PART = { code: "p.code", name: "p.name" } as const;
const onPart = (table: string): Dependent => ({
  from: `${table} x JOIN part p ON p.id = x.part_id`,
  links: "x.part_id",
  ...OF_PART,
});
/** A work order's stock in one bin, counted as the order. */
const orderBin = (table: string): Dependent => ({
  from: `${table} x JOIN part_bin b ON b.id = x.part_bin_id
      JOIN work_order w ON w.id = x.work_order_id`,
  links: "b.part_id",
  id: "w.id",
  code: "w.code",
  name: "w.title",
});

// Records the same undo removes. A Cancelled order always stays, so it counts,
// but where the undo keeps what it leads to as well ($8 and $9, below).
const PM_STAYS = "x.id::text <> ALL ($3::text[])";
const orderStays = (row: string) =>
  `(${row}.id::text <> ALL ($3::text[]) OR ${row}.status = 'cancelled')`;
/** An order an earlier undo kept, which this import left hidden, was there before it too. */
const stillHidden = (id: string) =>
  `EXISTS (SELECT 1 FROM work_order h WHERE h.id = ${id} AND h.undone_at IS NOT NULL)`;
/** One still hidden was at what the undo hides again before the import, not since. */
const MADE_SINCE = `x.id::text <> ALL ($2::text[])
  AND (x.undone_at IS NULL OR link::text <> ALL ($6::text[]))`;

/**
 * Every link to an imported record that a later one can hold. An asset's
 * move history isn't one: it still names a removed place, as `asset_event`
 * rows never change and the place keeps its row. Nor is an asset type's
 * parts list: it holds shared parts only, and an import makes a site's own.
 */
// i18n-ignore: SQL
const DEPENDENTS: Record<ImportDependentKind, readonly Dependent[]> = {
  asset: [
    {
      from: `asset x LEFT JOIN (
          SELECT DISTINCT ON (record_id) record_id, reason
          FROM import_batch_kept WHERE site_id = $1
          ORDER BY record_id, sync_seq DESC
        ) k ON k.record_id = x.id AND x.undone_at IS NOT NULL`,
      links: "x.location_id, x.parent_id",
      moves: true,
      code: "x.code",
      name: "x.name",
      kept: "k.reason",
      where: MADE_SINCE,
    },
  ],
  location: [
    {
      from: "location x LEFT JOIN import_batch_kept k ON k.record_id=x.id AND x.undone_at IS NOT NULL",
      kept: "k.reason",
      links: "x.parent_id",
      moves: true,
      code: "x.code",
      name: "x.name",
      key: "x.name_message_key",
      where: MADE_SINCE,
    },
  ],
  work_order: [
    {
      from: "work_order x",
      links: "x.asset_id, x.location_id",
      code: "x.code",
      name: "x.title",
      where: orderStays("x"),
    },
    {
      from: "work_order x CROSS JOIN LATERAL jsonb_array_elements(x.planned_parts || x.pm_unplaced_parts) planned",
      links: "planned ->> 'part_id'",
      code: "x.code",
      name: "x.title",
      where: orderStays("x"),
    },
    orderBin("work_order_part_reservation"),
    orderBin("work_order_part_pick"),
    orderBin("work_order_bin_count_assignment"),
    {
      from: "work_order_checkpoint x JOIN work_order w ON w.id = x.work_order_id",
      links: "x.asset_id",
      id: "w.id",
      code: "w.code",
      name: "w.title",
      where: orderStays("w"),
    },
    {
      from: `work_order x CROSS JOIN LATERAL jsonb_array_elements_text(
          x.assignee_ids || to_jsonb(ARRAY_REMOVE(ARRAY[x.lead_id::text], NULL))) who`,
      links: "who",
      code: "x.code",
      name: "x.title",
      where: orderStays("x"),
    },
    {
      from: "work_order_time x JOIN work_order w ON w.id = x.work_order_id",
      links: "x.person_id",
      id: "w.id",
      code: "w.code",
      name: "w.title",
    },
    {
      from: "work_order_closeout x JOIN work_order w ON w.id = x.id",
      links:
        "x.confirmed_for::text, x.confirmed_by, x.component ->> 'asset_id'",
      id: "w.id",
      code: "w.code",
      name: "w.title",
    },
  ],
  pm: [
    {
      from: "pm x",
      links: "x.asset_id, x.location_id",
      code: "x.code",
      name: "x.title",
      where: PM_STAYS,
    },
    {
      from: "pm x CROSS JOIN LATERAL jsonb_array_elements(x.parts) planned",
      links: "planned ->> 'part_id'",
      code: "x.code",
      name: "x.title",
      where: PM_STAYS,
    },
    {
      from: "pm x CROSS JOIN LATERAL jsonb_array_elements(x.checkpoints) stop",
      links: "stop ->> 'asset_id'",
      code: "x.code",
      name: "x.title",
      where: `x.kind = 'route' AND ${PM_STAYS}`,
    },
  ],
  request: [
    {
      from: "request x",
      links: "x.asset_id, x.location_id",
      code: "NULL",
      name: "x.description",
    },
  ],
  equipment_flag: [
    {
      from: "equipment_flag x",
      links: "x.asset_id, x.near_asset_id, x.location_id",
      code: "NULL",
      name: "x.name",
    },
  ],
  document: [
    {
      from: "document x",
      links: "x.asset_id, x.location_id, x.part_id",
      code: "NULL",
      name: "x.title",
      key: "x.title_message_key",
      // A later refresh already undone left only its archived file history.
      // Ordinary documents, even archived ones, keep their usual protection.
      where: `x.id <> ALL ($7::uuid[]) AND (x.archived_at IS NULL OR NOT EXISTS (
        SELECT 1 FROM import_batch b
        CROSS JOIN LATERAL jsonb_array_elements(b.attachments -> 'links') f
        JOIN document_version v ON v.id=(f->>'version')::uuid
        WHERE b.site_id=$1 AND b.undone_at IS NOT NULL
          AND (f->>'document')::uuid=x.id AND v.document_id=x.id))`,
    },
  ],
  meter: [
    {
      from: "meter x",
      links: "x.asset_id",
      code: "NULL",
      name: "x.name",
      where: "x.id::text <> ALL ($3::text[])",
    },
  ],
  // One that sends from it now, or whose readings were accepted for it before.
  machine_signal: [
    {
      from: "machine_signal x",
      links: "x.asset_id",
      code: "NULL",
      name: "x.name",
    },
    {
      from: "machine_mapping x JOIN machine_signal s ON s.id = x.signal_id",
      links: "x.asset_id",
      id: "s.id",
      code: "NULL",
      name: "s.name",
      addOnly: true,
      where: `EXISTS (SELECT 1 FROM machine_event e
        WHERE e.mapping_id = x.id AND e.result = 'accepted')`,
    },
  ],
  asset_downtime: [
    // The machine, and the part of it the stop named (#1736).
    {
      from: "asset_downtime x JOIN asset a ON a.id = x.asset_id",
      ...ON_ASSET,
      links: "x.asset_id::text, x.component ->> 'asset_id'",
    },
    {
      from: "stop_observation x JOIN asset a ON a.id = x.asset_id",
      ...ON_ASSET,
      links: "x.asset_id::text, x.component ->> 'asset_id'",
    },
    // An answer a stop no longer shows can come back to it.
    {
      from: "stop_answer x JOIN asset a ON a.id = x.asset_id",
      ...ON_ASSET,
      id: "x.report_id",
      links: "x.asset_id::text, x.component ->> 'asset_id'",
      addOnly: true,
    },
  ],
  comment: [
    {
      from: "comment x JOIN asset a ON a.id = x.asset_id",
      ...ON_ASSET,
      addOnly: true,
    },
  ],
  asset_part: [
    {
      from: "asset_part x JOIN part p ON p.id = x.part_id",
      links: "x.asset_id",
      ...OF_PART,
    },
    {
      from: "asset_part x JOIN asset a ON a.id = x.asset_id",
      ...ON_ASSET,
      links: "x.part_id",
    },
  ],
  part_movement: [
    {
      from: "part_movement x JOIN part p ON p.id = x.part_id",
      links:
        "x.part_id, x.asset_id, x.location_id, x.recharged_asset_id, x.recharged_location_id",
      ...OF_PART,
    },
  ],
  // A draft or proposal that was decided made its own record, or none.
  pm_ai_draft: [
    {
      from: "pm_ai_draft x JOIN asset a ON a.id = x.asset_id",
      ...ON_ASSET,
      where: "x.state = 'ready'",
    },
  ],
  agent_proposal: [
    {
      from: "agent_proposal x",
      links: `x.asset_id::text, x.location_id::text, x.proposed ->> 'asset_id',
        x.proposed ->> 'location_id', x.proposed ->> 'parent_id'`,
      code: "NULL",
      name: "x.reason",
      where: "x.status = 'waiting'",
    },
  ],
  approval_rule: [
    {
      from: "approval_rule x",
      links: "x.asset_id, x.location_id",
      code: "NULL",
      name: "x.name",
    },
  ],
  pm_coverage_exception: [
    {
      from: "pm_coverage_exception x JOIN asset a ON a.id = x.asset_id",
      ...ON_ASSET,
    },
  ],
  part_opening_balance: [
    { ...onPart("part_opening_balance"), where: "x.batch_id <> $4" },
  ],
  part_bin: [
    {
      ...onPart("part_bin"),
      where: `NOT EXISTS (SELECT 1 FROM part_opening_balance o
        WHERE o.part_bin_id = x.id AND o.deleted_at IS NULL)`,
    },
  ],
  part_transfer: [
    onPart("part_transfer"),
    { ...onPart("part_transfer_site"), id: "x.transfer_id" },
  ],
  part_count: [
    {
      from: "part_bin_count x JOIN part_bin b ON b.id = x.part_bin_id JOIN part p ON p.id = b.part_id",
      links: "p.id",
      ...OF_PART,
    },
  ],
  part_vendor: [onPart("part_vendor")],
  part_stock_target: [onPart("part_stock_target")],
  purchase: [
    onPart("purchase_request"),
    onPart("purchase_terms"),
    {
      from: "purchase_receipt x JOIN purchase_request q ON q.id = x.request_id JOIN part p ON p.id = q.part_id",
      links: "p.id",
      ...OF_PART,
    },
  ],
  serial_spare_repair: [onPart("serial_spare_repair_cycle")],
  // Found by `inspectPeople`, which sees every site and names none of them.
  person_use: [],
  // Only on a PM or meter, which `pmImportDependents` reads.
  meter_reading: [],
  meter_decision: [],
  pm_cycle_outcome: [],
  // Found by the database's own plan for the orders.
  work_order_use: [],
};

const DEPENDENTS_SQL = importDependentKinds
  .flatMap((kind) =>
    DEPENDENTS[kind].map(
      ({
        from,
        links,
        id = "x.id",
        code,
        name,
        key = "NULL",
        kept = "NULL",
        moves,
        addOnly,
        where = "true",
      }) =>
        `SELECT '${kind}' AS kind, ${id}::text AS id, ${code} AS code,
                ${name} AS name, ${key} AS key, ${kept} AS kept,
                link::text AS link, x.sync_seq AS seq
         FROM ${from} ${
           moves
             ? `LEFT JOIN jsonb_to_recordset($5::jsonb)
                  AS back (id uuid, location_id uuid, parent_id uuid) ON back.id = x.id
                CROSS JOIN LATERAL unnest(CASE WHEN back.id IS NULL
                  THEN ARRAY[${links}] ELSE ARRAY[back.location_id, back.parent_id] END) link`
             : `CROSS JOIN LATERAL unnest(ARRAY[${links}]) link`
         }
         WHERE x.site_id = $1 AND link::text = ANY ($2::text[])
           ${addOnly ? "" : "AND x.deleted_at IS NULL"}
           AND ${where}
           ${kind === "work_order" ? `AND NOT ((${id}::text = ANY ($8::text[]) OR ${stillHidden(id)}) AND link::text = ANY ($9::text[]))` : ""}`,
    ),
  )
  // i18n-ignore: SQL
  .join(" UNION ALL ");

interface DependentRow {
  kind: ImportDependentKind;
  id: string;
  code: string | null;
  name: string;
  key: string | null;
  kept: ImportKeptReason | null;
  link: string;
}

/** What was made since on the batch's PMs and meters, by its own name or its PM's or meter's. */
async function upkeepDependents(
  db: Db,
  siteId: string,
  batchId: string,
): Promise<DependentRow[]> {
  const found = await pmImportDependents(db, siteId, batchId);
  if (found.length === 0) return [];
  const { rows } = await db.query<DependentRow>(
    `SELECT n.kind, n.id, coalesce(w.code, p.code, o.code) AS code,
            coalesce(w.title, p.title, d.title, o.title, m.name) AS name,
            d.title_message_key AS key, NULL AS kept, n.link::text AS link
     FROM jsonb_to_recordset($1::jsonb) AS n (kind text, id uuid, link uuid)
     LEFT JOIN work_order w ON n.kind = 'work_order' AND w.id = n.id
     LEFT JOIN pm p ON n.kind = 'pm' AND p.id = n.id
     LEFT JOIN document d ON n.kind = 'document' AND d.id = n.id
     LEFT JOIN pm o ON o.id = n.link
     LEFT JOIN meter m ON m.id = n.link
     ORDER BY coalesce(w.sync_seq, p.sync_seq, d.sync_seq, 0), n.id`,
    [JSON.stringify(found.map(({ on, ...row }) => ({ ...row, link: on })))],
  );
  return rows;
}

/** What was made since on these records and people, by kind. */
async function dependentsOn(
  db: Db,
  siteId: string,
  batchId: string,
  ids: readonly string[],
  people: PersonUndo["blocked"],
  removing: readonly RemovedRecord[],
  { restore, placed }: Refresh,
  documents: readonly string[],
  staying: Staying,
): Promise<DependentRow[]> {
  const hidden = restore.flatMap((r) => (r.undone_at ? [r.id] : []));
  const linked = await db.query<DependentRow>(
    `${DEPENDENTS_SQL} ORDER BY seq, id`,
    [
      siteId,
      [...ids, ...hidden, ...people.map(({ id }) => id)],
      removing.map(({ id }) => id),
      batchId,
      JSON.stringify([...placed].map(([id, at]) => ({ id, ...at }))),
      hidden,
      documents,
      [
        ...staying.orders,
        ...restore.flatMap((r) =>
          r.kind === "work_order" && r.undone_at ? [r.id] : [],
        ),
      ],
      // What the undo hides again keeps its row, as what it keeps does.
      [...staying.records, ...hidden],
    ],
  );
  const rows = [
    ...linked.rows,
    ...(await upkeepDependents(db, siteId, batchId)),
  ];
  const named = new Set(linked.rows.map((r) => r.link));
  for (const { id, name } of people)
    if (!named.has(id))
      rows.push({
        kind: "person_use",
        id,
        name,
        link: id,
        code: null,
        key: null,
        kept: null,
      });
  return rows;
}

const byKind = (rows: readonly DependentRow[]): ImportDependents[] =>
  importDependentKinds.flatMap((kind) => {
    const found = rows.filter((r) => r.kind === kind);
    if (found.length === 0) return [];
    const records = new Map(
      found.map(({ id, code, name, key, kept }) => [
        id,
        { id, code, name: recordText(key, name), ...(kept && { kept }) },
      ]),
    );
    return {
      kind,
      count: records.size,
      on: new Set(found.map((r) => r.link)).size,
      records: [...records.values()].slice(0, MAX_IMPORT_DEPENDENTS),
    };
  });

/** The records the batch refreshed, as they were, and whether anyone changed them since. */
async function refreshedBy(db: Db, batchId: string): Promise<RefreshBefore[]> {
  // Read as text: a Date would lose the microseconds.
  const { rows } = await db.query<Omit<RefreshBefore, "edited">>(
    `SELECT kind, record_id AS id, before AS values, undone_at::text AS undone_at
     FROM import_batch_refresh WHERE batch_id = $1 ORDER BY record_id`,
    [batchId],
  );
  const edited = new Set<string>();
  for (const kind of importKinds) {
    const ids = rows.flatMap((r) => (r.kind === kind ? [r.id] : []));
    for (const id of (await editsSince(db, kind, ids)).keys()) edited.add(id);
  }
  return rows.map((r) => ({ ...r, edited: edited.has(r.id) }));
}

async function sitePlaced(
  db: Db,
  siteId: string,
  before: RefreshBefore[],
): Promise<SitePlaced[]> {
  const { rows } = await db.query<SitePlaced>(
    `SELECT 'asset' AS kind, id, parent_id, location_id, state = 'retired' AS retired,
            undone_at IS NOT NULL AS undone, version, code, name, NULL AS key
     FROM asset WHERE site_id = $1 AND deleted_at IS NULL
     UNION ALL
     SELECT 'location', id, parent_id, NULL, false, undone_at IS NOT NULL, version,
            code, name, name_message_key
     FROM location WHERE site_id = $1 AND deleted_at IS NULL
     UNION ALL
     SELECT 'work_order', w.id, NULL, NULL, false, w.undone_at IS NOT NULL, w.version,
            w.code, w.title, NULL
     FROM work_order w
     WHERE w.id = ANY ($2::uuid[]) AND w.site_id = $1 AND w.deleted_at IS NULL
     UNION ALL
     SELECT 'part', id, NULL, NULL, false, false, version, code, name, NULL
     FROM part WHERE site_id = $1 AND deleted_at IS NULL AND id = ANY ($2::uuid[])
     UNION ALL SELECT 'meter',id,NULL,NULL,false,false,version,name,name,NULL
     FROM meter WHERE site_id=$1 AND deleted_at IS NULL AND id=ANY($2::uuid[])
     UNION ALL SELECT 'pm',id,NULL,NULL,false,false,version,code,title,NULL
     FROM pm WHERE site_id=$1 AND deleted_at IS NULL AND id=ANY($2::uuid[])`,
    [siteId, before.map((r) => r.id)],
  );
  return rows;
}

/** The import's work orders that something was recorded on since. */
async function usedOrders(
  db: Db,
  dependents: readonly WorkOrderDependents[],
): Promise<ImportDependents[]> {
  const ids = [...new Set(dependents.map((d) => d.work_order_id))];
  if (ids.length === 0) return [];
  const { rows } = await db.query<ImportDependents["records"][number]>(
    `SELECT id, code, title AS name FROM work_order
     WHERE id = ANY ($1::uuid[]) ORDER BY sync_seq, id LIMIT $2`,
    [ids, MAX_IMPORT_DEPENDENTS],
  );
  return [
    {
      kind: "work_order_use",
      count: ids.length,
      on: ids.length,
      records: rows,
    },
  ];
}

/**
 * Refuses a listed record the batch didn't create. It believes the audit
 * trail: the database stamps each entry's source, and only a `create` entry
 * means the batch made the record rather than refreshed it.
 */
async function checkRemoved(
  db: Db,
  siteId: string,
  batchId: string,
  removing: readonly RemovedRecord[],
): Promise<void> {
  const { rows } = await db.query<RemovedRecord>(
    `SELECT DISTINCT n."table", n.id
     FROM unnest($1::text[], $2::uuid[]) n ("table", id)
     WHERE NOT EXISTS (SELECT 1 FROM audit_entry e
       WHERE e.table_name = n."table" AND e.record_id = n.id AND e.site_id = $3
         AND e.action = 'create' AND e.source = 'import' AND e.source_id = $4)
     ORDER BY 1, 2`,
    [
      removing.map(({ table }) => table),
      removing.map(({ id }) => id),
      siteId,
      batchId,
    ],
  );
  if (rows.length > 0)
    throw new UndoRefused({ code: "not_from_batch", records: rows });
}

function countKinds(records: readonly Created[]) {
  const counts: Record<"location" | "asset" | "part", number> &
    Partial<Record<ImportKind, number>> = { location: 0, asset: 0, part: 0 };
  for (const { kind } of records) counts[kind] = (counts[kind] ?? 0) + 1;
  return counts;
}

/**
 * What undoing a batch would do now, and changes nothing. What it refreshed
 * goes back to what it was, unless someone changed it since. A record made
 * since that names anything the batch created, or anything the undo hides
 * again, stops it, a kept record too: its page and every phone would lose
 * what it points at. So does one that stands where a refreshed record can't
 * go back to its place.
 * The batch's own work orders are found here and join those in `removing`.
 */
export async function planUndo(
  db: Db,
  siteId: string,
  batchId: string,
  others: readonly RemovedRecord[] = [],
): Promise<UndoPlan | null> {
  const found = await db.query<{
    kind: ImportKind;
    undone: boolean;
    restored: boolean;
  }>(
    `SELECT kind, undone_at IS NOT NULL AS undone, ${RESTORED_BATCH} AS restored
     FROM import_batch b WHERE id = $1 AND site_id = $2`,
    [batchId, siteId],
  );
  const batch = found.rows[0];
  if (!batch) return null;
  const made = await importedOrders(db, batchId);
  const work = made.length ? await plannedOrderUndo(db, batchId) : null;
  const orders =
    work?.result === "clear"
      ? { removed: work.removed, kept: work.kept }
      : null;
  const removing: readonly RemovedRecord[] = [
    ...others,
    ...(orders?.removed ?? (work ? made : [])).map((id) => ({
      table: "work_order" as const,
      id,
    })),
  ];
  const staying = stayingFor(orders);
  const people = await inspectPeople(
    db,
    siteId,
    batchId,
    removing.filter((r) => r.table === "work_order").map((r) => r.id),
    staying,
  );
  const nothing = {
    remove: [],
    keep: new Map(),
    created: new Map(),
    people,
    refresh: noRefresh(),
    documents: [],
    linkedDocuments: [],
    orders,
    defaultPms: [],
  };
  if (batch.undone) return { undo: { state: "undone" }, ...nothing };
  if (batch.restored)
    return { undo: { state: "unavailable", before_restore: true }, ...nothing };
  const first = await newestBatch(db, siteId);
  if (first && first.id !== batchId)
    return { undo: { state: "later", first }, ...nothing };

  const rows = await createdBy(db, batchId);
  const before = await refreshedBy(db, batchId);
  const live = new Map<string, SitePlaced>();
  let refresh = noRefresh();
  let inTheWay: DependentRow[] = [];
  if (before.length > 0) {
    for (const record of await sitePlaced(db, siteId, before))
      live.set(record.id, record);
    const planned = planRefreshUndo(
      before,
      [...live.values()],
      new Set(rows.map((r) => r.id)),
    );
    if (!planned) return { undo: { state: "unavailable" }, ...nothing };
    refresh = planned;
    inTheWay = planned.inTheWay.flatMap(({ id, link }) => {
      const record = live.get(id);
      return record && (record.kind === "asset" || record.kind === "location")
        ? [{ ...record, kind: record.kind, kept: null, link }]
        : [];
    });
  }
  const { restore, edited, placed } = refresh;

  if (removing.length > 0) await checkRemoved(db, siteId, batchId, removing);
  const created = new Map(
    rows.map((r) => [r.id, { ...r, ...placed.get(r.id) }] as const),
  );
  const attached = await documentsOf(db, batchId);
  const linkedDocuments = attached.map((d) => d.id);
  const documents = attached.filter((d) => !d.archived).map((d) => d.id);
  const defaultPms = await defaultPmsOf(db, batchId);
  const placedOrMade = byKind([
    ...(await dependentsOn(
      db,
      siteId,
      batchId,
      [...created.keys()],
      people.blocked,
      [...removing, ...defaultPms.map((id) => ({ table: "pm" as const, id }))],
      refresh,
      linkedDocuments,
      staying,
    )),
    // The batch owns its links, never the other documents of a refresh.
    ...attached.filter((d) => d.touched),
    ...inTheWay,
  ]);
  const dependents = [
    ...placedOrMade,
    ...(await usedOrders(db, [
      ...(work?.result === "blocked" ? work.dependents : []),
      ...(await waitingEdits(
        db,
        restore.flatMap((r) =>
          r.kind === "work_order" && r.undone_at ? [r.id] : [],
        ),
      )),
    ])),
  ];
  if (dependents.length > 0)
    return { undo: { state: "blocked", dependents }, ...nothing };
  const keep = keptOf(created, orders);
  const remove = childrenFirst(created).filter(({ id }) => !keep.has(id));
  const kept = {
    retired: 0,
    linked: people.named?.length ?? 0,
    invited: people.keep.length,
    cancelled: staying.orders.length,
  };
  for (const reason of keep.values()) kept[reason]++;
  const kinds = new Set<ImportKind>([
    ...[...created.values()].map((x) => x.kind),
    ...(people.remove.length +
      people.keep.length +
      (people.named?.length ?? 0) >
    0
      ? (["person"] as const)
      : []),
    ...(orders ? (["work_order"] as const) : []),
  ]);
  const leftAlone = edited.flatMap((id): ImportLeftAlone[] => {
    const record = live.get(id);
    if (!record) return [];
    const { kind, code, name, key } = record;
    return [{ kind, id, code, name: recordText(key, name) }];
  });
  return {
    created,
    linkedDocuments,
    documents,
    defaultPms,
    people,
    refresh,
    orders,
    undo: {
      state: "ready",
      ...([...kinds].some((kind) => kind !== batch.kind)
        ? {
            by_kind: {
              ...countKinds(remove),
              person: people.remove.length,
              work_order: orders?.removed.length ?? 0,
              kept_locations: [...keep.keys()].filter(
                (id) => created.get(id)?.kind === "location",
              ).length,
            },
          }
        : {}),
      digest: createHash("sha256")
        .update(
          JSON.stringify([
            batchId,
            [...created.values()],
            [...keep],
            people,
            restore.map((r) => [r, live.get(r.id)?.version]),
            leftAlone,
            ...(documents.length ? [documents] : []),
            ...(orders ? [orders] : []),
            ...(defaultPms.length ? [{ defaultPms }] : []),
          ]),
        )
        .digest("hex"),
      removed:
        remove.length + people.remove.length + (orders?.removed.length ?? 0),
      ...(documents.length > 0 && { attachments: documents.length }),
      kept,
      ...(before.length > 0 && {
        refreshes: {
          restored: restore.length,
          edited: leftAlone,
        },
      }),
    },
    remove,
    keep,
  };
}

/** Whether records of this kind are, or sit under, assets or locations. */
export const needsAssets = (kind: ImportKind) =>
  kind !== "part" && kind !== "person";

/**
 * Holds the site's stock still. Asset commands take their own lock before
 * this one, so work that also touches assets or locations does too. Parts
 * alone, or with people, need only the stock, and leave assets free to change
 * meanwhile.
 */
export async function lockStock(
  tx: ActorTx,
  siteId: string,
  withAssets: boolean,
): Promise<void> {
  if (withAssets) await lockAssets(tx, siteId);
  await stockLedger(tx).lockSites([siteId]);
}

/**
 * Holds everything the batch created or refreshed until the undo ends, and
 * the places what it refreshed goes back to. A write that names one of them
 * waits for that, then `hum_undone_link` refuses it if it is gone; one already
 * under way finishes first, and the plan read after this sees it. Each
 * table's locks are taken in the order its other writers take them.
 */
export async function lockUndo(
  tx: ActorTx,
  siteId: string,
  batchId: string,
  listed: readonly RemovedRecord[] = [],
): Promise<void> {
  const imported = await importedOrders(tx.client, batchId);
  const removing: readonly RemovedRecord[] = [
    ...listed,
    ...imported.map((id) => ({ table: "work_order" as const, id })),
  ];
  const OWN = `SELECT record_id FROM import_batch_row WHERE batch_id = $1 AND result = 'new'
    UNION SELECT record_id FROM import_batch_refresh WHERE batch_id = $1`;
  const rows = (table: ImportKind, ids: string, strength: string) =>
    tx.client.query(
      `SELECT 1 FROM ${table} WHERE id IN (${ids}) ORDER BY id FOR ${strength}`,
      [batchId],
    );
  const made = await tx.client.query<{ kind: ImportKind }>(
    `SELECT DISTINCT coalesce(r.kind, b.kind) AS kind
     FROM import_batch_row r JOIN import_batch b ON b.id = r.batch_id
     WHERE b.id = $1 AND r.result IN ('new', 'refreshed')`,
    [batchId],
  );
  const kinds = made.rows.map(({ kind }) => kind);
  const parts = kinds.includes("part");
  const others = removing.length > 0 || kinds.some(needsAssets);
  if (parts || removing.length > 0) await lockStock(tx, siteId, others);
  else if (others) await lockAssets(tx, siteId);
  // Work orders, then meters, then PMs, as every PM step locks them.
  for (const table of ["work_order", "meter", "pm"] as const)
    await tx.client.query(
      `SELECT 1 FROM ${table}
       WHERE site_id = $2 AND (id = ANY ($1::uuid[])
         OR id IN (SELECT record_id FROM import_batch_refresh WHERE batch_id=$3 AND kind=$4)
         OR ($4='meter' AND id IN (
           SELECT p.meter_id FROM pm p JOIN import_batch_refresh f ON f.record_id=p.id
           WHERE f.batch_id=$3 AND f.kind='pm')))
       ORDER BY id FOR UPDATE`,
      [
        removing.filter((r) => r.table === table).map((r) => r.id),
        siteId,
        batchId,
        table,
      ],
    );
  await defaultPmsOf(tx.client, batchId, true);
  await tx.client.query(
    `SELECT 1 FROM document WHERE (pm_id = ANY ($2::uuid[]) AND site_id = $3) OR id IN (
       SELECT (link ->> 'document')::uuid FROM import_batch b
       CROSS JOIN LATERAL jsonb_array_elements(b.attachments -> 'links') link
       WHERE b.id = $1)
     ORDER BY id FOR UPDATE`,
    [
      batchId,
      removing.filter((r) => r.table === "pm").map((r) => r.id),
      siteId,
    ],
  );
  // i18n-ignore: SQL
  const parents = `${OWN} UNION SELECT (before ->> 'parent')::uuid
    FROM import_batch_refresh WHERE batch_id = $1`;
  // Both where each asset goes back to and where it leaves: its History names both.
  const places = `${parents} UNION SELECT (before ->> 'location')::uuid
    FROM import_batch_refresh WHERE batch_id = $1
    UNION SELECT a.location_id FROM import_batch_refresh f
    JOIN asset a ON a.id = f.record_id WHERE f.batch_id = $1`;
  await rows("asset", parents, "UPDATE");
  // i18n-ignore: SQL lock
  await rows("location", places, "NO KEY UPDATE");
  if (others)
    await tx.client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('location:' || $1::text, 0))",
      [siteId],
    );
  await rows("location", OWN, "UPDATE");
  if (!parts) return;
  await rows("part", OWN, "UPDATE");
  await tx.client.query(
    `SELECT 1 FROM part_bin WHERE deleted_at IS NULL AND part_id IN (
       SELECT record_id FROM import_batch_row WHERE batch_id = $1 AND result = 'new')
     ORDER BY id FOR UPDATE`,
    [batchId],
  );
}

/** Takes the batch's PMs and meters out, for `writeUndo` to call. */
export async function removeUpkeep(
  tx: ActorTx,
  siteId: string,
  batchId: string,
): Promise<void> {
  const removed = await undoPmImport(tx, siteId, batchId);
  if ("blocked" in removed)
    throw new UndoRefused({
      code: "still_used",
      dependents: byKind(
        await dependentsOn(
          tx.client,
          siteId,
          batchId,
          [],
          [],
          [],
          noRefresh(),
          [],
          stayingFor(null),
        ),
      ),
    });
}

/** The part's stock, which goes with it. What the ledger recorded keeps its rows. */
async function removeStock(
  tx: ActorTx,
  parts: readonly string[],
): Promise<void> {
  for (const table of ["part_opening_balance", "part_bin", "part_site_cost"]) {
    const { rows } = await tx.client.query<{ id: string }>(
      `SELECT id FROM ${table}
       WHERE part_id = ANY ($1::uuid[]) AND deleted_at IS NULL ORDER BY id`,
      [parts],
    );
    for (const { id } of rows) await removeRecord(tx, table, id);
  }
}

/** One move an import makes, for the asset's History tab. A place left out stays. */
export async function writeMove(
  tx: ActorTx,
  siteId: string,
  id: string,
  to: { location_id?: string | null; parent_id?: string | null },
  acting: { role: string; company: boolean },
): Promise<void> {
  if (to.location_id === undefined && to.parent_id === undefined) return;
  await tx.client.query(
    `INSERT INTO asset_event (site_id, asset_id, kind, from_state, to_state,
       from_location_id, from_parent_id, to_location_id, to_parent_id,
       role, company_role, actor_name)
     SELECT $1, a.id, 'move', a.state, a.state, a.location_id, a.parent_id,
            CASE WHEN $3 THEN $4::uuid ELSE a.location_id END,
            CASE WHEN $5 THEN $6::uuid ELSE a.parent_id END,
            $7, $8, (SELECT name FROM person WHERE id = $9::uuid)
     FROM asset a WHERE a.id = $2`,
    [
      siteId,
      id,
      to.location_id !== undefined,
      to.location_id,
      to.parent_id !== undefined,
      to.parent_id,
      acting.role,
      acting.company,
      tx.actor,
    ],
  );
}

/**
 * Takes the batch back out as planned, and keeps its report. `removeOthers`
 * removes the records a plan was told of, and must leave nothing that still
 * uses what the batch made.
 */
export async function writeUndo(
  tx: ActorTx,
  siteId: string,
  batchId: string,
  {
    remove,
    keep,
    created,
    people,
    refresh,
    documents,
    linkedDocuments,
    orders,
    defaultPms,
  }: UndoPlan,
  acting: { role: string; company: boolean },
  removeOthers?: () => Promise<void>,
  now = new Date(),
): Promise<void> {
  const staying = stayingFor(orders);
  if (defaultPms.length > 0) {
    // An undo raises no events (Event rules 5), for the rest of the transaction.
    await tx.client.query("SELECT set_config('hum.quiet', 'true', true)");
    for (const id of defaultPms) await removeRecord(tx, "pm", id);
  }
  if (removeOthers) {
    await removeOthers();
    const ids = [...created.keys()];
    const { blocked } = await inspectPeople(
      tx.client,
      siteId,
      batchId,
      [],
      staying,
    );
    const dependents = byKind(
      await dependentsOn(
        tx.client,
        siteId,
        batchId,
        ids,
        blocked,
        [],
        refresh,
        linkedDocuments,
        staying,
      ),
    );
    if (dependents.length > 0)
      throw new UndoRefused({ code: "still_used", dependents });
  }
  const { rows } = await tx.client.query<{ at: Date }>(
    "SELECT clock_timestamp() AS at FROM import_batch WHERE id = $1",
    [batchId],
  );
  const batch = rows[0];
  if (!batch) throw new Error(`import ${batchId} is gone`);
  await removeStock(
    tx,
    remove.filter((r) => r.kind === "part").map((r) => r.id),
  );
  for (const id of documents)
    await updateRecord(tx, "document", id, {
      archived_at: batch.at,
      archived_by: tx.actor,
    });
  // Before anything goes: some of these are still at a place the batch made.
  for (const { kind, id, values, undone_at } of refresh.restore) {
    if (kind === "pm") {
      await refreshImportedPm(tx, siteId, id, values, now);
      continue;
    }
    if (kind === "work_order") {
      if (!undone_at) await updateRecord(tx, kind, id, values);
      continue;
    }
    const { parent, location } = values;
    if (kind === "asset" && !undone_at)
      await writeMove(
        tx,
        siteId,
        id,
        { location_id: location, parent_id: parent },
        acting,
      );
    await updateRecord(tx, kind, id, {
      ...Object.fromEntries(
        Object.entries(values).map(([field, value]) => [
          isLink(field) ? columnOf[field] : field,
          value,
        ]),
      ),
      ...(undone_at && { undone_at }),
    });
  }
  // A kept one may go along with what was put back, out of a place that goes.
  for (const id of keep.keys()) {
    const record = created.get(id);
    if (!record) throw new Error(`missing kept record ${id}`);
    // A part has nothing to mark. It stays in use, as someone invited does.
    if (record.kind === "part") continue;
    await updateRecord(tx, record.kind, id, {
      undone_at: batch.at,
      ...(refresh.placed.has(id) && { location_id: record.location_id }),
    });
  }
  // PMs and meters went with `removeOthers`.
  for (const { id, kind } of remove)
    if (kind !== "pm" && kind !== "meter") await removeRecord(tx, kind, id);
  const invited = await writePeopleUndo(tx, siteId, batchId, people, staying);
  await tx.client.query(
    `INSERT INTO import_batch_kept (site_id, batch_id, record_id, reason)
     SELECT $1, $2, k.record_id, k.reason
     FROM jsonb_to_recordset($3::jsonb) AS k (record_id uuid, reason text)`,
    [
      siteId,
      batchId,
      JSON.stringify([
        ...[...keep].map(([record_id, reason]) => ({ record_id, reason })),
        ...invited.map(({ id }) => ({ record_id: id, reason: "invited" })),
        ...(people.named ?? []).map(({ id }) => ({
          record_id: id,
          reason: "linked",
        })),
        ...staying.orders.map((id) => ({ record_id: id, reason: "cancelled" })),
      ]),
    ],
  );
  await updateRecord(tx, "import_batch", batchId, {
    undone_at: batch.at,
    undone_by: tx.actor,
  });
  // Last: the database hides these only for a batch this transaction undid.
  await hideOrdersAgain(
    tx,
    { id: batchId, site_id: siteId },
    refresh.restore.filter((r) => r.kind === "work_order" && r.undone_at),
  );
}
