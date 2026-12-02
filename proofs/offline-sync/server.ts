import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { Pool, PoolClient } from "pg";
import type {
  AttachmentRegisterPayload,
  ChecklistCompletionPayload,
  MeterReadingPayload,
  MutableWorkOrderField,
  PartMovementPayload,
  PullResponse,
  PushMutationRequest,
  PushMutationResponse,
  ReviewQueueRecord,
  SyncConflictRecord,
  TimeLogPayload,
  WorkOrderCloseoutPayload,
  WorkOrderPatchPayload,
  WorkOrderRecord,
} from "./types.ts";

const MUTABLE_WO_FIELDS: ReadonlySet<string> = new Set<MutableWorkOrderField>([
  "status",
  "priority",
  "lead_user_id",
  "scheduled_shift",
  "resolution_notes",
  "problem",
  "cause",
  "remedy",
]);

const RECOUNT_WINDOW_MS = 5 * 60 * 1000;

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

class HttpError extends Error {
  public readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function readBodyBuffer(req: http.IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {}
): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": String(Buffer.byteLength(text)),
    ...extraHeaders,
  });
  res.end(text);
}

export interface SyncServer {
  baseUrl: string;
  mediaDir: string;
  close: () => Promise<void>;
}

export async function startSyncServer(pool: Pool): Promise<SyncServer> {
  const mediaDir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-proof-15-media-"));

  async function appendChangeLog(
    client: PoolClient,
    siteId: string,
    entityType: string,
    entityId: string,
    operation: string,
    payload: unknown
  ): Promise<number> {
    const res = await client.query<{ sync_seq: string }>(
      `INSERT INTO change_log (site_id, entity_type, entity_id, operation, payload)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING sync_seq`,
      [siteId, entityType, entityId, operation, JSON.stringify(payload)]
    );
    return Number(res.rows[0].sync_seq);
  }

  async function appendAudit(
    client: PoolClient,
    siteId: string,
    entityType: string,
    entityId: string,
    actorUserId: string,
    action: string,
    beforeValue: unknown,
    afterValue: unknown,
    reason: string | null = null
  ): Promise<void> {
    await client.query(
      `INSERT INTO audit_trail (site_id, entity_type, entity_id, actor_user_id, action, before_value, after_value, reason)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)`,
      [
        siteId,
        entityType,
        entityId,
        actorUserId,
        action,
        JSON.stringify(beforeValue ?? null),
        JSON.stringify(afterValue ?? null),
        reason,
      ]
    );
  }

  async function checkLateReasons(
    client: PoolClient,
    actorUserId: string,
    workOrderId: string | null,
    assetId: string | null,
    entityBaseVersion: number | undefined
  ): Promise<{ reasons: string[]; wo: WorkOrderRecord | null }> {
    const reasons: string[] = [];
    let wo: WorkOrderRecord | null = null;
    let resolvedAssetId = assetId;

    const guestRes = await client.query<{ expires_at: string; revoked: boolean }>(
      `SELECT expires_at, revoked FROM guest_access WHERE user_id = $1`,
      [actorUserId]
    );
    if (guestRes.rows.length > 0) {
      const g = guestRes.rows[0];
      if (g.revoked || new Date(g.expires_at).getTime() <= Date.now()) {
        reasons.push("guest_access_ended");
      }
    }

    if (workOrderId) {
      const woRes = await client.query<WorkOrderRecord>(
        `SELECT * FROM work_orders WHERE id = $1 FOR UPDATE`,
        [workOrderId]
      );
      if (woRes.rows.length > 0) {
        wo = woRes.rows[0];
        resolvedAssetId = resolvedAssetId ?? wo.asset_id;
        if (wo.status === "Closed") {
          reasons.push("work_order_closed");
        } else if (wo.status === "Cancelled") {
          reasons.push("work_order_cancelled");
        } else if (
          wo.status === "Complete" &&
          wo.completed_by &&
          wo.completed_by !== actorUserId
        ) {
          // WO rule 18: late only if made before the device had seen Complete
          const completedAt = wo.completed_at_version ?? wo.version;
          if (
            entityBaseVersion === undefined ||
            entityBaseVersion < completedAt
          ) {
            reasons.push("work_order_completed_by_other");
          }
        }
      }
    }

    if (resolvedAssetId) {
      const assetRes = await client.query<{ state: string }>(
        `SELECT state FROM assets WHERE id = $1`,
        [resolvedAssetId]
      );
      if (assetRes.rows.length > 0 && assetRes.rows[0].state === "Retired") {
        reasons.push("asset_retired");
      }
    }

    return { reasons, wo };
  }

  async function assertAllMediaVerifiedForClose(
    client: PoolClient,
    workOrderId: string
  ): Promise<void> {
    // WO rule 20: a supervisor cannot Close a work order until every attached photo/recording is verified
    const unverifiedRes = await client.query<{ id: string; upload_state: string }>(
      `SELECT id, upload_state
       FROM attachments
       WHERE work_order_id = $1 AND upload_state != 'verified'`,
      [workOrderId]
    );
    if (unverifiedRes.rows.length > 0) {
      throw new HttpError(
        409,
        `WO rule 20: cannot Close work order ${workOrderId} while ${unverifiedRes.rows.length} attachment(s) are not verified`
      );
    }
  }

  async function applyMeterReadingPhysical(
    client: PoolClient,
    req: PushMutationRequest,
    payload: MeterReadingPayload
  ): Promise<{ syncSeq: number; pmWorkOrderId: string | null }> {
    await client.query(
      `INSERT INTO meter_readings (id, site_id, asset_id, meter_id, value, occurred_at, voided, actor_user_id, device_id, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, FALSE, $7, $8, $9)`,
      [
        payload.reading_id,
        req.site_id,
        payload.asset_id,
        payload.meter_id,
        payload.value,
        payload.occurred_at,
        req.actor_user_id,
        req.device_id,
        req.idempotency_key,
      ]
    );

    let pmWorkOrderId: string | null = null;
    const ruleRes = await client.query<{
      id: string;
      interval: number;
      next_due_reading: number;
    }>(
      `SELECT id, interval, next_due_reading
       FROM meter_rules
       WHERE site_id = $1 AND asset_id = $2 AND meter_id = $3
       FOR UPDATE`,
      [req.site_id, payload.asset_id, payload.meter_id]
    );

    for (const rule of ruleRes.rows) {
      if (payload.value >= rule.next_due_reading) {
        const dueReading = rule.next_due_reading;
        const candidateWoId = `pm-wo-${rule.id}-${dueReading}`;
        const firedRes = await client.query<{ work_order_id: string }>(
          `INSERT INTO pm_triggers_fired (rule_id, due_reading, work_order_id)
           VALUES ($1, $2, $3)
           ON CONFLICT (rule_id, due_reading) DO NOTHING
           RETURNING work_order_id`,
          [rule.id, dueReading, candidateWoId]
        );
        if (firedRes.rows.length > 0) {
          pmWorkOrderId = candidateWoId;
          await client.query(
            `INSERT INTO work_orders (id, site_id, asset_id, title, status, priority, version)
             VALUES ($1, $2, $3, $4, 'Planned', 2, 1)`,
            [
              candidateWoId,
              req.site_id,
              payload.asset_id,
              `PM ${rule.id} @ ${dueReading}`,
            ]
          );
          let nextDue = dueReading + rule.interval;
          while (nextDue <= payload.value) {
            nextDue += rule.interval;
          }
          await client.query(
            `UPDATE meter_rules SET next_due_reading = $1 WHERE id = $2`,
            [nextDue, rule.id]
          );
          await appendChangeLog(
            client,
            req.site_id,
            "work_order",
            candidateWoId,
            "pm_created",
            { rule_id: rule.id, due_reading: dueReading }
          );
        }
      }
    }

    const syncSeq = await appendChangeLog(
      client,
      req.site_id,
      "meter_reading",
      payload.reading_id,
      "created",
      payload
    );
    return { syncSeq, pmWorkOrderId };
  }

  async function applyPartMovementPhysical(
    client: PoolClient,
    req: PushMutationRequest,
    payload: PartMovementPayload,
    isLate: boolean
  ): Promise<{
    syncSeq: number;
    appliedToOnHand: boolean;
    recountFlagged: boolean;
  }> {
    const binRes = await client.query<{
      id: string;
      on_hand: number;
      last_count_at: string | null;
      needs_recount: boolean;
      version: number;
    }>(
      `SELECT id, on_hand, last_count_at, needs_recount, version
       FROM parts_bins
       WHERE id = $1
       FOR UPDATE`,
      [payload.bin_id]
    );
    if (binRes.rows.length === 0) {
      throw new Error(`Unknown bin_id: ${payload.bin_id}`);
    }
    const bin = binRes.rows[0];
    const occurredMs = new Date(payload.occurred_at).getTime();
    const lastCountMs = bin.last_count_at
      ? new Date(bin.last_count_at).getTime()
      : null;

    let appliedToOnHand = true;
    let nextOnHand = bin.on_hand;
    let nextLastCountAt = bin.last_count_at;
    let recountFlagged = bin.needs_recount;

    if (payload.kind === "issue" || payload.kind === "return") {
      // Check WO rule 18 5-minute window against any cycle count on the same bin
      const nearbyCounts = await client.query<{ occurred_at: string }>(
        `SELECT occurred_at FROM part_movements
         WHERE bin_id = $1 AND kind = 'cycle_count'`,
        [payload.bin_id]
      );
      if (
        lastCountMs !== null &&
        Math.abs(occurredMs - lastCountMs) <= RECOUNT_WINDOW_MS
      ) {
        recountFlagged = true;
      }
      for (const c of nearbyCounts.rows) {
        if (
          Math.abs(occurredMs - new Date(c.occurred_at).getTime()) <=
          RECOUNT_WINDOW_MS
        ) {
          recountFlagged = true;
        }
      }

      if (lastCountMs !== null && occurredMs < lastCountMs) {
        // WO rule 18: stock movement dated before a later count is already inside that count
        appliedToOnHand = false;
      } else {
        const delta =
          payload.kind === "issue" ? -payload.quantity : payload.quantity;
        nextOnHand = bin.on_hand + delta;
      }
    } else if (payload.kind === "cycle_count") {
      // Check WO rule 18 5-minute window against any issue/return on the same bin
      const allMovements = await client.query<{
        kind: string;
        quantity: number;
        occurred_at: string;
      }>(
        `SELECT kind, quantity, occurred_at
         FROM part_movements
         WHERE bin_id = $1 AND kind IN ('issue', 'return')`,
        [payload.bin_id]
      );
      for (const m of allMovements.rows) {
        if (
          Math.abs(occurredMs - new Date(m.occurred_at).getTime()) <=
          RECOUNT_WINDOW_MS
        ) {
          recountFlagged = true;
        }
      }

      if (lastCountMs !== null && occurredMs < lastCountMs) {
        // Older than an already-recorded later cycle count
        appliedToOnHand = false;
      } else {
        // WO rule 18: late count applies as of when it was taken, with later movements replayed on top
        let deltaAfter = 0;
        for (const row of allMovements.rows) {
          if (new Date(row.occurred_at).getTime() > occurredMs) {
            deltaAfter += row.kind === "issue" ? -row.quantity : row.quantity;
          }
        }
        nextOnHand = payload.quantity + deltaAfter;
        nextLastCountAt = payload.occurred_at;
      }
    }

    const appliedDelta = appliedToOnHand ? nextOnHand - bin.on_hand : 0;

    await client.query(
      `INSERT INTO part_movements (
         id, site_id, bin_id, work_order_id, asset_id, kind, quantity, applied_delta,
         occurred_at, applied_to_on_hand, charge_status, actor_user_id, device_id, idempotency_key
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [
        payload.movement_id,
        req.site_id,
        payload.bin_id,
        payload.work_order_id,
        payload.asset_id,
        payload.kind,
        payload.quantity,
        appliedDelta,
        payload.occurred_at,
        appliedToOnHand,
        isLate ? "pending_review" : "charged",
        req.actor_user_id,
        req.device_id,
        req.idempotency_key,
      ]
    );

    if (appliedToOnHand || recountFlagged !== bin.needs_recount) {
      await client.query(
        `UPDATE parts_bins
         SET on_hand = $1, last_count_at = $2, needs_recount = $3, version = version + 1
         WHERE id = $4`,
        [nextOnHand, nextLastCountAt, recountFlagged, payload.bin_id]
      );
    }

    const syncSeq = await appendChangeLog(
      client,
      req.site_id,
      "part_bin",
      payload.bin_id,
      payload.kind,
      {
        movement_id: payload.movement_id,
        applied_to_on_hand: appliedToOnHand,
        on_hand: nextOnHand,
        needs_recount: recountFlagged,
      }
    );
    return { syncSeq, appliedToOnHand, recountFlagged };
  }

  async function handlePushMutation(
    req: PushMutationRequest
  ): Promise<PushMutationResponse> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      // 1. Idempotency check
      const existing = await client.query<{
        outcome: string;
        response: PushMutationResponse;
      }>(
        `SELECT outcome, response FROM processed_mutations WHERE idempotency_key = $1 FOR UPDATE`,
        [req.idempotency_key]
      );
      if (existing.rows.length > 0) {
        await client.query("COMMIT");
        const prev = existing.rows[0].response;
        return {
          ...prev,
          outcome: "duplicate_replayed",
          original_outcome: prev.outcome as Exclude<
            PushMutationResponse["outcome"],
            "duplicate_replayed"
          >,
        };
      }

      let response: PushMutationResponse;

      if (req.kind === "meter_reading") {
        const p = req.payload as MeterReadingPayload;
        const { reasons } = await checkLateReasons(
          client,
          req.actor_user_id,
          null,
          p.asset_id,
          req.entity_base_version
        );
        // WO rule 18 Guest exception: meter readings from an expired guest are held until accepted
        const holdForGuest = reasons.includes("guest_access_ended");

        if (reasons.length > 0) {
          let syncSeq = 0;
          let pmWorkOrderId: string | null = null;
          let physicalApplied = false;
          if (!holdForGuest) {
            const res = await applyMeterReadingPhysical(client, req, p);
            syncSeq = res.syncSeq;
            pmWorkOrderId = res.pmWorkOrderId;
            physicalApplied = true;
          }
          const reviewId = `rev-${crypto.randomUUID()}`;
          await client.query(
            `INSERT INTO review_queue (id, site_id, entity_type, entity_id, idempotency_key, actor_user_id, device_id, kind, reasons, also_in_conflict, physical_fact_applied, payload)
             VALUES ($1,$2,'asset',$3,$4,$5,$6,$7,$8::jsonb,FALSE,$9,$10::jsonb)`,
            [
              reviewId,
              req.site_id,
              p.asset_id,
              req.idempotency_key,
              req.actor_user_id,
              req.device_id,
              req.kind,
              JSON.stringify(reasons),
              physicalApplied,
              JSON.stringify(p),
            ]
          );
          if (syncSeq === 0) {
            syncSeq = await appendChangeLog(
              client,
              req.site_id,
              "review_queue",
              reviewId,
              "queued",
              { reasons }
            );
          }
          response = {
            idempotency_key: req.idempotency_key,
            outcome: "review_queued",
            sync_seq: syncSeq,
            review_item_id: reviewId,
            late_reasons: reasons,
            physical_fact_applied: physicalApplied,
            pm_work_order_created_id: pmWorkOrderId,
          };
        } else {
          const { syncSeq, pmWorkOrderId } = await applyMeterReadingPhysical(
            client,
            req,
            p
          );
          response = {
            idempotency_key: req.idempotency_key,
            outcome: "applied",
            sync_seq: syncSeq,
            physical_fact_applied: true,
            pm_work_order_created_id: pmWorkOrderId,
          };
        }
      } else if (req.kind === "part_movement") {
        const p = req.payload as PartMovementPayload;
        const { reasons } = await checkLateReasons(
          client,
          req.actor_user_id,
          p.work_order_id,
          p.asset_id,
          req.entity_base_version
        );
        // WO rule 18 Guest exception: stock counts from an expired guest are held until accepted
        const holdForGuest =
          reasons.includes("guest_access_ended") && p.kind === "cycle_count";

        if (reasons.length > 0) {
          let syncSeq = 0;
          let physicalApplied = false;
          let recountFlagged = false;
          if (!holdForGuest) {
            const res = await applyPartMovementPhysical(client, req, p, true);
            syncSeq = res.syncSeq;
            physicalApplied = true;
            recountFlagged = res.recountFlagged;
          }
          const reviewId = `rev-${crypto.randomUUID()}`;
          await client.query(
            `INSERT INTO review_queue (id, site_id, entity_type, entity_id, idempotency_key, actor_user_id, device_id, kind, reasons, also_in_conflict, physical_fact_applied, payload)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,FALSE,$10,$11::jsonb)`,
            [
              reviewId,
              req.site_id,
              p.work_order_id ? "work_order" : "part_bin",
              p.work_order_id ?? p.bin_id,
              req.idempotency_key,
              req.actor_user_id,
              req.device_id,
              req.kind,
              JSON.stringify(reasons),
              physicalApplied,
              JSON.stringify(p),
            ]
          );
          if (syncSeq === 0) {
            syncSeq = await appendChangeLog(
              client,
              req.site_id,
              "review_queue",
              reviewId,
              "queued",
              { reasons }
            );
          }
          response = {
            idempotency_key: req.idempotency_key,
            outcome: "review_queued",
            sync_seq: syncSeq,
            review_item_id: reviewId,
            late_reasons: reasons,
            physical_fact_applied: physicalApplied,
            recount_flagged: recountFlagged,
          };
        } else {
          const { syncSeq, recountFlagged } = await applyPartMovementPhysical(
            client,
            req,
            p,
            false
          );
          response = {
            idempotency_key: req.idempotency_key,
            outcome: "applied",
            sync_seq: syncSeq,
            physical_fact_applied: true,
            recount_flagged: recountFlagged,
          };
        }
      } else if (req.kind === "checklist_completion") {
        const p = req.payload as ChecklistCompletionPayload;
        const { reasons } = await checkLateReasons(
          client,
          req.actor_user_id,
          p.work_order_id,
          null,
          req.entity_base_version
        );
        if (reasons.length > 0) {
          const reviewId = `rev-${crypto.randomUUID()}`;
          await client.query(
            `INSERT INTO review_queue (id, site_id, entity_type, entity_id, idempotency_key, actor_user_id, device_id, kind, reasons, also_in_conflict, physical_fact_applied, payload)
             VALUES ($1,$2,'work_order',$3,$4,$5,$6,$7,$8::jsonb,FALSE,FALSE,$9::jsonb)`,
            [
              reviewId,
              req.site_id,
              p.work_order_id,
              req.idempotency_key,
              req.actor_user_id,
              req.device_id,
              req.kind,
              JSON.stringify(reasons),
              JSON.stringify(p),
            ]
          );
          const syncSeq = await appendChangeLog(
            client,
            req.site_id,
            "review_queue",
            reviewId,
            "queued",
            { reasons }
          );
          response = {
            idempotency_key: req.idempotency_key,
            outcome: "review_queued",
            sync_seq: syncSeq,
            review_item_id: reviewId,
            late_reasons: reasons,
            physical_fact_applied: false,
          };
        } else {
          await client.query(
            `INSERT INTO checklist_completions (id, site_id, work_order_id, step_id, result, value, occurred_at, actor_user_id, device_id, idempotency_key)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [
              p.completion_id,
              req.site_id,
              p.work_order_id,
              p.step_id,
              p.result,
              p.value,
              p.occurred_at,
              req.actor_user_id,
              req.device_id,
              req.idempotency_key,
            ]
          );
          const syncSeq = await appendChangeLog(
            client,
            req.site_id,
            "checklist_completion",
            p.completion_id,
            "created",
            p
          );
          response = {
            idempotency_key: req.idempotency_key,
            outcome: "applied",
            sync_seq: syncSeq,
          };
        }
      } else if (req.kind === "time_log") {
        const p = req.payload as TimeLogPayload;
        const { reasons } = await checkLateReasons(
          client,
          req.actor_user_id,
          p.work_order_id,
          null,
          req.entity_base_version
        );
        if (reasons.length > 0) {
          const reviewId = `rev-${crypto.randomUUID()}`;
          await client.query(
            `INSERT INTO review_queue (id, site_id, entity_type, entity_id, idempotency_key, actor_user_id, device_id, kind, reasons, also_in_conflict, physical_fact_applied, payload)
             VALUES ($1,$2,'work_order',$3,$4,$5,$6,$7,$8::jsonb,FALSE,FALSE,$9::jsonb)`,
            [
              reviewId,
              req.site_id,
              p.work_order_id,
              req.idempotency_key,
              req.actor_user_id,
              req.device_id,
              req.kind,
              JSON.stringify(reasons),
              JSON.stringify(p),
            ]
          );
          const syncSeq = await appendChangeLog(
            client,
            req.site_id,
            "review_queue",
            reviewId,
            "queued",
            { reasons }
          );
          response = {
            idempotency_key: req.idempotency_key,
            outcome: "review_queued",
            sync_seq: syncSeq,
            review_item_id: reviewId,
            late_reasons: reasons,
            physical_fact_applied: false,
          };
        } else {
          await client.query(
            `INSERT INTO time_logs (id, site_id, work_order_id, minutes, occurred_at, actor_user_id, device_id, idempotency_key)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [
              p.log_id,
              req.site_id,
              p.work_order_id,
              p.minutes,
              p.occurred_at,
              req.actor_user_id,
              req.device_id,
              req.idempotency_key,
            ]
          );
          const syncSeq = await appendChangeLog(
            client,
            req.site_id,
            "time_log",
            p.log_id,
            "created",
            p
          );
          response = {
            idempotency_key: req.idempotency_key,
            outcome: "applied",
            sync_seq: syncSeq,
          };
        }
      } else if (req.kind === "attachment_register") {
        const p = req.payload as AttachmentRegisterPayload;
        await client.query(
          `INSERT INTO attachments (id, site_id, work_order_id, kind, filename, total_bytes, uploaded_bytes, expected_sha256, upload_state, actor_user_id, device_id, idempotency_key)
           VALUES ($1,$2,$3,$4,$5,$6,0,$7,'pending',$8,$9,$10)
           ON CONFLICT (id) DO NOTHING`,
          [
            p.attachment_id,
            req.site_id,
            p.work_order_id,
            p.kind,
            p.filename,
            p.total_bytes,
            p.sha256,
            req.actor_user_id,
            req.device_id,
            req.idempotency_key,
          ]
        );
        const syncSeq = await appendChangeLog(
          client,
          req.site_id,
          "attachment",
          p.attachment_id,
          "registered",
          p
        );
        response = {
          idempotency_key: req.idempotency_key,
          outcome: "applied",
          sync_seq: syncSeq,
        };
      } else if (
        req.kind === "work_order_patch" ||
        req.kind === "work_order_closeout"
      ) {
        const p = req.payload as
          | WorkOrderPatchPayload
          | WorkOrderCloseoutPayload;
        const { reasons, wo } = await checkLateReasons(
          client,
          req.actor_user_id,
          p.work_order_id,
          null,
          p.base_version
        );
        if (!wo) {
          throw new Error(`Unknown work_order_id: ${p.work_order_id}`);
        }

        // WO rule 20: register placeholder pending rows for attached media immediately on closeout push
        if (req.kind === "work_order_closeout") {
          const closeout = p as WorkOrderCloseoutPayload;
          for (const attId of closeout.attachment_ids ?? []) {
            await client.query(
              `INSERT INTO attachments (id, site_id, work_order_id, kind, filename, total_bytes, uploaded_bytes, expected_sha256, upload_state, actor_user_id, device_id, idempotency_key)
               VALUES ($1,$2,$3,'photo','pending',0,0,'pending','pending',$4,$5,$6)
               ON CONFLICT (id) DO NOTHING`,
              [
                attId,
                req.site_id,
                p.work_order_id,
                req.actor_user_id,
                req.device_id,
                `${req.idempotency_key}:${attId}`,
              ]
            );
          }
        }

        // WO rule 20: a supervisor cannot Close a work order before all attached media are verified
        if (p.changed_fields.status === "Closed") {
          await assertAllMediaVerifiedForClose(client, p.work_order_id);
        }

        const fieldVersions = wo.field_versions ?? {};
        const conflictingFields: Array<{
          field: MutableWorkOrderField;
          baseValue: unknown;
          serverValue: unknown;
          clientValue: unknown;
        }> = [];

        for (const [field, clientValue] of Object.entries(p.changed_fields)) {
          if (!MUTABLE_WO_FIELDS.has(field)) {
            throw new Error(`Invalid mutable field: ${field}`);
          }
          const typedField = field as MutableWorkOrderField;
          const serverValue = wo[typedField];
          const baseValue = p.base_values[typedField];
          if (deepEqual(serverValue, clientValue)) {
            continue;
          }
          // WO rule 19: conflict is by per-field version, including change-and-change-back
          const fieldVersion = fieldVersions[typedField] ?? 1;
          if (fieldVersion > p.base_version) {
            conflictingFields.push({
              field: typedField,
              baseValue,
              serverValue,
              clientValue,
            });
          }
        }

        // WO rule 18: An entry that is both late and in conflict goes to the review queue only, not the Conflict Inbox.
        if (reasons.length > 0) {
          const reviewId = `rev-${crypto.randomUUID()}`;
          await client.query(
            `INSERT INTO review_queue (id, site_id, entity_type, entity_id, idempotency_key, actor_user_id, device_id, kind, reasons, also_in_conflict, physical_fact_applied, payload)
             VALUES ($1,$2,'work_order',$3,$4,$5,$6,$7,$8::jsonb,$9,FALSE,$10::jsonb)`,
            [
              reviewId,
              req.site_id,
              p.work_order_id,
              req.idempotency_key,
              req.actor_user_id,
              req.device_id,
              req.kind,
              JSON.stringify(reasons),
              conflictingFields.length > 0,
              JSON.stringify(p),
            ]
          );
          const syncSeq = await appendChangeLog(
            client,
            req.site_id,
            "review_queue",
            reviewId,
            "queued",
            { reasons, also_in_conflict: conflictingFields.length > 0 }
          );
          response = {
            idempotency_key: req.idempotency_key,
            outcome: "review_queued",
            sync_seq: syncSeq,
            entity_version: wo.version,
            review_item_id: reviewId,
            late_reasons: reasons,
            physical_fact_applied: false,
          };
        } else if (conflictingFields.length > 0) {
          const conflictIds: string[] = [];
          for (const c of conflictingFields) {
            const conflictId = `conf-${crypto.randomUUID()}`;
            conflictIds.push(conflictId);
            await client.query(
              `INSERT INTO sync_conflicts (
                 id, site_id, entity_type, entity_id, field_name,
                 base_value, server_value, client_value,
                 server_version, client_base_version,
                 actor_user_id, device_id, idempotency_key, status
               ) VALUES ($1,$2,'work_order',$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8,$9,$10,$11,$12,'open')`,
              [
                conflictId,
                req.site_id,
                p.work_order_id,
                c.field,
                JSON.stringify(c.baseValue ?? null),
                JSON.stringify(c.serverValue ?? null),
                JSON.stringify(c.clientValue ?? null),
                wo.version,
                p.base_version,
                req.actor_user_id,
                req.device_id,
                req.idempotency_key,
              ]
            );
          }
          const syncSeq = await appendChangeLog(
            client,
            req.site_id,
            "sync_conflict",
            p.work_order_id,
            "conflict_opened",
            { conflict_ids: conflictIds }
          );
          response = {
            idempotency_key: req.idempotency_key,
            outcome: "conflict_open",
            sync_seq: syncSeq,
            entity_version: wo.version,
            conflict_ids: conflictIds,
          };
        } else {
          const nextVersion = wo.version + 1;
          const nextFieldVersions: Record<string, number> = { ...fieldVersions };
          const setClauses: string[] = [];
          const params: unknown[] = [];
          let idx = 1;

          const beforeSnapshot: Record<string, unknown> = {};
          const afterSnapshot: Record<string, unknown> = {};

          for (const [field, value] of Object.entries(p.changed_fields)) {
            if (!MUTABLE_WO_FIELDS.has(field)) continue;
            beforeSnapshot[field] = wo[field as MutableWorkOrderField];
            afterSnapshot[field] = value;
            setClauses.push(`${field} = $${idx++}`);
            params.push(value);
            nextFieldVersions[field] = nextVersion;
          }

          if (p.changed_fields.status === "Complete") {
            setClauses.push(`completed_by = $${idx++}`);
            params.push(req.actor_user_id);
            setClauses.push(`completed_at_version = $${idx++}`);
            params.push(nextVersion);
          }

          setClauses.push(`version = $${idx++}`);
          params.push(nextVersion);
          setClauses.push(`field_versions = $${idx++}::jsonb`);
          params.push(JSON.stringify(nextFieldVersions));
          setClauses.push(`updated_at = NOW()`);

          params.push(p.work_order_id);
          await client.query(
            `UPDATE work_orders SET ${setClauses.join(", ")} WHERE id = $${idx}`,
            params
          );

          await appendAudit(
            client,
            req.site_id,
            "work_order",
            p.work_order_id,
            req.actor_user_id,
            p.base_version < wo.version ? "merged_patch" : "applied_patch",
            beforeSnapshot,
            afterSnapshot
          );

          const syncSeq = await appendChangeLog(
            client,
            req.site_id,
            "work_order",
            p.work_order_id,
            p.base_version < wo.version ? "merged" : "updated",
            { version: nextVersion, changed_fields: p.changed_fields }
          );

          response = {
            idempotency_key: req.idempotency_key,
            outcome: p.base_version < wo.version ? "merged" : "applied",
            sync_seq: syncSeq,
            entity_version: nextVersion,
          };
        }
      } else {
        throw new Error(`Unsupported mutation kind: ${String(req.kind)}`);
      }

      await client.query(
        `INSERT INTO processed_mutations (idempotency_key, site_id, device_id, actor_user_id, kind, outcome, response)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
        [
          req.idempotency_key,
          req.site_id,
          req.device_id,
          req.actor_user_id,
          req.kind,
          response.outcome,
          JSON.stringify(response),
        ]
      );

      await client.query("COMMIT");
      return response;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async function handleCloseWorkOrder(
    workOrderId: string,
    actorUserId: string
  ): Promise<WorkOrderRecord> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const woRes = await client.query<WorkOrderRecord>(
        `SELECT * FROM work_orders WHERE id = $1 FOR UPDATE`,
        [workOrderId]
      );
      if (woRes.rows.length === 0) {
        throw new HttpError(404, `Unknown work_order_id: ${workOrderId}`);
      }
      await assertAllMediaVerifiedForClose(client, workOrderId);

      const wo = woRes.rows[0];
      const nextVersion = wo.version + 1;
      const nextFieldVersions = {
        ...(wo.field_versions ?? {}),
        status: nextVersion,
      };
      const updated = (
        await client.query<WorkOrderRecord>(
          `UPDATE work_orders
           SET status = 'Closed', version = $1, field_versions = $2::jsonb, updated_at = NOW()
           WHERE id = $3
           RETURNING *`,
          [nextVersion, JSON.stringify(nextFieldVersions), workOrderId]
        )
      ).rows[0];

      await appendAudit(
        client,
        wo.site_id,
        "work_order",
        workOrderId,
        actorUserId,
        "closed",
        { status: wo.status },
        { status: "Closed" }
      );
      await appendChangeLog(
        client,
        wo.site_id,
        "work_order",
        workOrderId,
        "closed",
        { version: nextVersion }
      );

      await client.query("COMMIT");
      return updated;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async function handleResolveConflict(
    conflictId: string,
    body: {
      choice: "keep_server" | "keep_client" | "merged";
      merged_value?: unknown;
      actor_user_id: string;
    }
  ): Promise<{ conflict: SyncConflictRecord; entity_version: number }> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const cRes = await client.query<SyncConflictRecord>(
        `SELECT * FROM sync_conflicts WHERE id = $1 FOR UPDATE`,
        [conflictId]
      );
      if (cRes.rows.length === 0) {
        throw new Error(`Unknown conflict_id: ${conflictId}`);
      }
      const conflict = cRes.rows[0];
      const woRes = await client.query<WorkOrderRecord>(
        `SELECT * FROM work_orders WHERE id = $1 FOR UPDATE`,
        [conflict.entity_id]
      );
      const wo = woRes.rows[0];

      const resolvedValue =
        body.choice === "keep_server"
          ? conflict.server_value
          : body.choice === "keep_client"
            ? conflict.client_value
            : body.merged_value;

      if (conflict.field_name === "status" && resolvedValue === "Closed") {
        await assertAllMediaVerifiedForClose(client, wo.id);
      }

      const nextVersion = wo.version + 1;
      const nextFieldVersions = {
        ...(wo.field_versions ?? {}),
        [conflict.field_name]: nextVersion,
      };

      if (!MUTABLE_WO_FIELDS.has(conflict.field_name)) {
        throw new Error(`Invalid conflict field: ${conflict.field_name}`);
      }

      await client.query(
        `UPDATE work_orders
         SET ${conflict.field_name} = $1, version = $2, field_versions = $3::jsonb, updated_at = NOW()
         WHERE id = $4`,
        [resolvedValue, nextVersion, JSON.stringify(nextFieldVersions), wo.id]
      );

      await client.query(
        `UPDATE sync_conflicts
         SET status = 'resolved', resolution_choice = $1, resolved_value = $2::jsonb
         WHERE id = $3`,
        [body.choice, JSON.stringify(resolvedValue ?? null), conflictId]
      );

      await appendAudit(
        client,
        conflict.site_id,
        "work_order",
        wo.id,
        body.actor_user_id,
        "conflict_resolved",
        { [conflict.field_name]: wo[conflict.field_name as MutableWorkOrderField] },
        { [conflict.field_name]: resolvedValue },
        `conflict:${conflictId}:${body.choice}`
      );

      await appendChangeLog(
        client,
        conflict.site_id,
        "work_order",
        wo.id,
        "conflict_resolved",
        {
          conflict_id: conflictId,
          field: conflict.field_name,
          resolved_value: resolvedValue,
          version: nextVersion,
        }
      );

      const updatedConflict = (
        await client.query<SyncConflictRecord>(
          `SELECT * FROM sync_conflicts WHERE id = $1`,
          [conflictId]
        )
      ).rows[0];

      await client.query("COMMIT");
      return { conflict: updatedConflict, entity_version: nextVersion };
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async function handleReviewDecision(
    reviewId: string,
    body: {
      decision: "accept" | "reject";
      reason?: string;
      recharge_target?: string;
      actor_user_id: string;
    }
  ): Promise<ReviewQueueRecord> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const rRes = await client.query<ReviewQueueRecord>(
        `SELECT * FROM review_queue WHERE id = $1 FOR UPDATE`,
        [reviewId]
      );
      if (rRes.rows.length === 0) {
        throw new Error(`Unknown review_id: ${reviewId}`);
      }
      const item = rRes.rows[0];

      if (body.decision === "reject") {
        if (!body.reason) {
          throw new HttpError(400, "Rejecting a review item requires a reason");
        }
        if (item.kind === "part_movement") {
          const p = item.payload as PartMovementPayload;
          if (p.kind === "issue" || p.kind === "return") {
            if (!body.recharge_target) {
              throw new HttpError(
                400,
                "WO rule 18: rejected parts issue or return must be re-charged or credited to an asset or cost centre"
              );
            }
            await client.query(
              `UPDATE part_movements SET charge_status = $1 WHERE id = $2`,
              [`recharged:${body.recharge_target}`, p.movement_id]
            );
          } else if (p.kind === "cycle_count" && item.physical_fact_applied) {
            // WO rule 18: a rejected late count is reversed by an adjustment with the supervisor's reason (never deleted)
            const origRes = await client.query<{ applied_delta: number }>(
              `SELECT applied_delta FROM part_movements WHERE id = $1`,
              [p.movement_id]
            );
            const appliedDelta = origRes.rows[0]?.applied_delta ?? 0;
            const reversalDelta = -appliedDelta;
            const adjId = `adj-${crypto.randomUUID()}`;
            await client.query(
              `UPDATE parts_bins SET on_hand = on_hand + $1, version = version + 1 WHERE id = $2`,
              [reversalDelta, p.bin_id]
            );
            await client.query(
              `INSERT INTO part_movements (
                 id, site_id, bin_id, work_order_id, asset_id, kind, quantity, applied_delta,
                 reason, occurred_at, applied_to_on_hand, charge_status, actor_user_id, device_id, idempotency_key
               ) VALUES ($1,$2,$3,NULL,NULL,'adjustment',$4,$4,$5,NOW(),TRUE,'adjusted',$6,'server',$7)`,
              [
                adjId,
                item.site_id,
                p.bin_id,
                reversalDelta,
                body.reason,
                body.actor_user_id,
                `rev-adj:${reviewId}`,
              ]
            );
            await appendAudit(
              client,
              item.site_id,
              "part_bin",
              p.bin_id,
              body.actor_user_id,
              "rejected_late_count_adjustment",
              { count_movement_id: p.movement_id, applied_delta: appliedDelta },
              { adjustment_id: adjId, reversal_delta: reversalDelta },
              body.reason
            );
          }
        } else if (item.kind === "meter_reading") {
          const p = item.payload as MeterReadingPayload;
          // WO rule 18: a rejected late meter reading is marked void and ignored for due points (never deleted)
          if (item.physical_fact_applied) {
            await client.query(
              `UPDATE meter_readings SET voided = TRUE, void_reason = $1 WHERE id = $2`,
              [body.reason, p.reading_id]
            );
          } else {
            // Held guest reading: record as voided so it is kept in history and ignored for due points
            await client.query(
              `INSERT INTO meter_readings (id, site_id, asset_id, meter_id, value, occurred_at, voided, void_reason, actor_user_id, device_id, idempotency_key)
               VALUES ($1,$2,$3,$4,$5,$6,TRUE,$7,$8,$9,$10)
               ON CONFLICT (id) DO UPDATE SET voided = TRUE, void_reason = EXCLUDED.void_reason`,
              [
                p.reading_id,
                item.site_id,
                p.asset_id,
                p.meter_id,
                p.value,
                p.occurred_at,
                body.reason,
                item.actor_user_id,
                item.device_id,
                item.idempotency_key,
              ]
            );
          }
          await appendAudit(
            client,
            item.site_id,
            "meter_reading",
            p.reading_id,
            body.actor_user_id,
            "voided_late_meter_reading",
            { voided: false },
            { voided: true },
            body.reason
          );
        }

        await client.query(
          `UPDATE review_queue
           SET status = 'rejected', decision_reason = $1, recharge_target = $2
           WHERE id = $3`,
          [body.reason, body.recharge_target ?? null, reviewId]
        );
      } else {
        // Accept
        if (item.kind === "part_movement") {
          const p = item.payload as PartMovementPayload;
          if (!item.physical_fact_applied) {
            await applyPartMovementPhysical(
              client,
              {
                idempotency_key: item.idempotency_key,
                site_id: item.site_id,
                device_id: item.device_id,
                actor_user_id: item.actor_user_id,
                kind: "part_movement",
                payload: p,
              },
              p,
              false
            );
          } else {
            await client.query(
              `UPDATE part_movements SET charge_status = 'charged' WHERE id = $1`,
              [p.movement_id]
            );
          }
        } else if (item.kind === "meter_reading") {
          const p = item.payload as MeterReadingPayload;
          if (!item.physical_fact_applied) {
            await applyMeterReadingPhysical(
              client,
              {
                idempotency_key: item.idempotency_key,
                site_id: item.site_id,
                device_id: item.device_id,
                actor_user_id: item.actor_user_id,
                kind: "meter_reading",
                payload: p,
              },
              p
            );
          }
        } else if (item.kind === "time_log") {
          const p = item.payload as TimeLogPayload;
          await client.query(
            `INSERT INTO time_logs (id, site_id, work_order_id, minutes, occurred_at, actor_user_id, device_id, idempotency_key)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
             ON CONFLICT (id) DO NOTHING`,
            [
              p.log_id,
              item.site_id,
              p.work_order_id,
              p.minutes,
              p.occurred_at,
              item.actor_user_id,
              item.device_id,
              item.idempotency_key,
            ]
          );
        } else if (item.kind === "checklist_completion") {
          const p = item.payload as ChecklistCompletionPayload;
          await client.query(
            `INSERT INTO checklist_completions (id, site_id, work_order_id, step_id, result, value, occurred_at, actor_user_id, device_id, idempotency_key)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
             ON CONFLICT (id) DO NOTHING`,
            [
              p.completion_id,
              item.site_id,
              p.work_order_id,
              p.step_id,
              p.result,
              p.value,
              p.occurred_at,
              item.actor_user_id,
              item.device_id,
              item.idempotency_key,
            ]
          );
        } else if (
          item.kind === "work_order_patch" ||
          item.kind === "work_order_closeout"
        ) {
          const p = item.payload as
            | WorkOrderPatchPayload
            | WorkOrderCloseoutPayload;
          const woRes = await client.query<WorkOrderRecord>(
            `SELECT * FROM work_orders WHERE id = $1 FOR UPDATE`,
            [p.work_order_id]
          );
          const wo = woRes.rows[0];
          const isCancelledOrRetired =
            item.reasons.includes("work_order_cancelled") ||
            item.reasons.includes("asset_retired");
          const isClosed = item.reasons.includes("work_order_closed");

          const nextVersion = wo.version + 1;
          const nextFieldVersions = { ...(wo.field_versions ?? {}) };
          const setClauses: string[] = [];
          const params: unknown[] = [];
          let idx = 1;

          for (const [field, value] of Object.entries(p.changed_fields)) {
            if (!MUTABLE_WO_FIELDS.has(field)) continue;
            // WO rule 18: on a Cancelled WO or Retired asset, status never changes
            if (isCancelledOrRetired && field === "status") continue;
            setClauses.push(`${field} = $${idx++}`);
            params.push(value);
            nextFieldVersions[field] = nextVersion;
          }

          if (isClosed) {
            setClauses.push(`reopened_count = reopened_count + 1`);
            setClauses.push(`last_reopen_reason = $${idx++}`);
            params.push("late offline entry");
          }

          setClauses.push(`version = $${idx++}`);
          params.push(nextVersion);
          setClauses.push(`field_versions = $${idx++}::jsonb`);
          params.push(JSON.stringify(nextFieldVersions));
          setClauses.push(`updated_at = NOW()`);
          params.push(wo.id);

          await client.query(
            `UPDATE work_orders SET ${setClauses.join(", ")} WHERE id = $${idx}`,
            params
          );

          await appendAudit(
            client,
            item.site_id,
            "work_order",
            wo.id,
            body.actor_user_id,
            isClosed ? "reopen_late_offline_entry" : "accepted_late_entry",
            { status: wo.status, version: wo.version },
            { version: nextVersion },
            isClosed ? "late offline entry" : body.reason ?? "accepted"
          );
        }

        await client.query(
          `UPDATE review_queue SET status = 'accepted', decision_reason = $1 WHERE id = $2`,
          [body.reason ?? "accepted", reviewId]
        );
      }

      await appendChangeLog(
        client,
        item.site_id,
        "review_queue",
        reviewId,
        body.decision,
        { decision: body.decision }
      );

      const updated = (
        await client.query<ReviewQueueRecord>(
          `SELECT * FROM review_queue WHERE id = $1`,
          [reviewId]
        )
      ).rows[0];
      await client.query("COMMIT");
      return updated;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const method = req.method ?? "GET";

      if (method === "POST" && url.pathname === "/sync/push") {
        const buf = await readBodyBuffer(req);
        const body = JSON.parse(buf.toString("utf8")) as PushMutationRequest;
        const result = await handlePushMutation(body);
        sendJson(res, 200, result);
        return;
      }

      if (method === "GET" && url.pathname === "/sync/pull") {
        const siteId = url.searchParams.get("site_id") ?? "site-1";
        const cursor = Number(url.searchParams.get("cursor") ?? "0");
        const limit = Number(url.searchParams.get("limit") ?? "1000");

        const changesRes = await pool.query<{
          sync_seq: string;
          entity_type: string;
          entity_id: string;
          operation: string;
          payload: unknown;
        }>(
          `SELECT sync_seq, entity_type, entity_id, operation, payload
           FROM change_log
           WHERE site_id = $1 AND sync_seq > $2
           ORDER BY sync_seq ASC
           LIMIT $3`,
          [siteId, cursor, limit]
        );
        const changes = changesRes.rows.map((r) => ({
          sync_seq: Number(r.sync_seq),
          entity_type: r.entity_type,
          entity_id: r.entity_id,
          operation: r.operation,
          payload: r.payload,
        }));
        const nextCursor =
          changes.length > 0 ? changes[changes.length - 1].sync_seq : cursor;

        const [wos, bins, conflicts, reviews] = await Promise.all([
          pool.query<WorkOrderRecord>(
            `SELECT * FROM work_orders WHERE site_id = $1 ORDER BY id ASC`,
            [siteId]
          ),
          pool.query(
            `SELECT * FROM parts_bins WHERE site_id = $1 ORDER BY id ASC`,
            [siteId]
          ),
          pool.query<SyncConflictRecord>(
            `SELECT * FROM sync_conflicts WHERE site_id = $1 AND status = 'open' ORDER BY created_at ASC`,
            [siteId]
          ),
          pool.query<ReviewQueueRecord>(
            `SELECT * FROM review_queue WHERE site_id = $1 ORDER BY created_at ASC`,
            [siteId]
          ),
        ]);

        const payload: PullResponse = {
          cursor,
          next_cursor: nextCursor,
          changes,
          work_orders: wos.rows,
          parts_bins: bins.rows,
          open_conflicts: conflicts.rows,
          review_queue: reviews.rows,
        };
        sendJson(res, 200, payload);
        return;
      }

      const closeMatch = url.pathname.match(/^\/work-orders\/([^/]+)\/close$/);
      if (method === "POST" && closeMatch) {
        const buf = await readBodyBuffer(req);
        const body = JSON.parse(buf.toString("utf8")) as {
          actor_user_id: string;
        };
        const updated = await handleCloseWorkOrder(
          closeMatch[1],
          body.actor_user_id
        );
        sendJson(res, 200, updated);
        return;
      }

      const conflictMatch = url.pathname.match(
        /^\/sync\/conflicts\/([^/]+)\/resolve$/
      );
      if (method === "POST" && conflictMatch) {
        const buf = await readBodyBuffer(req);
        const body = JSON.parse(buf.toString("utf8"));
        const result = await handleResolveConflict(conflictMatch[1], body);
        sendJson(res, 200, result);
        return;
      }

      const reviewMatch = url.pathname.match(
        /^\/sync\/review-queue\/([^/]+)\/decide$/
      );
      if (method === "POST" && reviewMatch) {
        const buf = await readBodyBuffer(req);
        const body = JSON.parse(buf.toString("utf8"));
        const result = await handleReviewDecision(reviewMatch[1], body);
        sendJson(res, 200, result);
        return;
      }

      // Resumable tus-style upload endpoints
      if (method === "POST" && url.pathname === "/tus/uploads") {
        const buf = await readBodyBuffer(req);
        const body = JSON.parse(buf.toString("utf8")) as {
          attachment_id: string;
          site_id: string;
          work_order_id: string;
          kind: "photo" | "voice_note";
          filename: string;
          total_bytes: number;
          sha256: string;
          actor_user_id: string;
          device_id: string;
          idempotency_key: string;
        };

        await pool.query(
          `INSERT INTO attachments (id, site_id, work_order_id, kind, filename, total_bytes, uploaded_bytes, expected_sha256, upload_state, actor_user_id, device_id, idempotency_key)
           VALUES ($1,$2,$3,$4,$5,$6,0,$7,'uploading',$8,$9,$10)
           ON CONFLICT (id) DO UPDATE SET
             kind = EXCLUDED.kind,
             filename = EXCLUDED.filename,
             total_bytes = EXCLUDED.total_bytes,
             expected_sha256 = EXCLUDED.expected_sha256,
             upload_state = CASE WHEN attachments.upload_state = 'verified' THEN 'verified' ELSE 'uploading' END`,
          [
            body.attachment_id,
            body.site_id,
            body.work_order_id,
            body.kind,
            body.filename,
            body.total_bytes,
            body.sha256,
            body.actor_user_id,
            body.device_id,
            body.idempotency_key,
          ]
        );

        const filePath = path.join(mediaDir, body.attachment_id);
        if (!fs.existsSync(filePath)) {
          fs.writeFileSync(filePath, Buffer.alloc(0));
        }
        const offset = fs.statSync(filePath).size;
        sendJson(
          res,
          201,
          { attachment_id: body.attachment_id, upload_offset: offset },
          {
            "upload-offset": String(offset),
            location: `/tus/uploads/${body.attachment_id}`,
          }
        );
        return;
      }

      const tusMatch = url.pathname.match(/^\/tus\/uploads\/([^/]+)$/);
      if (tusMatch) {
        const attachmentId = tusMatch[1];
        const filePath = path.join(mediaDir, attachmentId);
        const attRes = await pool.query<{
          total_bytes: number;
          expected_sha256: string;
          upload_state: string;
        }>(
          `SELECT total_bytes, expected_sha256, upload_state FROM attachments WHERE id = $1`,
          [attachmentId]
        );
        if (attRes.rows.length === 0) {
          sendJson(res, 404, { error: "attachment_not_found" });
          return;
        }
        const att = attRes.rows[0];
        const currentOffset = fs.existsSync(filePath)
          ? fs.statSync(filePath).size
          : 0;

        if (method === "HEAD") {
          // If only a placeholder row exists (total_bytes === 0), return 404 so client initializes via POST /tus/uploads
          if (att.total_bytes === 0 && att.upload_state === "pending") {
            sendJson(res, 404, { error: "upload_not_initialized" });
            return;
          }
          res.writeHead(200, {
            "upload-offset": String(currentOffset),
            "upload-length": String(att.total_bytes),
            "x-upload-state": att.upload_state,
          });
          res.end();
          return;
        }

        if (method === "PATCH") {
          const clientOffset = Number(req.headers["upload-offset"] ?? "-1");
          if (clientOffset !== currentOffset) {
            sendJson(res, 409, {
              error: "offset_mismatch",
              expected_offset: currentOffset,
            });
            return;
          }
          const chunk = await readBodyBuffer(req);
          fs.appendFileSync(filePath, chunk);
          const nextOffset = currentOffset + chunk.length;

          if (nextOffset === att.total_bytes) {
            const fullBuf = fs.readFileSync(filePath);
            const actualHash = crypto
              .createHash("sha256")
              .update(fullBuf)
              .digest("hex");
            const verified = actualHash === att.expected_sha256;
            await pool.query(
              `UPDATE attachments
               SET uploaded_bytes = $1, verified_sha256 = $2, upload_state = $3
               WHERE id = $4`,
              [
                nextOffset,
                actualHash,
                verified ? "verified" : "checksum_mismatch",
                attachmentId,
              ]
            );
            sendJson(
              res,
              204,
              {},
              {
                "upload-offset": String(nextOffset),
                "x-upload-state": verified ? "verified" : "checksum_mismatch",
              }
            );
            return;
          }

          await pool.query(
            `UPDATE attachments SET uploaded_bytes = $1, upload_state = 'uploading' WHERE id = $2`,
            [nextOffset, attachmentId]
          );
          res.writeHead(204, {
            "upload-offset": String(nextOffset),
            "x-upload-state": "uploading",
          });
          res.end();
          return;
        }
      }

      sendJson(res, 404, { error: "not_found" });
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      sendJson(res, status, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Could not bind sync server");
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    mediaDir,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      fs.rmSync(mediaDir, { recursive: true, force: true });
    },
  };
}
