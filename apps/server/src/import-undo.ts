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

type Db = Pool | PoolClient;

// A source clock can lead this one. The package high-water mark still
// includes the batch, and every later import takes a higher sequence.
export const RESTORED_BATCH = `EXISTS (
  SELECT FROM restore_completion r
  WHERE b.created_at <= r.undo_cutoff OR b.sync_seq <= r.restored_sync_seq
)`;

/** One record a batch created and still has at the site. */
interface Created {
  id: string;
  parent_id: string | null;
  retired: boolean;
}

export interface UndoPlan {
  undo: ImportUndo;
  /** To soft-delete, each record before the one it goes under. */
  remove: string[];
  /** To mark and keep, with why. */
  keep: Map<string, ImportKeptReason>;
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
 * What the batch created. A kind that a later import brings in (work orders,
 * PMs, people, parts) adds its table here, then its links and what an undo
 * has to keep of it in `keptOf`.
 */
const CREATED = {
  location: `SELECT x.id, x.parent_id, false AS retired FROM location x`,
  asset: `SELECT x.id, x.parent_id, x.state = 'retired' AS retired FROM asset x`,
} as const satisfies Record<ImportKind, string>;

async function createdBy(
  db: Db,
  batchId: string,
  kind: ImportKind,
): Promise<Created[]> {
  const { rows } = await db.query<Created>(
    `${CREATED[kind]}
     JOIN import_batch_row r ON r.record_id = x.id AND r.result = 'new'
     WHERE r.batch_id = $1 AND x.deleted_at IS NULL ORDER BY r.position`,
    [batchId],
  );
  return rows;
}

/** The Retired assets, and what of the same batch each one sits under. */
function keptOf(
  created: ReadonlyMap<string, Created>,
): Map<string, ImportKeptReason> {
  const kept = new Map<string, ImportKeptReason>();
  for (const { id, retired } of created.values())
    if (retired) kept.set(id, "retired");
  for (const id of kept.keys()) {
    const parent = created.get(id)?.parent_id;
    if (parent && created.has(parent) && !kept.has(parent))
      kept.set(parent, "linked");
  }
  return kept;
}

function childrenFirst(created: ReadonlyMap<string, Created>): string[] {
  const depthOf = (id: string) => {
    let depth = 0;
    let above = created.get(id)?.parent_id;
    while (above && created.has(above)) {
      depth++;
      above = created.get(above)?.parent_id;
    }
    return depth;
  };
  return [...created.keys()]
    .map((id) => ({ id, depth: depthOf(id) }))
    .sort((a, b) => b.depth - a.depth)
    .map(({ id }) => id);
}

/** A record made at the site that names an asset or location: SQL on row `x`. */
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

/**
 * Every link to an asset or location that a later record can hold. An asset's
 * move history isn't one: it still names a removed place, as `asset_event`
 * rows never change and the place keeps its row.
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
      from: "location x",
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
    },
    {
      from: "work_order_checkpoint x JOIN work_order w ON w.id = x.work_order_id",
      links: "x.asset_id",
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
    },
    {
      from: "pm x CROSS JOIN LATERAL jsonb_array_elements(x.checkpoints) stop",
      links: "stop ->> 'asset_id'",
      code: "x.code",
      name: "x.title",
      where: "x.kind = 'route'",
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
      links: "x.asset_id, x.location_id",
      code: "NULL",
      name: "x.title",
      key: "x.title_message_key",
    },
  ],
  meter: [
    { from: "meter x", links: "x.asset_id", code: "NULL", name: "x.name" },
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
      code: "p.code",
      name: "p.name",
    },
  ],
  part_movement: [
    {
      from: "part_movement x JOIN part p ON p.id = x.part_id",
      links:
        "x.asset_id, x.location_id, x.recharged_asset_id, x.recharged_location_id",
      code: "p.code",
      name: "p.name",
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

/** What was made since on these records, by kind. */
async function dependentsOn(
  db: Db,
  siteId: string,
  ids: readonly string[],
): Promise<ImportDependents[]> {
  const { rows } = await db.query<{
    kind: ImportDependentKind;
    id: string;
    code: string | null;
    name: string;
    key: string | null;
    kept: ImportKeptReason | null;
    link: string;
  }>(`${DEPENDENTS_SQL} ORDER BY seq, id`, [siteId, ids]);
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
 * What undoing a batch would do now, and changes nothing. A record made
 * since that names anything the batch created stops it, a kept record too:
 * its page and every phone would lose what it points at.
 */
export async function planUndo(
  db: Db,
  siteId: string,
  batchId: string,
): Promise<UndoPlan | null> {
  const found = await db.query<{
    kind: ImportKind;
    undone: boolean;
    restored: boolean;
  }>(
    `SELECT kind, undone_at IS NOT NULL AS undone, ${RESTORED_BATCH} AS restored FROM import_batch b
     WHERE id = $1 AND site_id = $2`,
    [batchId, siteId],
  );
  const batch = found.rows[0];
  if (!batch) return null;
  const nothing = { remove: [], keep: new Map() };
  if (batch.undone) return { undo: { state: "undone" }, ...nothing };
  if (batch.restored) return { undo: { state: "restored" }, ...nothing };
  const first = await newestBatch(db, siteId);
  if (first && first.id !== batchId)
    return { undo: { state: "later", first }, ...nothing };

  const created = new Map(
    (await createdBy(db, batchId, batch.kind)).map((r) => [r.id, r] as const),
  );
  const dependents = await dependentsOn(db, siteId, [...created.keys()]);
  if (dependents.length > 0)
    return { undo: { state: "blocked", dependents }, ...nothing };
  const keep = keptOf(created);
  const remove = childrenFirst(created).filter((id) => !keep.has(id));
  const kept = { retired: 0, linked: 0 };
  for (const reason of keep.values()) kept[reason]++;
  return {
    undo: {
      state: "ready",
      digest: createHash("sha256")
        .update(JSON.stringify([batchId, remove, [...keep]]))
        .digest("hex"),
      removed: remove.length,
      kept,
    },
    remove,
    keep,
  };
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
): Promise<void> {
  const rows = (table: ImportKind, strength: string) =>
    tx.client.query(
      `SELECT 1 FROM ${table} WHERE id IN (
         SELECT record_id FROM import_batch_row WHERE batch_id = $1 AND result = 'new')
       ORDER BY id FOR ${strength}`,
      [batchId],
    );
  const tree = (table: ImportKind) =>
    tx.client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1 || ':' || $2::text, 0))",
      [table, siteId],
    );
  await tree("asset");
  await rows("asset", "UPDATE");
  // i18n-ignore: SQL lock
  await rows("location", "NO KEY UPDATE");
  await tree("location");
  await rows("location", "UPDATE");
}

