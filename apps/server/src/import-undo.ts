import { createHash } from "node:crypto";
import { type ActorTx, removeRecord, updateRecord } from "@hum/db";
import { recordText } from "@hum/i18n/session";
import {
  type ImportBatchName,
  type ImportDependentKind,
  type ImportDependents,
  type ImportKeptReason,
  type ImportKind,
  type ImportUndo,
  importDependentKinds,
  MAX_IMPORT_DEPENDENTS,
} from "@hum/session";
import type { Pool, PoolClient } from "pg";
import {
  inspectPeople,
  type PersonUndo,
  writePeopleUndo,
} from "./import-person-store.ts";
import { pmImportDependents, undoPmImport } from "./import-pm-writes.ts";
import { stockLedger } from "./stock-ledger.ts";
import { lockAssets } from "./sync/shared.ts";

type Db = Pool | PoolClient;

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
}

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
 * What the batch created, but for people, who `inspectPeople` finds. A kind
 * that a later import brings in (work orders, PMs) adds its table here, then
 * its links and what an undo has to keep of it in `keptOf`.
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

/** The Retired assets, and what of the same batch each one sits under. */
function keptOf(
  created: ReadonlyMap<string, Created>,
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
  return kept;
}

const removalOrder: readonly ImportKind[] = [
  "pm",
  "meter",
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

// Records the same undo removes. A Cancelled order always stays, so it counts.
const PM_STAYS = "x.id::text <> ALL ($3::text[])";
const orderStays = (row: string) =>
  `(${row}.id::text <> ALL ($3::text[]) OR ${row}.status = 'cancelled')`;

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
      code: "x.code",
      name: "x.name",
      kept: "k.reason",
      where: "x.id::text <> ALL ($2::text[])",
    },
  ],
  location: [
    {
      from: "location x LEFT JOIN import_batch_kept k ON k.record_id=x.id AND x.undone_at IS NOT NULL",
      kept: "k.reason",
      links: "x.parent_id",
      code: "x.code",
      name: "x.name",
      key: "x.name_message_key",
      where: "x.id::text <> ALL ($2::text[])",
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
      links: "x.confirmed_for::text, x.confirmed_by",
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
  asset_downtime: [
    { from: "asset_downtime x JOIN asset a ON a.id = x.asset_id", ...ON_ASSET },
  ],
  comment: [
    { from: "comment x JOIN asset a ON a.id = x.asset_id", ...ON_ASSET },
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
};

/** Rows never taken away, so they have no `deleted_at`. */
const ADD_ONLY: readonly ImportDependentKind[] = ["comment"];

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
        where = "true",
      }) =>
        `SELECT '${kind}' AS kind, ${id}::text AS id, ${code} AS code,
                ${name} AS name, ${key} AS key, ${kept} AS kept,
                link::text AS link, x.sync_seq AS seq
         FROM ${from} CROSS JOIN LATERAL unnest(ARRAY[${links}]) link
         WHERE x.site_id = $1 AND link::text = ANY ($2::text[])
           ${ADD_ONLY.includes(kind) ? "" : "AND x.deleted_at IS NULL"}
           AND ${where}`,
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
): Promise<ImportDependents[]> {
  const linked = await db.query<DependentRow>(
    `${DEPENDENTS_SQL} ORDER BY seq, id`,
    [
      siteId,
      [...ids, ...people.map(({ id }) => id)],
      removing.map(({ id }) => id),
      batchId,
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
  return importDependentKinds.flatMap((kind) => {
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
 * What undoing a batch would do now, and changes nothing. A record made
 * since that names anything the batch created stops it, a kept record too:
 * its page and every phone would lose what it points at. One that refreshed
 * anything can't be undone until #1506 puts those records back with it:
 * `import_batch_refresh` keeps what they were.
 */
export async function planUndo(
  db: Db,
  siteId: string,
  batchId: string,
  removing: readonly RemovedRecord[] = [],
): Promise<UndoPlan | null> {
  const found = await db.query<{ kind: ImportKind; undone: boolean }>(
    `SELECT kind, undone_at IS NOT NULL AS undone FROM import_batch
     WHERE id = $1 AND site_id = $2`,
    [batchId, siteId],
  );
  const batch = found.rows[0];
  if (!batch) return null;
  const people = await inspectPeople(
    db,
    siteId,
    batchId,
    removing.filter((r) => r.table === "work_order").map((r) => r.id),
  );
  const nothing = { remove: [], keep: new Map(), created: new Map(), people };
  if (batch.undone) return { undo: { state: "undone" }, ...nothing };
  const first = await newestBatch(db, siteId);
  if (first && first.id !== batchId)
    return { undo: { state: "later", first }, ...nothing };

  const refreshed = await db.query(
    "SELECT 1 FROM import_batch_refresh WHERE batch_id = $1 LIMIT 1",
    [batchId],
  );
  if (refreshed.rows.length > 0)
    return { undo: { state: "unavailable" }, ...nothing };

  if (removing.length > 0) await checkRemoved(db, siteId, batchId, removing);
  const created = new Map(
    (await createdBy(db, batchId)).map((r) => [r.id, r] as const),
  );
  const dependents = await dependentsOn(
    db,
    siteId,
    batchId,
    [...created.keys()],
    people.blocked,
    removing,
  );
  if (dependents.length > 0)
    return { undo: { state: "blocked", dependents }, ...nothing };
  const keep = keptOf(created);
  const remove = childrenFirst(created).filter(({ id }) => !keep.has(id));
  const kept = { retired: 0, linked: 0, invited: people.keep.length };
  for (const reason of keep.values()) kept[reason]++;
  const kinds = new Set<ImportKind>([
    ...[...created.values()].map((x) => x.kind),
    ...(people.remove.length + people.keep.length > 0
      ? (["person"] as const)
      : []),
  ]);
  return {
    created,
    people,
    undo: {
      state: "ready",
      ...([...kinds].some((kind) => kind !== batch.kind)
        ? {
            by_kind: {
              ...countKinds(remove),
              person: people.remove.length,
              kept_locations: [...keep.keys()].filter(
                (id) => created.get(id)?.kind === "location",
              ).length,
            },
          }
        : {}),
      digest: createHash("sha256")
        .update(
          JSON.stringify([batchId, [...created.values()], [...keep], people]),
        )
        .digest("hex"),
      removed: remove.length + people.remove.length,
      kept,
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
 * Holds everything the batch created until the undo ends. A write that
 * names one of them waits for that, then `hum_undone_link` refuses it; one
 * already under way finishes first, and the plan read after this sees it.
 * Each table's locks are taken in the order its other writers take them.
 */
export async function lockCreated(
  tx: ActorTx,
  siteId: string,
  batchId: string,
  removing: readonly RemovedRecord[] = [],
): Promise<void> {
  const rows = (table: ImportKind, strength: string) =>
    tx.client.query(
      `SELECT 1 FROM ${table} WHERE id IN (
         SELECT record_id FROM import_batch_row WHERE batch_id = $1 AND result = 'new')
       ORDER BY id FOR ${strength}`,
      [batchId],
    );
  const made = await tx.client.query<{ kind: ImportKind }>(
    `SELECT DISTINCT coalesce(r.kind, b.kind) AS kind
     FROM import_batch_row r JOIN import_batch b ON b.id = r.batch_id
     WHERE b.id = $1 AND r.result = 'new'`,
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
       WHERE id = ANY ($1::uuid[]) AND site_id = $2 ORDER BY id FOR UPDATE`,
      [removing.filter((r) => r.table === table).map((r) => r.id), siteId],
    );
  await tx.client.query(
    `SELECT 1 FROM document
     WHERE pm_id = ANY ($1::uuid[]) AND site_id = $2 ORDER BY id FOR UPDATE`,
    [removing.filter((r) => r.table === "pm").map((r) => r.id), siteId],
  );
  await rows("asset", "UPDATE");
  // i18n-ignore: SQL lock
  await rows("location", "NO KEY UPDATE");
  if (others)
    await tx.client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('location:' || $1::text, 0))",
      [siteId],
    );
  await rows("location", "UPDATE");
  if (!parts) return;
  await rows("part", "UPDATE");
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
      dependents: await dependentsOn(tx.client, siteId, batchId, [], [], []),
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

/**
 * Takes the batch back out as planned, and keeps its report. `removeOthers`
 * removes the records a plan was told of, and must leave nothing that still
 * uses what the batch made.
 */
export async function writeUndo(
  tx: ActorTx,
  siteId: string,
  batchId: string,
  { remove, keep, created, people }: UndoPlan,
  removeOthers?: () => Promise<void>,
): Promise<void> {
  if (removeOthers) {
    await removeOthers();
    const ids = [...created.keys()];
    const { blocked } = await inspectPeople(tx.client, siteId, batchId);
    const dependents = await dependentsOn(
      tx.client,
      siteId,
      batchId,
      ids,
      blocked,
      [],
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
  // PMs and meters went with `removeOthers`.
  for (const { id, kind } of remove)
    if (kind !== "pm" && kind !== "meter") await removeRecord(tx, kind, id);
  for (const id of keep.keys()) {
    const record = created.get(id);
    if (!record) throw new Error(`missing kept record ${id}`);
    await updateRecord(tx, record.kind, id, { undone_at: batch.at });
  }
  const invited = await writePeopleUndo(tx, siteId, batchId, people);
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
      ]),
    ],
  );
  await updateRecord(tx, "import_batch", batchId, {
    undone_at: batch.at,
    undone_by: tx.actor,
  });
}
