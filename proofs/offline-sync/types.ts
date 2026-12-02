export type SyncState =
  | "saved_on_device"
  | "queued"
  | "uploading"
  | "synced"
  | "needs_review";

export type WorkOrderStatus =
  | "Requested"
  | "Approved"
  | "Planned"
  | "Scheduled"
  | "In progress"
  | "On hold"
  | "Complete"
  | "Closed"
  | "Cancelled";

export type AssetState = "In service" | "Out of service" | "In storage" | "Retired";

export type MutableWorkOrderField =
  | "status"
  | "priority"
  | "lead_user_id"
  | "scheduled_shift"
  | "resolution_notes"
  | "problem"
  | "cause"
  | "remedy";

export interface WorkOrderRecord {
  id: string;
  site_id: string;
  asset_id: string;
  title: string;
  status: WorkOrderStatus;
  priority: number;
  lead_user_id: string | null;
  scheduled_shift: string | null;
  resolution_notes: string | null;
  problem: string | null;
  cause: string | null;
  remedy: string | null;
  version: number;
  field_versions: Record<string, number>;
  completed_by: string | null;
  completed_at_version: number | null;
  reopened_count: number;
  last_reopen_reason: string | null;
  updated_at: string;
}

export interface AssetRecord {
  id: string;
  site_id: string;
  name: string;
  state: AssetState;
  version: number;
  updated_at: string;
}

export interface PartBinRecord {
  id: string;
  site_id: string;
  part_id: string;
  bin_code: string;
  on_hand: number;
  last_count_at: string | null;
  needs_recount: boolean;
  version: number;
}

export interface MeterRuleRecord {
  id: string;
  site_id: string;
  asset_id: string;
  meter_id: string;
  interval: number;
  next_due_reading: number;
}

export interface GuestAccessRecord {
  user_id: string;
  expires_at: string;
  revoked: boolean;
}

export type MutationKind =
  | "meter_reading"
  | "part_movement"
  | "checklist_completion"
  | "time_log"
  | "work_order_patch"
  | "work_order_closeout"
  | "attachment_register";

export interface MeterReadingPayload {
  reading_id: string;
  asset_id: string;
  meter_id: string;
  value: number;
  occurred_at: string;
}

export interface PartMovementPayload {
  movement_id: string;
  bin_id: string;
  work_order_id: string | null;
  asset_id: string | null;
  kind: "issue" | "return" | "cycle_count";
  quantity: number;
  occurred_at: string;
}

export interface ChecklistCompletionPayload {
  completion_id: string;
  work_order_id: string;
  step_id: string;
  result: "pass" | "fail" | "reading" | "note";
  value: string;
  occurred_at: string;
}

export interface TimeLogPayload {
  log_id: string;
  work_order_id: string;
  minutes: number;
  occurred_at: string;
}

export interface WorkOrderPatchPayload {
  work_order_id: string;
  base_version: number;
  base_values: Partial<Record<MutableWorkOrderField, unknown>>;
  changed_fields: Partial<Record<MutableWorkOrderField, unknown>>;
  occurred_at: string;
}

export interface WorkOrderCloseoutPayload {
  work_order_id: string;
  base_version: number;
  base_values: Partial<Record<MutableWorkOrderField, unknown>>;
  changed_fields: Partial<Record<MutableWorkOrderField, unknown>>;
  attachment_ids: string[];
  occurred_at: string;
}

export interface AttachmentRegisterPayload {
  attachment_id: string;
  work_order_id: string;
  kind: "photo" | "voice_note";
  filename: string;
  total_bytes: number;
  sha256: string;
  occurred_at: string;
}

export type MutationPayload =
  | MeterReadingPayload
  | PartMovementPayload
  | ChecklistCompletionPayload
  | TimeLogPayload
  | WorkOrderPatchPayload
  | WorkOrderCloseoutPayload
  | AttachmentRegisterPayload;

export interface PushMutationRequest {
  idempotency_key: string;
  site_id: string;
  device_id: string;
  actor_user_id: string;
  kind: MutationKind;
  entity_base_version?: number;
  payload: MutationPayload;
}

export type MutationOutcome =
  | "applied"
  | "merged"
  | "conflict_open"
  | "review_queued"
  | "duplicate_replayed";

export interface PushMutationResponse {
  idempotency_key: string;
  outcome: MutationOutcome;
  original_outcome?: Exclude<MutationOutcome, "duplicate_replayed">;
  sync_seq: number;
  entity_version?: number;
  conflict_ids?: string[];
  review_item_id?: string;
  late_reasons?: string[];
  physical_fact_applied?: boolean;
  recount_flagged?: boolean;
  pm_work_order_created_id?: string | null;
}

export interface SyncConflictRecord {
  id: string;
  site_id: string;
  entity_type: string;
  entity_id: string;
  field_name: string;
  base_value: unknown;
  server_value: unknown;
  client_value: unknown;
  server_version: number;
  client_base_version: number;
  actor_user_id: string;
  device_id: string;
  idempotency_key: string;
  status: "open" | "resolved";
  resolution_choice: "keep_server" | "keep_client" | "merged" | null;
  resolved_value: unknown;
}

export interface ReviewQueueRecord {
  id: string;
  site_id: string;
  entity_type: string;
  entity_id: string;
  idempotency_key: string;
  actor_user_id: string;
  device_id: string;
  kind: MutationKind;
  reasons: string[];
  also_in_conflict: boolean;
  physical_fact_applied: boolean;
  payload: MutationPayload;
  status: "pending" | "accepted" | "rejected";
  decision_reason: string | null;
  recharge_target: string | null;
}

export interface PullResponse {
  cursor: number;
  next_cursor: number;
  changes: Array<{
    sync_seq: number;
    entity_type: string;
    entity_id: string;
    operation: string;
    payload: unknown;
  }>;
  work_orders: WorkOrderRecord[];
  parts_bins: PartBinRecord[];
  open_conflicts: SyncConflictRecord[];
  review_queue: ReviewQueueRecord[];
}

export interface DeviceSyncStatus {
  saved_on_device: number;
  queued: number;
  uploading: number;
  uploading_media: number;
  needs_review: number;
  synced: number;
}
