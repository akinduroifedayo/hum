import { randomUUID } from "node:crypto";
import { MIGRATE_LOCK, setAuditContext } from "@hum/db";
import pg from "pg";
import { holdRestoredWork, logHolds } from "./approval-upgrade.ts";
import { loadContent } from "./restore-content.ts";
import { resetSequences, settle, validateLoaded } from "./restore-finish.ts";
import { uuid } from "./restore-manifest.ts";
import { offSinceRestore } from "./restore-off.ts";
import type { RestoreCheck } from "./restore-reader.ts";
import { insist, LoadRefusal, type Refused, stage } from "./restore-stage.ts";

export interface RestoreInput {
  client: pg.PoolClient;
  check: Extract<RestoreCheck, { ok: true }>;
  admin: { personId: string; passwordHash: string };
  restoreId: string;
  beforeCommit?(client: pg.PoolClient): Promise<void>;
  onProgress?(
    step: "stage" | "load" | "migrate" | "validate" | "finish",
  ): void | Promise<void>;
  signal?: AbortSignal;
}
export type LoadResult =
  | { ok: true; records: number; files: number }
  | { ok: false; failure: Refused };
export class RestoreCommitUnknown extends Error {
  constructor() {
    super("restore_commit_unknown");
  }
}

export async function restoreCompleted(
  client: pg.PoolClient,
  restoreId: string,
) {
  // A new connection may arrive before the lost COMMIT finishes. Take a
  // fresh snapshot only after that transaction has released its lock.
  if (client.getTransactionStatus() !== "I") throw new Error("busy");
  await client.query("SELECT pg_advisory_xact_lock($1)", [MIGRATE_LOCK]);
  return (
    (
      await client.query(
        "SELECT 1 FROM public.restore_completion WHERE restore_id=$1",
        [restoreId],
      )
    ).rowCount === 1
  );
}

function passwordShape(hash: string) {
  const [, salt, key] =
    /^scrypt\$32768\$8\$3\$([A-Za-z0-9+/]{22}==)\$([A-Za-z0-9+/]{43}=)$/.exec(
      hash,
    ) ?? [];
  return (
    salt &&
    key &&
    [salt, key].every((v) => Buffer.from(v, "base64").toString("base64") === v)
  );
}

function refused(e: unknown): LoadResult {
  if (e instanceof LoadRefusal) return { ok: false, failure: e.failure };
  if (e instanceof pg.DatabaseError) {
    const code = e.code ?? "";
    if (code === "55P03" || code === "40P01")
      return { ok: false, failure: { kind: "busy" } };
    if (/^(22|23|P0|21|42P01|42703)/.test(code))
      return { ok: false, failure: { kind: "invalid_data" } };
    if (code === "42501")
      return { ok: false, failure: { kind: "wrong_grants" } };
    // Keep the driver's error identity and SQLSTATE without any parameter text.
    e.message = code;
    e.stack = undefined;
    e.detail = e.where = e.internalQuery = e.hint = undefined;
  }
  throw e;
}

