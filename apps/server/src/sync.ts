import { isDeepStrictEqual } from "node:util";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  removeRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import { parseAssetCommand } from "@hum/session";
import {
  type Change,
  type ConflictRef,
  CursorRefused,
  type Json,
  type PullPage,
  type PullRequest,
  type PullResponse,
  type Receipt,
  type RefusalReason,
  type ServerRow,
  SYNC_REGISTRY,
  type SyncedTable,
} from "@hum/sync";
import pg, { type Pool, type PoolClient } from "pg";
import {
  actAs,
  heldAt,
  mayDo,
  personRoles,
  rolesAt,
  siteVisibleTo,
} from "./access.ts";
import { type AssetCommandError, applyAssetCommand } from "./assets.ts";
import type { Identity } from "./auth.ts";

export interface SyncService {
  /** Applies each change once, in order, each in its own transaction. */
  push(who: Identity, changes: Change[]): Promise<Receipt[]>;
  pull(who: Identity, request: PullRequest): Promise<PullResponse>;
}

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

function ident(name: string): string {
  if (!IDENTIFIER.test(name)) throw new Error(`invalid identifier: ${name}`);
  return `"${name}"`;
}

function scopeColumn(entry: SyncedTable): string {
  return entry.scope === "self" ? "id" : "site_id";
}

function isDataError(err: unknown): err is pg.DatabaseError {
  return (
    err instanceof pg.DatabaseError &&
    (err.code?.startsWith("22") ||
      err.code?.startsWith("23") ||
      err.code === "P0001")
  );
}

function refuse(
  change: Change,
  reason: RefusalReason,
  detail?: string,
): Receipt {
  return {
    change_id: change.change_id,
    outcome: "refused",
    reason,
    ...(detail ? { detail } : {}),
  };
}

type JsonRow = Record<string, Json> & {
  version: number;
  field_versions: Record<string, number>;
  deleted_at: string | null;
};

interface Cursor {
  txidFloor: bigint;
  after: string | null;
  nextTxidFloor: bigint | null;
}

const START: Cursor = { txidFloor: 0n, after: null, nextTxidFloor: null };

function encodeCursor(epoch: string, c: Cursor): string {
  return `${epoch}:${c.txidFloor}.${c.after ?? ""}.${c.nextTxidFloor ?? ""}`;
}

const XID8_MAX = 2n ** 64n - 1n;
const INT8_MAX = 2n ** 63n - 1n;
const ENCODED_CURSOR =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(0|[1-9]\d*)\.(?:\.|(0|[1-9]\d*)\.(0|[1-9]\d*))$/;

function decodeCursor(
  text: string,
): { epoch: string; cursor: Cursor } | undefined {
  const [, epoch, floor, after, next] = ENCODED_CURSOR.exec(text) ?? [];
  if (
    epoch === undefined ||
    floor === undefined ||
    BigInt(floor) > XID8_MAX ||
    BigInt(after ?? 0) > INT8_MAX ||
    BigInt(next ?? 0) > XID8_MAX
  )
    return undefined;
  return {
    epoch,
    cursor: {
      txidFloor: BigInt(floor),
      after: after ?? null,
      nextTxidFloor: next === undefined ? null : BigInt(next),
    },
  };
}

function changedSinceSeenAndDiffers(
  seenVersion: number,
  serverVersion: number,
  serverValue: Json | undefined,
  clientValue: Json,
): boolean {
  return (
    serverVersion > seenVersion && !isDeepStrictEqual(serverValue, clientValue)
  );
}

function commandRefusal(change: Change, result: AssetCommandError): Receipt {
  switch (result.error) {
    case "not_found":
      return refuse(change, "unknown_record");
    case "wrong_site":
      return refuse(change, "wrong_site");
    case "role_refused":
      return refuse(change, "not_allowed");
    case "invalid":
      return refuse(
        change,
        "invalid",
        "field" in result ? `${result.field}_invalid` : "invalid",
      );
    default:
      return refuse(change, "invalid", result.error);
  }
}

/**
 * The time a device says it made a change, or null when it isn't a time
 * Hum can keep. A time later than when Hum received it is kept as sent;
 * the trail shows the received time and says the clock was ahead.
 */
/** A device's fields as pg sends them: a list as JSON (jsonb), never a Postgres array. */
function forDb(fields: Record<string, Json>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields).map(([k, v]) => [
      k,
      Array.isArray(v) ? JSON.stringify(v) : v,
    ]),
  );
}

