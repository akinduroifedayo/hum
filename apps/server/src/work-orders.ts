import { isDeepStrictEqual } from "node:util";
import { type ActorTx, createRecord, updateRecord, withActor } from "@hum/db";
import {
  type AssetWorkView,
  editableWorkOrderFields,
  isLocked,
  isWorkOrderRefusal,
  isWorkType,
  moveReasonProblem,
  type NewWorkOrder,
  nextStatus,
  optionalText,
  type WorkOrder,
  type WorkOrderChanges,
  type WorkOrderDetail,
  type WorkOrderError,
  type WorkOrderEvent,
  type WorkOrderMove,
  type WorkOrdersView,
  type WorkSubType,
  workOrderEventOf,
  workOrderFieldsProblem,
  workOrderMoveAction,
  workOrderOf,
  workSubTypeOf,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import {
  actAs,
  type HeldRoles,
  mayDo,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";

/**
 * Work orders (#155). The work orders API for the web, and
 * `applyWorkOrderCommand`, the one authority for every status move, which
 * sync uses too. Everyone who reads a site reads its work orders. The
 * database checks every writer again: places, sub-types, the move table
 * and the locks on Closed and Cancelled.
 */
export interface WorkOrdersService {
  list(
    personId: string,
    siteId: string,
  ): Promise<WorkOrdersView | WorkOrderError>;
  detail(
    personId: string,
    id: string,
  ): Promise<WorkOrderDetail | WorkOrderError>;
  /** `created` is false when a retried request found its own work order. */
  create(
    personId: string,
    siteId: string,
    input: WorkOrderInput,
  ): Promise<{ detail: WorkOrderDetail; created: boolean } | WorkOrderError>;
  update(
    personId: string,
    id: string,
    changes: WorkOrderChanges,
  ): Promise<WorkOrderDetail | WorkOrderError>;
  command(
    personId: string,
    id: string,
    move: WorkOrderMove,
  ): Promise<WorkOrderDetail | WorkOrderError>;
  /** The work on an asset and on its child assets. */
  forAsset(
    personId: string,
    assetId: string,
  ): Promise<AssetWorkView | WorkOrderError>;
}

/** What the web sends to make a work order. With an asset, its location is the asset's. */
export interface WorkOrderInput extends Omit<NewWorkOrder, "location_id"> {
  id?: string;
  location_id: string | null;
}

export type WorkOrderCommandError = WorkOrderError | { error: "wrong_site" };

/** A work order with the sync fields a receipt carries. */
export type WorkOrderRow = WorkOrder & {
  field_versions: Record<string, number>;
};

type Db = Pool | PoolClient;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const COLUMNS = `w.id, w.site_id, w.code, w.asset_id, w.location_id, w.title,
  w.work_type, w.sub_type_id, w.description, w.estimated_hours::float8 AS estimated_hours,
  w.status, w.status_since, w.created_by, w.created_at, w.version, w.field_versions`;

const EVENT_COLUMNS = `e.id, e.site_id, e.work_order_id, e.kind, e.from_status,
  e.to_status, e.reason, e.role, e.company_role, e.actor_name, e.made_at,
  e.made_offline, e.created_at`;

function toRow(row: Record<string, unknown>): WorkOrderRow {
  const order = workOrderOf(row);
  if (!order) throw new Error("work_order row does not read as a work order");
  return {
    ...order,
    field_versions: (row.field_versions ?? {}) as Record<string, number>,
  };
}

function toOrder({ field_versions: _, ...order }: WorkOrderRow): WorkOrder {
  return order;
}

function toEvent(row: unknown): WorkOrderEvent {
  const event = workOrderEventOf(row);
  if (!event) throw new Error("work_order_event row does not read as an event");
  return event;
}

async function readRow(db: Db, id: string): Promise<WorkOrderRow> {
  const res = await db.query(
    `SELECT ${COLUMNS} FROM work_order w WHERE w.id = $1`,
    [id],
  );
  return toRow(res.rows[0]);
}

async function readDetail(db: Db, id: string): Promise<WorkOrderDetail> {
  const events = await db.query(
    `SELECT ${EVENT_COLUMNS} FROM work_order_event e
     WHERE e.work_order_id = $1 ORDER BY e.created_at, e.id`,
    [id],
  );
  return {
    work_order: toOrder(await readRow(db, id)),
    events: events.rows.map(toEvent),
  };
}

/** The rule the database refused, when that is what `err` is. */
function refusal(err: unknown): WorkOrderError | null {
  if (!(err instanceof pg.DatabaseError) || err.code !== "P0001") return null;
  return isWorkOrderRefusal(err.message) ? { error: err.message } : null;
}

function isIdTaken(err: unknown): boolean {
  return (
    err instanceof pg.DatabaseError && err.constraint === "work_order_pkey"
  );
}

/** The person's roles at a site they may read, or null. */
async function readableSite(
  db: Db,
  personId: string,
  siteId: string,
): Promise<HeldRoles | null> {
  const res = await db.query(
    `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
    [personId, siteId],
  );
  if (res.rowCount === 0) return null;
  const held = await rolesAt(db, personId, siteId);
  return mayDo(held, "readSiteRecords") ? held : null;
}

async function setReason(tx: ActorTx, reason: string): Promise<void> {
  await tx.client.query("SELECT set_config('hum.reason', $1, true)", [reason]);
}

/**
 * The one authority for a `WorkOrderMove`, inside the caller's transaction:
 * the API's own, or a sync push's (with `siteId`, the site the phone named).
 * The work order's row lock orders moves, so a move made from a status the
 * work order has left is refused `work_order_status_changed`, and a move on
 * a Closed or Cancelled one `work_order_locked` (WO rule 21 shows it as
 * Needs review). The status event is written by the database, with the
 * reason set here. A refusal comes back before anything is written.
 */
export async function applyWorkOrderCommand(
  tx: ActorTx,
  personId: string,
  id: string,
  move: WorkOrderMove,
  siteId?: string,
  madeAt: Date | null = null,
): Promise<{ row: WorkOrderRow } | WorkOrderCommandError> {
  const found = await tx.client.query<{
    site_id: string;
    status: WorkOrder["status"];
  }>(
    `SELECT w.site_id, w.status FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = $2::uuid AND ${siteVisibleTo("$1")}
     FOR NO KEY UPDATE OF w`,
    [personId, id],
  );
  const current = found.rows[0];
  if (!current) return { error: "not_found" };
  if (siteId !== undefined && siteId !== current.site_id)
    return { error: "wrong_site" };
  const held = await rolesAt(tx.client, personId, current.site_id);
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  const action = workOrderMoveAction[move.kind];
  if (!mayDo(held, action)) return { error: "role_refused" };
  if ("reason" in move) {
    const problem = moveReasonProblem(move.reason);
    if (problem) return { error: "invalid", field: "reason", problem };
  }
  if (current.status !== move.from)
    return {
      error: isLocked(current.status)
        ? "work_order_locked"
        : "work_order_status_changed",
    };
  const step = nextStatus(move.from, move.kind);
  if (!step)
    return {
      error: isLocked(current.status)
        ? "work_order_locked"
        : "work_order_move_invalid",
    };

  await actAs(tx, held, action, { siteId: current.site_id, madeAt });
  if ("reason" in move) await setReason(tx, move.reason.trim());
  await updateRecord(tx, "work_order", id, { status: step.to });
  await setReason(tx, "");
  return { row: await readRow(tx.client, id) };
}

function fieldsOf(input: WorkOrderInput): WorkOrderChanges {
  return {
    title: input.title,
    work_type: input.work_type,
    sub_type_id: input.sub_type_id,
    description: input.description,
    estimated_hours: input.estimated_hours,
  };
}

/** The fields as stored: text trimmed, blank text as none. */
function stored(changes: WorkOrderChanges): Record<string, unknown> {
  const out: Record<string, unknown> = { ...changes };
  if (changes.title !== undefined) out.title = changes.title.trim();
  if (changes.description !== undefined)
    out.description = optionalText(changes.description);
  return out;
}

export function createWorkOrdersService({
  pool,
}: {
  pool: Pool;
}): WorkOrdersService {
  async function write<T>(
    personId: string,
    fn: (tx: ActorTx) => Promise<T>,
  ): Promise<T | WorkOrderError> {
    try {
      return await withActor(pool, personId, fn);
    } catch (err) {
      const refused = refusal(err);
      if (refused) return refused;
      throw err;
    }
  }

  /**
   * A create sent again with the same id: the work order this person made
   * at this site with these fields, as Hum holds it now, or id_taken.
   */
  async function earlierCreate(
    personId: string,
    siteId: string,
    input: WorkOrderInput,
  ): Promise<{ detail: WorkOrderDetail; created: false } | WorkOrderError> {
    const res = await pool.query<{
      after_value: Record<string, unknown>;
      created_by: string;
    }>(
      `SELECT after_value, created_by FROM audit_entry
       WHERE table_name = 'work_order' AND record_id = $1 AND action = 'create'`,
      [input.id],
    );
    const made = res.rows[0];
    const sent: Record<string, unknown> = {
      site_id: siteId,
      asset_id: input.asset_id,
      ...stored(fieldsOf(input)),
    };
    const was = (key: string) => {
      const value = made?.after_value[key] ?? null;
      return key === "estimated_hours" && value !== null
        ? Number(value)
        : value;
    };
    if (
      !made ||
      made.created_by !== personId ||
      !isDeepStrictEqual(Object.keys(sent).map(was), Object.values(sent))
    )
      return { error: "id_taken" };
    return {
      detail: await readDetail(pool, input.id as string),
      created: false,
    };
  }

  async function visibleOrder(
    personId: string,
    id: string,
  ): Promise<{ site_id: string; held: HeldRoles } | null> {
    const res = await pool.query<{ site_id: string }>(
      `SELECT w.site_id FROM work_order w JOIN site s ON s.id = w.site_id
       WHERE w.id = $2::uuid AND ${siteVisibleTo("$1")}`,
      [personId, id],
    );
    const site = res.rows[0]?.site_id;
    const held = site ? await readableSite(pool, personId, site) : null;
    return site && held ? { site_id: site, held } : null;
  }

  return {
    async list(personId, siteId) {
      if (!(await readableSite(pool, personId, siteId)))
        return { error: "not_found" };
      const orders = await pool.query(
        `SELECT ${COLUMNS} FROM work_order w WHERE w.site_id = $1
         ORDER BY w.created_at DESC, w.id`,
        [siteId],
      );
      const subTypes = await pool.query(
        `SELECT t.id, t.organisation_id, t.work_type, t.name, t.deleted_at
         FROM work_sub_type t JOIN site s ON s.organisation_id = t.organisation_id
         WHERE s.id = $1 AND t.deleted_at IS NULL ORDER BY t.work_type, t.name`,
        [siteId],
      );
      return {
        work_orders: orders.rows.map((r) => toOrder(toRow(r))),
        sub_types: subTypes.rows
          .map(workSubTypeOf)
          .filter((t): t is WorkSubType => t !== null),
      };
    },

    async detail(personId, id) {
      if (!(await visibleOrder(personId, id))) return { error: "not_found" };
      return readDetail(pool, id);
    },

    async create(personId, siteId, input) {
      const held = await readableSite(pool, personId, siteId);
      if (!held) return { error: "not_found" };
      if (!mayDo(held, "planWorkOrders")) return { error: "role_refused" };
      const problem = workOrderFieldsProblem(fieldsOf(input));
      if (problem) return { error: "invalid", ...problem };
      if (input.id) {
        const taken = await pool.query(
          "SELECT 1 FROM work_order WHERE id = $1",
          [input.id],
        );
        if ((taken.rowCount ?? 0) > 0)
          return earlierCreate(personId, siteId, input);
      }
      let locationId = input.location_id;
      if (input.asset_id) {
        const asset = await pool.query<{ location_id: string }>(
          "SELECT location_id FROM asset WHERE id = $1 AND site_id = $2",
          [input.asset_id, siteId],
        );
        locationId = asset.rows[0]?.location_id ?? null;
        if (!locationId) return { error: "work_order_asset_missing" };
      }
      if (!locationId) return { error: "bad_request" };
      try {
        return await write(personId, async (tx) => {
          await actAs(tx, held, "planWorkOrders");
          const made = await createRecord(tx, "work_order", {
            ...(input.id ? { id: input.id } : {}),
            site_id: siteId,
            asset_id: input.asset_id,
            location_id: locationId,
            status: "approved",
            ...stored(fieldsOf(input)),
          });
          return {
            detail: await readDetail(tx.client, made.id),
            created: true,
          };
        });
      } catch (err) {
        // The same create raced in twice: the loser answers with the winner.
        if (input.id && isIdTaken(err))
          return earlierCreate(personId, siteId, input);
        throw err;
      }
    },

    async update(personId, id, changes) {
      const problem = workOrderFieldsProblem(changes);
      if (problem) return { error: "invalid", ...problem };
      return write(personId, async (tx) => {
        const found = await tx.client.query(
          `SELECT ${COLUMNS} FROM work_order w JOIN site s ON s.id = w.site_id
           WHERE w.id = $2::uuid AND ${siteVisibleTo("$1")}
           FOR NO KEY UPDATE OF w`,
          [personId, id],
        );
        if (!found.rows[0]) return { error: "not_found" as const };
        const current = toRow(found.rows[0]);
        const held = await rolesAt(tx.client, personId, current.site_id);
        if (!mayDo(held, "readSiteRecords"))
          return { error: "not_found" as const };
        if (!mayDo(held, "editWorkOrders"))
          return { error: "role_refused" as const };
        if (isLocked(current.status))
          return { error: "work_order_locked" as const };
        const next = Object.fromEntries(
          Object.entries(stored(changes)).filter(
            ([field, value]) =>
              current[field as keyof WorkOrder] !== (value ?? null),
          ),
        );
        if (Object.keys(next).length === 0) return readDetail(tx.client, id);
        await actAs(tx, held, "editWorkOrders");
        await updateRecord(tx, "work_order", id, next);
        return readDetail(tx.client, id);
      });
    },

    async command(personId, id, move) {
      const result = await write(personId, async (tx) => {
        const applied = await applyWorkOrderCommand(tx, personId, id, move);
        return "error" in applied ? applied : readDetail(tx.client, id);
      });
      return "error" in result && result.error === "wrong_site"
        ? { error: "not_found" }
        : (result as WorkOrderDetail | WorkOrderError);
    },

    async forAsset(personId, assetId) {
      const res = await pool.query<{ site_id: string }>(
        `SELECT a.site_id FROM asset a JOIN site s ON s.id = a.site_id
         WHERE a.id = $2::uuid AND a.deleted_at IS NULL AND ${siteVisibleTo("$1")}`,
        [personId, assetId],
      );
      const site = res.rows[0]?.site_id;
      if (!site || !(await readableSite(pool, personId, site)))
        return { error: "not_found" };
      const below = await pool.query<{ id: string }>(
        `WITH RECURSIVE below AS (
           SELECT a.id FROM asset a WHERE a.parent_id = $1 AND a.deleted_at IS NULL
           UNION ALL
           SELECT a.id FROM asset a JOIN below ON a.parent_id = below.id
           WHERE a.deleted_at IS NULL)
         SELECT id FROM below`,
        [assetId],
      );
      const ids = [assetId, ...below.rows.map((r) => r.id)];
      const orders = await pool.query(
        `SELECT ${COLUMNS} FROM work_order w
         WHERE w.site_id = $1 AND w.asset_id = ANY($2::uuid[])
         ORDER BY w.created_at DESC, w.id`,
        [site, ids],
      );
      const reasons = await pool.query<{ id: string; reason: string }>(
        `SELECT DISTINCT ON (e.work_order_id) e.work_order_id AS id, e.reason
         FROM work_order_event e JOIN work_order w ON w.id = e.work_order_id
         WHERE w.site_id = $1 AND w.asset_id = ANY($2::uuid[])
           AND w.status = 'cancelled' AND e.kind = 'cancelled'
         ORDER BY e.work_order_id, e.created_at DESC`,
        [site, ids],
      );
      return {
        work_orders: orders.rows.map((r) => toOrder(toRow(r))),
        child_assets: below.rows.length,
        cancel_reasons: Object.fromEntries(
          reasons.rows.map((r) => [r.id, r.reason]),
        ),
      };
    },
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const optionalId = (v: unknown): v is string | null | undefined =>
  v === undefined || v === null || (typeof v === "string" && UUID.test(v));
const isText = (v: unknown): v is string =>
  typeof v === "string" && !v.includes("\0");
const optionalTextValue = (v: unknown): v is string | null | undefined =>
  v === undefined || v === null || isText(v);
const optionalHours = (v: unknown): v is number | null | undefined =>
  v === undefined || v === null || typeof v === "number";
const lower = (v: string | null | undefined) => (v ? v.toLowerCase() : null);

const CREATE_KEYS = [
  "id",
  "asset_id",
  "location_id",
  ...editableWorkOrderFields,
];

/** A work order the web makes, or bad_request. */
export function readNewWorkOrder(
  body: unknown,
): WorkOrderInput | WorkOrderError {
  if (
    !isObject(body) ||
    Object.keys(body).some((k) => !CREATE_KEYS.includes(k))
  )
    return { error: "bad_request" };
  const { id, asset_id, location_id, title, work_type, sub_type_id } = body;
  const { description, estimated_hours } = body;
  if (
    !optionalId(id) ||
    !optionalId(asset_id) ||
    !optionalId(location_id) ||
    (!asset_id && !location_id) ||
    !isText(title) ||
    !isWorkType(work_type) ||
    !optionalId(sub_type_id) ||
    !optionalTextValue(description) ||
    !optionalHours(estimated_hours)
  )
    return { error: "bad_request" };
  return {
    ...(id ? { id: id.toLowerCase() } : {}),
    asset_id: lower(asset_id),
    location_id: lower(location_id),
    title,
    work_type,
    sub_type_id: lower(sub_type_id),
    description: description ?? null,
    estimated_hours: estimated_hours ?? null,
  };
}

/** The fields a Planner changes, or bad_request. */
export function readWorkOrderChanges(
  body: unknown,
): WorkOrderChanges | WorkOrderError {
  const keys: readonly string[] = editableWorkOrderFields;
  if (
    !isObject(body) ||
    Object.keys(body).length === 0 ||
    Object.keys(body).some((k) => !keys.includes(k))
  )
    return { error: "bad_request" };
  const out: WorkOrderChanges = {};
  if ("title" in body) {
    if (!isText(body.title)) return { error: "bad_request" };
    out.title = body.title;
  }
  if ("work_type" in body) {
    if (!isWorkType(body.work_type)) return { error: "bad_request" };
    out.work_type = body.work_type;
  }
  if ("sub_type_id" in body) {
    if (!optionalId(body.sub_type_id) || body.sub_type_id === undefined)
      return { error: "bad_request" };
    out.sub_type_id = lower(body.sub_type_id);
  }
  if ("description" in body) {
    if (body.description !== null && !isText(body.description))
      return { error: "bad_request" };
    out.description = body.description;
  }
  if ("estimated_hours" in body) {
    if (
      body.estimated_hours !== null &&
      typeof body.estimated_hours !== "number"
    )
      return { error: "bad_request" };
    out.estimated_hours = body.estimated_hours;
  }
  return out;
}