export async function loadRestore({
  client: c,
  check,
  admin,
  restoreId,
  beforeCommit,
  onProgress,
  signal,
}: RestoreInput): Promise<LoadResult> {
  if (c.getTransactionStatus() !== "I")
    return { ok: false, failure: { kind: "busy" } };
  const checkpoint = () => signal?.throwIfAborted();
  const progress = async (
    step: Parameters<NonNullable<RestoreInput["onProgress"]>>[0],
  ) => {
    checkpoint();
    await onProgress?.(step);
    checkpoint();
  };
  let committing = false;
  await c.query("BEGIN ISOLATION LEVEL READ COMMITTED");
  try {
    insist(uuid(restoreId) && passwordShape(admin.passwordHash));
    const person = admin.personId;
    insist(
      uuid(person) && check.preview.admins.some((a) => a.id === person),
      "admin_not_eligible",
    );
    const { hum, made_at, organisation } = check.manifest;
    await progress("stage");
    const staged = await stage(c, hum.migrations);
    const epoch = randomUUID();
    await progress("load");
    const off = offSinceRestore();
    const records = await loadContent(
      c,
      check,
      epoch,
      person,
      checkpoint,
      off.read,
    );
    const { sync, audit } = await resetSequences(c);
    await progress("migrate");
    await staged.forward();
    await progress("validate");
    await validateLoaded(c, organisation.id, person);
    await off.mark(c, person);
    await settle(c, person, admin.passwordHash);
    const holds = await holdRestoredWork(c);
    await staged.keepReaders();
    await resetSequences(c);
    await progress("finish");
    // Neither the owner's session nor a migration speaks for the Admin.
    await c.query(
      `SELECT set_config('hum.actor',$1,true),set_config('hum.grant_actions','',true),
        set_config('hum.reason','',true),set_config('hum.review_accept','',true),
        set_config('hum.closeout_draft_pending','',true),set_config('hum.edited_starter_names','',true),
        set_config('hum.late_reopen','',true),set_config('hum.time_category','',true),
        set_config('hum.pm_apply','',true),set_config('hum.pm_cancel','',true),set_config('hum.pm_due_move','',true)`,
      [person],
    );
    await setAuditContext(
      { client: c, actor: person },
      {
        role: { role: "Admin", company: true },
        source: "person",
        device: { id: "", changeId: "", madeAt: null },
        quiet: true,
      },
    );
    // The marker closes the exported era. A local xid can already occur in
    // it, including on forward migration writes. Postgres never issues xid 0.
    insist(
      !(
        await c.query(
          "SELECT FROM audit_entry WHERE sync_txid='0'::xid8 AND sync_seq>coalesce((SELECT max(last_seq) FROM sync_era),0) LIMIT 1",
        )
      ).rowCount,
    );
    await c.query(
      `INSERT INTO audit_entry(organisation_id,table_name,record_id,action,after_value,sync_seq,sync_txid,created_at,created_by)
      VALUES($1,'restore_completion',$2,'restore',jsonb_strip_nulls(jsonb_build_object(
        'package_at',$3::text,'version',$4::text,'source_install',$6::text,
        'source_audit_id',CASE WHEN $6 IS NOT NULL THEN $7::text END)),
        nextval('hum_sync_seq'),'0'::xid8,clock_timestamp(),$5)`,
      [
        organisation.id,
        restoreId,
        made_at,
        hum.version,
        person,
        check.manifest.source_install,
        audit,
      ],
    );
    await c.query(
      `INSERT INTO restore_completion(restore_id,restored_at,package_at,package_version,restored_sync_seq,restored_audit_id,undo_cutoff,records,files)
      VALUES($1,clock_timestamp(),$2,$3,$4,$5,clock_timestamp(),$6,$7)`,
      [
        restoreId,
        made_at,
        hum.version,
        sync,
        audit,
        records,
        check.preview.files,
      ],
    );
    await beforeCommit?.(c);
    checkpoint();
    await staged.compare();
    try {
      insist(
        (await c.query("UPDATE sync_epoch SET id=$1", [epoch])).rowCount === 1,
      );
    } catch (error) {
      // Only 0178's refusal at the final rotation is retryable.
      if (
        error instanceof pg.DatabaseError &&
        error.code === "P0001" &&
        error.message ===
          "Another connection is writing to this database. Stop Hum, then set the new sync identity again"
      )
        throw new LoadRefusal({ kind: "busy" });
      throw error;
    }
    checkpoint();
    committing = true;
    const commit = await c.query("COMMIT");
    if (commit.command !== "COMMIT") throw new RestoreCommitUnknown();
    logHolds(holds);
    return { ok: true, records, files: check.preview.files };
  } catch (error) {
    if (
      committing &&
      (!(error instanceof pg.DatabaseError) ||
        error.code?.startsWith("08") ||
        error.severity === "FATAL")
    )
      throw new RestoreCommitUnknown();
    await c.query("ROLLBACK").catch(() => {});
    return refused(error);
  }
}