export function deviceTime(madeAt: string): Date | null {
  const time = new Date(madeAt);
  const year = time.getUTCFullYear();
  return Number.isNaN(time.getTime()) || year < 2000 || year > 9999
    ? null
    : time;
}

async function lockChange(tx: ActorTx, changeId: string): Promise<void> {
  await tx.client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
    [changeId],
  );
}

async function storedChange(
  tx: ActorTx,
  changeId: string,
): Promise<
  { response: Receipt; person_id: string; device_id: string } | undefined
> {
  const prior = await tx.client.query<{
    response: Receipt;
    person_id: string;
    device_id: string;
  }>(
    "SELECT response, person_id, device_id FROM sync_change WHERE change_id = $1",
    [changeId],
  );
  return prior.rows[0];
}

export function createSyncService({
  pool,
  registry = SYNC_REGISTRY,
  pageSize = 500,
}: {
  pool: Pool;
  registry?: readonly SyncedTable[];
  pageSize?: number;
}): SyncService {
  const tables = new Map(registry.map((t) => [t.table, t]));

  async function history(
    tx: ActorTx,
    table: string,
    recordId: string,
    field: string,
    versions: number[],
  ): Promise<Map<number, { value: Json; by: string }>> {
    const res = await tx.client.query<{
      version: number;
      value: Json;
      created_by: string;
    }>(
      `SELECT DISTINCT ON (version) (after_value ->> 'version')::int AS version,
              after_value -> $3 AS value, created_by
       FROM audit_entry
       WHERE table_name = $1 AND record_id = $2
         AND (after_value ->> 'version')::int = ANY ($4::int[])
       ORDER BY version, id DESC`,
      [table, recordId, field, versions],
    );
    return new Map(
      res.rows.map((r) => [r.version, { value: r.value, by: r.created_by }]),
    );
  }

  async function update(
    tx: ActorTx,
    who: Identity,
    entry: SyncedTable,
    change: Change,
    row: JsonRow,
  ): Promise<Receipt> {
    const write: Record<string, Json> = {};
    const clashes: Array<{ field: string; base: number; server: number }> = [];
    for (const [field, value] of Object.entries(change.fields)) {
      const server = row.field_versions[field] ?? 0;
      const base = change.base[field] ?? 0;
      if (changedSinceSeenAndDiffers(base, server, row[field], value))
        clashes.push({ field, base, server });
      else write[field] = value;
    }

    let current: Pick<RecordFields, "version" | "field_versions"> = row;
    if (Object.keys(write).length > 0)
      current = await updateRecord(
        tx,
        entry.table,
        change.record_id,
        forDb(write),
      );

    const conflicts: ConflictRef[] = [];
    for (const clash of clashes) {
      const baseVersion = Math.max(clash.base, 1);
      const seen = await history(
        tx,
        entry.table,
        change.record_id,
        clash.field,
        [baseVersion, clash.server],
      );
      const conflict = await createRecord<RecordFields>(tx, "sync_conflict", {
        site_id: change.site_id,
        table_name: entry.table,
        record_id: change.record_id,
        field: clash.field,
        base_value: JSON.stringify(seen.get(baseVersion)?.value ?? null),
        server_value: JSON.stringify(row[clash.field] ?? null),
        client_value: JSON.stringify(change.fields[clash.field] ?? null),
        base_field_version: clash.base,
        server_field_version: clash.server,
        server_updated_by: seen.get(clash.server)?.by ?? row.updated_by,
        client_person_id: who.person_id,
        client_device_id: who.device_id,
        change_id: change.change_id,
      });
      conflicts.push({ id: conflict.id, field: clash.field });
    }

    const outcome =
      conflicts.length === 0
        ? "applied"
        : Object.keys(write).length > 0
          ? "merged"
          : "conflict";
    return {
      change_id: change.change_id,
      outcome,
      record_version: current.version,
      field_versions: current.field_versions,
      conflicts,
    };
  }

  async function apply(
    tx: ActorTx,
    who: Identity,
    entry: SyncedTable,
    change: Change,
  ): Promise<Receipt> {
    if (change.op === "create") {
      const created = await createRecord(tx, entry.table, {
        ...forDb(change.fields),
        id: change.record_id,
        ...(entry.scope === "site_id" ? { site_id: change.site_id } : {}),
      });
      return {
        change_id: change.change_id,
        outcome: "applied",
        record_version: created.version,
        field_versions: created.field_versions,
        conflicts: [],
      };
    }

    const found = await tx.client.query<{ row: JsonRow; scope: string }>(
      `SELECT to_jsonb(t) AS row, t.${scopeColumn(entry)}::text AS scope
       FROM ${ident(entry.table)} t WHERE t.id = $1 FOR NO KEY UPDATE`,
      [change.record_id],
    );
    const record = found.rows[0];
    if (!record) return refuse(change, "unknown_record");
    if (record.scope !== change.site_id) return refuse(change, "wrong_site");

    if (change.op === "update")
      return update(tx, who, entry, change, record.row);

    const removed =
      record.row.deleted_at === null
        ? await removeRecord(tx, entry.table, change.record_id)
        : record.row;
    return {
      change_id: change.change_id,
      outcome: "applied",
      record_version: removed.version,
      field_versions: removed.field_versions,
      conflicts: [],
    };
  }

  /**
   * A command change: one asset command, applied whole or refused whole.
   * Its receipt carries the asset's version after it, so the phone drops it
   * once a pull shows that version.
   */
  async function command(
    tx: ActorTx,
    who: Identity,
    entry: SyncedTable,
    change: Change,
  ): Promise<Receipt> {
    const parsed =
      entry.table === "asset" ? parseAssetCommand(change.fields) : null;
    const needs =
      parsed && "commands" in entry ? entry.commands?.[parsed.kind] : undefined;
    if (!parsed || !needs) return refuse(change, "invalid", "bad_request");
    if (!mayDo(await rolesAt(tx.client, who.person_id, change.site_id), needs))
      return refuse(change, "not_allowed");
    await tx.client.query("SAVEPOINT apply_change");
    try {
      const result = await applyAssetCommand(
        tx,
        who.person_id,
        change.record_id,
        parsed,
        change.site_id,
        deviceTime(change.made_at),
      );
      if ("error" in result) {
        await tx.client.query("ROLLBACK TO SAVEPOINT apply_change");
        return commandRefusal(change, result);
      }
      await tx.client.query("RELEASE SAVEPOINT apply_change");
      return {
        change_id: change.change_id,
        outcome: "applied",
        record_version: result.row.version,
        field_versions: result.row.field_versions,
        conflicts: [],
      };
    } catch (err) {
      if (!isDataError(err)) throw err;
      await tx.client.query("ROLLBACK TO SAVEPOINT apply_change");
      return refuse(change, "invalid", err.message);
    }
  }

  async function decide(
    tx: ActorTx,
    who: Identity,
    change: Change,
  ): Promise<Receipt> {
    const visible = await tx.client.query(
      `SELECT 1 FROM site s WHERE s.id = $2::uuid AND ${siteVisibleTo("$1")}`,
      [who.person_id, change.site_id],
    );
    if (visible.rows.length === 0) return refuse(change, "not_a_member");
    const entry = tables.get(change.table);
    if (!entry) return refuse(change, "unknown_table");
    if (!("needs" in entry) || !entry.ops.includes(change.op))
      return refuse(change, "op_not_allowed");
    if (change.op === "command") return command(tx, who, entry, change);
    if (entry.needs !== "membership") {
      const held = await rolesAt(tx.client, who.person_id, change.site_id);
      if (!mayDo(held, entry.needs)) return refuse(change, "not_allowed");
      await actAs(tx, held, entry.needs, {
        siteId: change.site_id,
        madeAt: deviceTime(change.made_at),
      });
    }
    const unwritable = Object.keys(change.fields).find(
      (f) =>
        !entry.writable.includes(f) &&
        !(change.op === "create" && entry.createOnly?.includes(f)) &&
        !(change.op === "update" && entry.updateOnly?.includes(f)),
    );
    if (unwritable) return refuse(change, "field_not_writable", unwritable);

    await tx.client.query("SAVEPOINT apply_change");
    try {
      const receipt = await apply(tx, who, entry, change);
      await tx.client.query("RELEASE SAVEPOINT apply_change");
      return receipt;
    } catch (err) {
      if (!isDataError(err)) throw err;
      await tx.client.query("ROLLBACK TO SAVEPOINT apply_change");
      return refuse(change, "invalid", err.message);
    }
  }

  async function pushOne(who: Identity, change: Change): Promise<Receipt> {
    return withActor(pool, who.person_id, async (tx) => {
      await lockChange(tx, change.change_id);
      const stored = await storedChange(tx, change.change_id);
      if (stored)
        return stored.person_id === who.person_id &&
          stored.device_id === who.device_id
          ? { ...stored.response, replayed: true }
          : refuse(change, "change_id_taken");

      // Who and which device come from the session; only the time made
      // comes from the change (Foundation rule 13).
      await setAuditContext(tx, {
        device: {
          id: who.device_id,
          changeId: change.change_id,
          madeAt: deviceTime(change.made_at),
          madeOffline: change.made_offline,
        },
      });
      const receipt = await decide(tx, who, change);
      await tx.client.query(
        `INSERT INTO sync_change (change_id, site_id, device_id, person_id,
                                  table_name, record_id, outcome, response, payload)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          change.change_id,
          change.site_id,
          who.device_id,
          who.person_id,
          change.table,
          change.record_id,
          receipt.outcome,
          JSON.stringify(receipt),
          JSON.stringify(change),
        ],
      );
      return receipt;
    });
  }

  const pageSql = (() => {
    const parts = registry.map(
      (t) =>
        `SELECT '${t.table}' AS table_name, x.sync_seq,
                ${"addOnly" in t && t.addOnly ? `jsonb_build_object('version', 1, 'field_versions', '{}'::jsonb) || ` : ""}(to_jsonb(x) - 'sync_txid') AS row
         FROM ${ident(t.table)} x
         WHERE x.${scopeColumn(t)} = $1 AND x.sync_txid >= $2::xid8
           AND ($3::bigint IS NULL OR x.sync_seq > $3::bigint)`,
    );
    return `${parts.join("\nUNION ALL\n")}\nORDER BY sync_seq LIMIT $4`;
  })();

  async function readPage(
    db: PoolClient,
    epoch: string,
    siteId: string,
    cursor: Cursor,
    xmin: bigint,
  ): Promise<PullPage> {
    const res = await db.query<{
      table_name: string;
      sync_seq: string;
      row: ServerRow;
    }>(pageSql, [siteId, String(cursor.txidFloor), cursor.after, pageSize + 1]);
    const more = res.rows.length > pageSize;
    const rows = res.rows.slice(0, pageSize);
    const nextTxidFloor =
      cursor.nextTxidFloor === null || xmin < cursor.nextTxidFloor
        ? xmin
        : cursor.nextTxidFloor;
    const last = rows.at(-1)?.sync_seq ?? cursor.after;
    return {
      site_id: siteId,
      cursor: encodeCursor(
        epoch,
        more
          ? { txidFloor: cursor.txidFloor, after: last, nextTxidFloor }
          : { txidFloor: nextTxidFloor, after: null, nextTxidFloor: null },
      ),
      rows: rows.map((r) => ({ table: r.table_name, row: r.row })),
      more,
    };
  }

  return {
    async push(who, changes) {
      const receipts: Receipt[] = [];
      for (const change of changes) receipts.push(await pushOne(who, change));
      return receipts;
    },

    async pull(who, request) {
      const cursors = new Map<string, { epoch: string; cursor: Cursor }>();
      const malformed: string[] = [];
      for (const [site, text] of Object.entries(request.cursors)) {
        const decoded = decodeCursor(text);
        if (decoded) cursors.set(site, decoded);
        else malformed.push(site);
      }
      if (malformed.length > 0) throw new CursorRefused(malformed);
      const client = await pool.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        const install = await client.query<{ id: string }>(
          "SELECT id::text FROM sync_epoch",
        );
        const epoch = install.rows[0]?.id;
        if (!epoch) throw new Error("sync_epoch is empty; run the migrations");
        const foreign = [...cursors]
          .filter(([, c]) => c.epoch !== epoch)
          .map(([site]) => site);
        if (foreign.length > 0) throw new CursorRefused(foreign);
        const snapshot = await client.query<{ xmin: string }>(
          "SELECT pg_snapshot_xmin(pg_current_snapshot())::text AS xmin",
        );
        const xmin = BigInt(snapshot.rows[0]?.xmin ?? "0");
        const visible = await client.query<{ site_id: string }>(
          `SELECT s.id::text AS site_id FROM site s
           WHERE ${siteVisibleTo("$1")} ORDER BY s.id`,
          [who.person_id],
        );
        const roles = await personRoles(client, who.person_id);
        const sites = visible.rows
          .map(({ site_id }) => site_id)
          .filter((site) => mayDo(heldAt(roles, site), "readSiteRecords"));
        const pages: PullPage[] = [];
        for (const site of sites)
          pages.push(
            await readPage(
              client,
              epoch,
              site,
              cursors.get(site)?.cursor ?? START,
              xmin,
            ),
          );
        await client.query("COMMIT");
        return { sites, pages };
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
  };
}