/** Takes the batch back out as planned, and keeps its report. */
export async function writeUndo(
  tx: ActorTx,
  siteId: string,
  batchId: string,
  { remove, keep }: UndoPlan,
): Promise<void> {
  const { rows } = await tx.client.query<{ kind: ImportKind; at: Date }>(
    "SELECT kind, clock_timestamp() AS at FROM import_batch WHERE id = $1",
    [batchId],
  );
  const batch = rows[0];
  if (!batch) throw new Error(`import ${batchId} is gone`);
  for (const id of remove) await removeRecord(tx, batch.kind, id);
  // Only an asset can be Retired, so a batch of locations keeps nothing.
  for (const id of keep.keys())
    await updateRecord(tx, "asset", id, { undone_at: batch.at });
  await tx.client.query(
    `INSERT INTO import_batch_kept (site_id, batch_id, record_id, reason)
     SELECT $1, $2, k.record_id, k.reason
     FROM jsonb_to_recordset($3::jsonb) AS k (record_id uuid, reason text)`,
    [
      siteId,
      batchId,
      JSON.stringify(
        [...keep].map(([record_id, reason]) => ({ record_id, reason })),
      ),
    ],
  );
  await updateRecord(tx, "import_batch", batchId, {
    undone_at: batch.at,
    undone_by: tx.actor,
  });
}
