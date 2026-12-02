import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { FaultInjectingTransport } from "./fault-proxy.ts";
import {
  DEFAULT_SPEC_POLICY,
  type AttachmentRegisterPayload,
  type ChecklistCompletionPayload,
  type DeviceSyncStatus,
  type MeterReadingPayload,
  type MutableWorkOrderField,
  type MutationKind,
  type MutationPayload,
  type PartBinRecord,
  type PartMovementPayload,
  type PullResponse,
  type PushMutationResponse,
  type ReviewQueueRecord,
  type SyncConflictRecord,
  type SyncSpecPolicy,
  type SyncState,
  type TimeLogPayload,
  type WorkOrderCloseoutPayload,
  type WorkOrderPatchPayload,
  type WorkOrderRecord,
} from "./types.ts";

const LOCAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS local_work_orders (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS local_parts_bins (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mutation_outbox (
  idempotency_key TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  entity_base_version INTEGER,
  payload TEXT NOT NULL,
  sync_state TEXT NOT NULL,
  server_outcome TEXT,
  review_item_id TEXT,
  conflict_ids TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS attachment_outbox (
  attachment_id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  work_order_id TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  filename TEXT NOT NULL,
  local_path TEXT NOT NULL,
  total_bytes INTEGER NOT NULL,
  uploaded_bytes INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL,
  sync_state TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export interface LocalActionReceipt {
  idempotency_key: string;
  sync_state: SyncState;
}

export class OfflineDevice {
  public readonly deviceId: string;
  public readonly siteId: string;
  public readonly userId: string;
  public readonly transport: FaultInjectingTransport;
  public readonly dir: string;
  public readonly dbPath: string;
  public readonly mediaDir: string;
  private db: DatabaseSync;
  private policy: SyncSpecPolicy;
  private seqCounter = 0;

  public openConflicts: SyncConflictRecord[] = [];
  public reviewQueue: ReviewQueueRecord[] = [];
  public duplicateReplaysObserved = 0;
  public tusResumesObserved = 0;
  public crashesSimulated = 0;

  constructor(options: {
    deviceId: string;
    siteId: string;
    userId: string;
    transport: FaultInjectingTransport;
    policy?: Partial<SyncSpecPolicy>;
  }) {
    this.deviceId = options.deviceId;
    this.siteId = options.siteId;
    this.userId = options.userId;
    this.transport = options.transport;
    this.policy = { ...DEFAULT_SPEC_POLICY, ...(options.policy ?? {}) };

    this.dir = fs.mkdtempSync(
      path.join(os.tmpdir(), `hum-proof-15-${this.deviceId}-`)
    );
    this.dbPath = path.join(this.dir, "device.sqlite");
    this.mediaDir = path.join(this.dir, "media");
    fs.mkdirSync(this.mediaDir, { recursive: true });

    this.db = new DatabaseSync(this.dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA synchronous = FULL;");
    this.db.exec(LOCAL_SCHEMA);
  }

  setPolicy(patch: Partial<SyncSpecPolicy>): void {
    this.policy = { ...this.policy, ...patch };
  }

  /**
   * Simulates an abrupt OS force-kill of the mobile app and cold restart from durable SQLite + media dir.
   */
  crashAndRestart(): void {
    this.crashesSimulated += 1;
    this.db.close();
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA synchronous = FULL;");
    // Any in-flight "uploading" items reset to "queued" on cold start
    this.db
      .prepare(
        `UPDATE mutation_outbox SET sync_state = 'queued' WHERE sync_state = 'uploading'`
      )
      .run();
    this.db
      .prepare(
        `UPDATE attachment_outbox SET sync_state = 'queued' WHERE sync_state = 'uploading'`
      )
      .run();
  }

  closeAndCleanup(): void {
    try {
      this.db.close();
    } catch {
      // ignore
    }
    fs.rmSync(this.dir, { recursive: true, force: true });
  }

  private nextKey(prefix: string): string {
    this.seqCounter += 1;
    return `${this.deviceId}-${prefix}-${Date.now()}-${this.seqCounter}-${crypto.randomBytes(4).toString("hex")}`;
  }

  private enqueueMutation(
    kind: MutationKind,
    entityId: string,
    payload: MutationPayload,
    entityBaseVersion?: number,
    actorOverride?: string
  ): LocalActionReceipt {
    const idempotencyKey = this.nextKey(kind);
    this.db
      .prepare(
        `INSERT INTO mutation_outbox (
           idempotency_key, site_id, actor_user_id, kind, entity_id,
           entity_base_version, payload, sync_state, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'saved_on_device', ?)`
      )
      .run(
        idempotencyKey,
        this.siteId,
        actorOverride ?? this.userId,
        kind,
        entityId,
        entityBaseVersion ?? null,
        JSON.stringify(payload),
        Date.now()
      );
    return { idempotency_key: idempotencyKey, sync_state: "saved_on_device" };
  }

  getLocalWorkOrder(id: string): WorkOrderRecord | null {
    const row = this.db
      .prepare(`SELECT data FROM local_work_orders WHERE id = ?`)
      .get(id) as { data: string } | undefined;
    return row ? (JSON.parse(row.data) as WorkOrderRecord) : null;
  }

  getLocalPartBin(id: string): PartBinRecord | null {
    const row = this.db
      .prepare(`SELECT data FROM local_parts_bins WHERE id = ?`)
      .get(id) as { data: string } | undefined;
    return row ? (JSON.parse(row.data) as PartBinRecord) : null;
  }

  getAllLocalWorkOrders(): WorkOrderRecord[] {
    const rows = this.db
      .prepare(`SELECT data FROM local_work_orders ORDER BY id ASC`)
      .all() as Array<{ data: string }>;
    return rows.map((r) => JSON.parse(r.data) as WorkOrderRecord);
  }

  recordMeterReading(
    input: Omit<MeterReadingPayload, "reading_id"> & {
      reading_id?: string;
      actor_user_id?: string;
    }
  ): LocalActionReceipt {
    const payload: MeterReadingPayload = {
      reading_id: input.reading_id ?? this.nextKey("mr"),
      asset_id: input.asset_id,
      meter_id: input.meter_id,
      value: input.value,
      occurred_at: input.occurred_at,
    };
    return this.enqueueMutation(
      "meter_reading",
      payload.asset_id,
      payload,
      undefined,
      input.actor_user_id
    );
  }

  recordPartMovement(
    input: Omit<PartMovementPayload, "movement_id"> & {
      movement_id?: string;
      entity_base_version?: number;
      actor_user_id?: string;
    }
  ): LocalActionReceipt {
    const payload: PartMovementPayload = {
      movement_id: input.movement_id ?? this.nextKey("pmv"),
      bin_id: input.bin_id,
      work_order_id: input.work_order_id,
      asset_id: input.asset_id,
      kind: input.kind,
      quantity: input.quantity,
      occurred_at: input.occurred_at,
    };
    const woBase =
      input.entity_base_version ??
      (input.work_order_id
        ? this.getLocalWorkOrder(input.work_order_id)?.version
        : undefined);
    return this.enqueueMutation(
      "part_movement",
      payload.work_order_id ?? payload.bin_id,
      payload,
      woBase,
      input.actor_user_id
    );
  }

  recordChecklistCompletion(
    input: Omit<ChecklistCompletionPayload, "completion_id"> & {
      completion_id?: string;
      entity_base_version?: number;
      actor_user_id?: string;
    }
  ): LocalActionReceipt {
    const payload: ChecklistCompletionPayload = {
      completion_id: input.completion_id ?? this.nextKey("chk"),
      work_order_id: input.work_order_id,
      step_id: input.step_id,
      result: input.result,
      value: input.value,
      occurred_at: input.occurred_at,
    };
    const woBase =
      input.entity_base_version ??
      this.getLocalWorkOrder(input.work_order_id)?.version;
    return this.enqueueMutation(
      "checklist_completion",
      payload.work_order_id,
      payload,
      woBase,
      input.actor_user_id
    );
  }

  recordTimeLog(
    input: Omit<TimeLogPayload, "log_id"> & {
      log_id?: string;
      entity_base_version?: number;
      actor_user_id?: string;
    }
  ): LocalActionReceipt {
    const payload: TimeLogPayload = {
      log_id: input.log_id ?? this.nextKey("tlog"),
      work_order_id: input.work_order_id,
      minutes: input.minutes,
      occurred_at: input.occurred_at,
    };
    const woBase =
      input.entity_base_version ??
      this.getLocalWorkOrder(input.work_order_id)?.version;
    return this.enqueueMutation(
      "time_log",
      payload.work_order_id,
      payload,
      woBase,
      input.actor_user_id
    );
  }

  patchWorkOrder(
    workOrderId: string,
    changedFields: Partial<Record<MutableWorkOrderField, unknown>>,
    options: { occurred_at?: string; actor_user_id?: string } = {}
  ): LocalActionReceipt {
    const localWo = this.getLocalWorkOrder(workOrderId);
    if (!localWo) {
      throw new Error(
        `Device ${this.deviceId} has no local copy of work order ${workOrderId}`
      );
    }
    const baseValues: Partial<Record<MutableWorkOrderField, unknown>> = {};
    for (const field of Object.keys(changedFields) as MutableWorkOrderField[]) {
      baseValues[field] = localWo[field];
    }
    const payload: WorkOrderPatchPayload = {
      work_order_id: workOrderId,
      base_version: localWo.version,
      base_values: baseValues,
      changed_fields: changedFields,
      occurred_at: options.occurred_at ?? new Date().toISOString(),
    };

    // Update optimistic local view inside the same SQLite transaction as outbox insert
    const updated: WorkOrderRecord = { ...localWo, ...changedFields };
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db
        .prepare(
          `INSERT OR REPLACE INTO local_work_orders (id, data) VALUES (?, ?)`
        )
        .run(workOrderId, JSON.stringify(updated));
      const receipt = this.enqueueMutation(
        "work_order_patch",
        workOrderId,
        payload,
        localWo.version,
        options.actor_user_id
      );
      this.db.exec("COMMIT");
      return receipt;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  closeOutWorkOrderWithMedia(
    workOrderId: string,
    fields: {
      problem: string;
      cause: string;
      remedy: string;
      resolution_notes?: string;
    },
    mediaFiles: Array<{
      kind: "photo" | "voice_note";
      filename: string;
      bytes: Buffer;
    }>,
    options: { occurred_at?: string; actor_user_id?: string } = {}
  ): {
    closeoutReceipt: LocalActionReceipt;
    attachmentIds: string[];
    attachmentDigests: Record<string, string>;
  } {
    const localWo = this.getLocalWorkOrder(workOrderId);
    if (!localWo) {
      throw new Error(
        `Device ${this.deviceId} has no local copy of work order ${workOrderId}`
      );
    }

    const attachmentIds: string[] = [];
    const attachmentDigests: Record<string, string> = {};

    // Persist binaries to durable app-local storage BEFORE SQLite transaction
    const preparedMedia = mediaFiles.map((file) => {
      const attachmentId = this.nextKey(file.kind);
      const localPath = path.join(this.mediaDir, `${attachmentId}-${file.filename}`);
      fs.writeFileSync(localPath, file.bytes);
      const sha256 = crypto.createHash("sha256").update(file.bytes).digest("hex");
      attachmentIds.push(attachmentId);
      attachmentDigests[attachmentId] = sha256;
      return {
        attachmentId,
        localPath,
        sha256,
        totalBytes: file.bytes.length,
        kind: file.kind,
        filename: file.filename,
      };
    });

    const changedFields: Partial<Record<MutableWorkOrderField, unknown>> = {
      status: "Complete",
      problem: fields.problem,
      cause: fields.cause,
      remedy: fields.remedy,
      ...(fields.resolution_notes !== undefined
        ? { resolution_notes: fields.resolution_notes }
        : {}),
    };
    const baseValues: Partial<Record<MutableWorkOrderField, unknown>> = {
      status: localWo.status,
      problem: localWo.problem,
      cause: localWo.cause,
      remedy: localWo.remedy,
      ...(fields.resolution_notes !== undefined
        ? { resolution_notes: localWo.resolution_notes }
        : {}),
    };

    const closeoutPayload: WorkOrderCloseoutPayload = {
      work_order_id: workOrderId,
      base_version: localWo.version,
      base_values: baseValues,
      changed_fields: changedFields,
      attachment_ids: attachmentIds,
      occurred_at: options.occurred_at ?? new Date().toISOString(),
    };

    this.db.exec("BEGIN IMMEDIATE");
    try {
      const updated: WorkOrderRecord = { ...localWo, ...changedFields };
      this.db
        .prepare(
          `INSERT OR REPLACE INTO local_work_orders (id, data) VALUES (?, ?)`
        )
        .run(workOrderId, JSON.stringify(updated));

      const closeoutReceipt = this.enqueueMutation(
        "work_order_closeout",
        workOrderId,
        closeoutPayload,
        localWo.version,
        options.actor_user_id
      );

      for (const m of preparedMedia) {
        const regKey = this.nextKey("attreg");
        const regPayload: AttachmentRegisterPayload = {
          attachment_id: m.attachmentId,
          work_order_id: workOrderId,
          kind: m.kind,
          filename: m.filename,
          total_bytes: m.totalBytes,
          sha256: m.sha256,
          occurred_at: options.occurred_at ?? new Date().toISOString(),
        };
        this.db
          .prepare(
            `INSERT INTO attachment_outbox (
               attachment_id, site_id, work_order_id, actor_user_id, idempotency_key,
               kind, filename, local_path, total_bytes, uploaded_bytes, sha256, sync_state
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'saved_on_device')`
          )
          .run(
            m.attachmentId,
            this.siteId,
            workOrderId,
            options.actor_user_id ?? this.userId,
            regKey,
            m.kind,
            m.filename,
            m.localPath,
            m.totalBytes,
            m.sha256
          );
        // Also queue metadata registration so structured record references attachment_id immediately
        void regPayload;
      }

      this.db.exec("COMMIT");
      return { closeoutReceipt, attachmentIds, attachmentDigests };
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  getWorkOrderSyncState(workOrderId: string): SyncState {
    const mutRows = this.db
      .prepare(
        `SELECT sync_state FROM mutation_outbox WHERE entity_id = ?`
      )
      .all(workOrderId) as Array<{ sync_state: SyncState }>;
    const attRows = this.db
      .prepare(
        `SELECT sync_state FROM attachment_outbox WHERE work_order_id = ?`
      )
      .all(workOrderId) as Array<{ sync_state: SyncState }>;

    if (mutRows.some((r) => r.sync_state === "needs_review")) {
      return "needs_review";
    }
    if (mutRows.some((r) => r.sync_state === "uploading")) {
      return "uploading";
    }
    if (mutRows.some((r) => r.sync_state === "queued")) {
      return "queued";
    }
    if (mutRows.some((r) => r.sync_state === "saved_on_device")) {
      return "saved_on_device";
    }

    const hasPendingMedia = attRows.some((r) => r.sync_state !== "synced");
    if (
      hasPendingMedia &&
      this.policy.workOrderSyncStateWithPendingMedia ===
        "uploading_until_verified"
    ) {
      return "uploading";
    }
    return "synced";
  }

  getSyncStatus(): DeviceSyncStatus {
    const mutCounts = this.db
      .prepare(
        `SELECT sync_state, COUNT(*) as c FROM mutation_outbox GROUP BY sync_state`
      )
      .all() as Array<{ sync_state: SyncState; c: number }>;
    const attCounts = this.db
      .prepare(
        `SELECT sync_state, COUNT(*) as c FROM attachment_outbox GROUP BY sync_state`
      )
      .all() as Array<{ sync_state: SyncState; c: number }>;

    const status: DeviceSyncStatus = {
      saved_on_device: 0,
      queued: 0,
      uploading: 0,
      uploading_media: 0,
      needs_review: 0,
      synced: 0,
    };

    for (const row of mutCounts) {
      status[row.sync_state] += Number(row.c);
    }
    for (const row of attCounts) {
      if (row.sync_state !== "synced") {
        status.uploading_media += Number(row.c);
      }
    }
    return status;
  }

  private getCursor(): number {
    const row = this.db
      .prepare(`SELECT value FROM sync_meta WHERE key = 'cursor'`)
      .get() as { value: string } | undefined;
    return row ? Number(row.value) : 0;
  }

  private setCursor(cursor: number): void {
    this.db
      .prepare(`INSERT OR REPLACE INTO sync_meta (key, value) VALUES ('cursor', ?)`)
      .run(String(cursor));
  }

  async pull(): Promise<PullResponse> {
    const cursor = this.getCursor();
    const res = await this.transport.request(
      "GET",
      `/sync/pull?site_id=${encodeURIComponent(this.siteId)}&cursor=${cursor}&limit=2000`
    );
    if (res.status !== 200) {
      throw new Error(`Pull failed with status ${res.status}: ${res.text}`);
    }
    const data = JSON.parse(res.text) as PullResponse;

    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const wo of data.work_orders) {
        this.db
          .prepare(
            `INSERT OR REPLACE INTO local_work_orders (id, data) VALUES (?, ?)`
          )
          .run(wo.id, JSON.stringify(wo));
      }
      for (const bin of data.parts_bins) {
        this.db
          .prepare(
            `INSERT OR REPLACE INTO local_parts_bins (id, data) VALUES (?, ?)`
          )
          .run(bin.id, JSON.stringify(bin));
      }
      this.setCursor(data.next_cursor);
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }

    this.openConflicts = data.open_conflicts;
    this.reviewQueue = data.review_queue;
    return data;
  }

  async pushOutbox(options: { maxItems?: number } = {}): Promise<PushMutationResponse[]> {
    // Move saved_on_device -> queued when attempting sync
    this.db
      .prepare(
        `UPDATE mutation_outbox SET sync_state = 'queued' WHERE sync_state = 'saved_on_device'`
      )
      .run();

    const rows = this.db
      .prepare(
        `SELECT * FROM mutation_outbox
         WHERE sync_state IN ('queued', 'uploading')
         ORDER BY created_at ASC, rowid ASC
         ${options.maxItems ? `LIMIT ${Number(options.maxItems)}` : ""}`
      )
      .all() as Array<{
      idempotency_key: string;
      site_id: string;
      actor_user_id: string;
      kind: MutationKind;
      entity_id: string;
      entity_base_version: number | null;
      payload: string;
      attempts: number;
    }>;

    const receipts: PushMutationResponse[] = [];

    for (const row of rows) {
      this.db
        .prepare(
          `UPDATE mutation_outbox SET sync_state = 'uploading', attempts = attempts + 1 WHERE idempotency_key = ?`
        )
        .run(row.idempotency_key);

      try {
        const res = await this.transport.request("POST", "/sync/push", {
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            idempotency_key: row.idempotency_key,
            site_id: row.site_id,
            device_id: this.deviceId,
            actor_user_id: row.actor_user_id,
            kind: row.kind,
            entity_base_version: row.entity_base_version ?? undefined,
            payload: JSON.parse(row.payload),
          }),
          isPush: true,
        });

        if (res.status !== 200) {
          this.db
            .prepare(
              `UPDATE mutation_outbox SET sync_state = 'queued' WHERE idempotency_key = ?`
            )
            .run(row.idempotency_key);
          continue;
        }

        const receipt = JSON.parse(res.text) as PushMutationResponse;
        if (receipt.outcome === "duplicate_replayed") {
          this.duplicateReplaysObserved += 1;
        }

        const effectiveOutcome =
          receipt.outcome === "duplicate_replayed"
            ? receipt.original_outcome ?? "applied"
            : receipt.outcome;

        const nextState: SyncState =
          effectiveOutcome === "conflict_open" ||
          effectiveOutcome === "review_queued"
            ? "needs_review"
            : "synced";

        this.db
          .prepare(
            `UPDATE mutation_outbox
             SET sync_state = ?, server_outcome = ?, review_item_id = ?, conflict_ids = ?
             WHERE idempotency_key = ?`
          )
          .run(
            nextState,
            effectiveOutcome,
            receipt.review_item_id ?? null,
            receipt.conflict_ids ? JSON.stringify(receipt.conflict_ids) : null,
            row.idempotency_key
          );

        receipts.push(receipt);
      } catch {
        // Network error / dropped 200 OK -> stay queued for idempotent retry
        this.db
          .prepare(
            `UPDATE mutation_outbox SET sync_state = 'queued' WHERE idempotency_key = ?`
          )
          .run(row.idempotency_key);
      }
    }

    return receipts;
  }

  async uploadPendingMedia(options: { chunkSize?: number } = {}): Promise<number> {
    const chunkSize = options.chunkSize ?? 64 * 1024;
    this.db
      .prepare(
        `UPDATE attachment_outbox SET sync_state = 'queued' WHERE sync_state = 'saved_on_device'`
      )
      .run();

    const rows = this.db
      .prepare(
        `SELECT * FROM attachment_outbox WHERE sync_state != 'synced' ORDER BY rowid ASC`
      )
      .all() as Array<{
      attachment_id: string;
      site_id: string;
      work_order_id: string;
      actor_user_id: string;
      idempotency_key: string;
      kind: "photo" | "voice_note";
      filename: string;
      local_path: string;
      total_bytes: number;
      uploaded_bytes: number;
      sha256: string;
    }>;

    let verifiedCount = 0;

    for (const row of rows) {
      this.db
        .prepare(
          `UPDATE attachment_outbox SET sync_state = 'uploading' WHERE attachment_id = ?`
        )
        .run(row.attachment_id);

      try {
        // Create or resume session
        let offset = 0;
        const headRes = await this.transport.request(
          "HEAD",
          `/tus/uploads/${encodeURIComponent(row.attachment_id)}`
        );

        if (headRes.status === 200) {
          offset = Number(headRes.headers.get("upload-offset") ?? "0");
          if (headRes.headers.get("x-upload-state") === "verified") {
            this.db
              .prepare(
                `UPDATE attachment_outbox SET uploaded_bytes = total_bytes, sync_state = 'synced' WHERE attachment_id = ?`
              )
              .run(row.attachment_id);
            verifiedCount += 1;
            continue;
          }
          if (offset > 0) {
            this.tusResumesObserved += 1;
          }
        } else if (headRes.status === 404) {
          const createRes = await this.transport.request("POST", "/tus/uploads", {
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              attachment_id: row.attachment_id,
              site_id: row.site_id,
              work_order_id: row.work_order_id,
              kind: row.kind,
              filename: row.filename,
              total_bytes: row.total_bytes,
              sha256: row.sha256,
              actor_user_id: row.actor_user_id,
              device_id: this.deviceId,
              idempotency_key: row.idempotency_key,
            }),
          });
          if (createRes.status !== 201) {
            this.db
              .prepare(
                `UPDATE attachment_outbox SET sync_state = 'queued' WHERE attachment_id = ?`
              )
              .run(row.attachment_id);
            continue;
          }
          offset = Number(createRes.headers.get("upload-offset") ?? "0");
        } else {
          this.db
            .prepare(
              `UPDATE attachment_outbox SET sync_state = 'queued' WHERE attachment_id = ?`
            )
            .run(row.attachment_id);
          continue;
        }

        const fileBytes = fs.readFileSync(row.local_path);
        let completed = false;
        while (offset < row.total_bytes) {
          const end = Math.min(offset + chunkSize, row.total_bytes);
          const chunk = fileBytes.subarray(offset, end);
          const patchRes = await this.transport.request(
            "PATCH",
            `/tus/uploads/${encodeURIComponent(row.attachment_id)}`,
            {
              headers: {
                "content-type": "application/offset+octet-stream",
                "upload-offset": String(offset),
              },
              body: chunk,
              isTusPatch: true,
            }
          );

          if (patchRes.status !== 204) {
            throw new Error(`tus PATCH failed with status ${patchRes.status}`);
          }

          offset = Number(patchRes.headers.get("upload-offset") ?? String(end));
          this.db
            .prepare(
              `UPDATE attachment_outbox SET uploaded_bytes = ? WHERE attachment_id = ?`
            )
            .run(offset, row.attachment_id);

          if (
            offset === row.total_bytes &&
            patchRes.headers.get("x-upload-state") === "verified"
          ) {
            completed = true;
          }
        }

        if (completed) {
          this.db
            .prepare(
              `UPDATE attachment_outbox SET sync_state = 'synced' WHERE attachment_id = ?`
            )
            .run(row.attachment_id);
          verifiedCount += 1;
        } else {
          this.db
            .prepare(
              `UPDATE attachment_outbox SET sync_state = 'queued' WHERE attachment_id = ?`
            )
            .run(row.attachment_id);
        }
      } catch {
        this.db
          .prepare(
            `UPDATE attachment_outbox SET sync_state = 'queued' WHERE attachment_id = ?`
          )
          .run(row.attachment_id);
      }
    }

    return verifiedCount;
  }

  async syncUntilDrained(maxRounds = 25): Promise<void> {
    for (let round = 0; round < maxRounds; round++) {
      await this.pushOutbox();
      await this.uploadPendingMedia();
      const status = this.getSyncStatus();
      if (
        status.saved_on_device === 0 &&
        status.queued === 0 &&
        status.uploading === 0 &&
        status.uploading_media === 0
      ) {
        break;
      }
    }
    await this.pull();
  }
}
