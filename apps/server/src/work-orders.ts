import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  type ActorTx,
  createRecord,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AssetWorkView,
  AUTOMATION_ACTOR,
  type BinCountAssignmentCommand,
  type BinCountAssignmentOptions,
  type CloseOut,
  type CloseOutChanges,
  type CloseOutCommand,
  type CloseOutSetting,
  type CloseOutSettingError,
  type CloseOutSettingInput,
  checkWorkOrderStart,
  criticalityOf,
  defaultPrioritySetting,
  type EstimatedCostSuggestion,
  editableWorkOrderFields,
  finishBy,
  type GuestWork,
  guestImportedHistory,
  guestView,
  type HoldCommand,
  type HoldReasonInput,
  type HoldReasons,
  type HoldReasonsError,
  importedHistoryOf,
  isLocked,
  isPriority,
  isUrgency,
  isWorkOrderRefusal,
  isWorkType,
  type LateCloseOut,
  type LateTime,
  labourPlanFields,
  lateCloseOutOf,
  type Media,
  mayLinkDowntimeTo,
  mayMarkCheckOn,
  mayRecordDowntimeOn,
  mayWorkOn,
  mediaOf,
  moveNeedsDayAndShift,
  moveReasonProblem,
  type NewWorkOrder,
  nextStatus,
  optionalText,
  type PartKitCommand,
  type PartReservationCommand,
  type PartShortageFill,
  type PlanChanges,
  PmScheduleError,
  type Priority,
  type PriorityChange,
  type PrioritySetting,
  lateTimeOf as parseLateTime,
  parsePrioritySetting,
  planFields,
  planOf,
  planProblem,
  priorityLevel,
  priorityOf,
  type ReadinessCommand,
  readinessActionFor,
  readinessCommandProblem,
  readinessNoteProblem,
  readinessOf,
  readinessStored,
  readPlanChanges,
  type TimeEntryInput,
  type Urgency,
  unscheduled,
  type WorkOrder,
  type WorkOrderChanges,
  type WorkOrderDetail,
  type WorkOrderError,
  type WorkOrderEvent,
  type WorkOrderMove,
  type WorkOrdersView,
  type WorkOrderTime,
  type WorkSubType,
  workOrderEventOf,
  workOrderFieldsProblem,
  workOrderMoveAction,
  workOrderOf,
  workOrderPlanOf,
  workSubTypeOf,
} from "@hum/session";
import pg, { type Pool, type PoolClient } from "pg";
import {
  actAs,
  guestAssigned,
  type HeldRoles,
  heldList,
  mayDo,
  rolesAt,
  rolesOnWorkOrder,
  siteVisibleTo,
  workOrderVisibleTo,
} from "./access.ts";
import {
  agentFieldsOf,
  agentGrantFieldsOf,
  raisedForGuest,
  withRaisedBy,
  withTitleBy,
} from "./agent-fields.ts";
import { emitStartedFirst } from "./approval-notices.ts";
import { createDowntimeService } from "./asset-downtime.ts";
import { raisedByRule } from "./automation-raised.ts";
import {
  type ChecklistsService,
  createChecklistsService,
  workOrderCreateAction,
} from "./checklists.ts";
import {
  AUTO_CLOSE_ACTOR,
  applyCloseOutCommand,
  applyCloseOutEdit,
  type CloseOutDrafting,
  type CloseOutError,
  closeIfAutomatic,
  closeOutStateOf,
  draftLetsGo,
  draftPendingOn,
  mediaUploading,
  NO_DRAFTING,
  partSuggestionsAt,
  readCloseOut,
  readCloseOutSetting,
  saveCloseOutSetting,
  setDraftHidden,
} from "./close-out.ts";
import { aiFieldsOf, shownDraft } from "./close-out-draft.ts";
import { serviceBookingsOf } from "./direct-purchases.ts";
import {
  emitEvent,
  emitPlanChanges,
  emitWorkOrderCreated,
  readWorkPlan,
} from "./events.ts";
import {
  applyPartKitCommand,
  applyPartReservationCommand,
  applyPartShortageFill,
  lockPartReservations,
  readPartKit,
  readPartReservations,
  readShortageSources,
  readSitePartKitting,
  readSitePickList,
  resolvePartChange,
  setReserveAsKitted,
} from "./part-reservation-store.ts";
import { checkPmCompletion, endPmWorkOrder } from "./pms.ts";
import { reservedParts } from "./reserved-parts.ts";
import {
  createScheduleService,
  crewsOf,
  peopleOf,
  type ScheduleService,
  shiftsOf,
} from "./schedule.ts";
import { type RankedFixes, readRankedFixes } from "./similar-fixes.ts";
import {
  breakInWorkOrderIds,
  createWeekLockService,
  type WeekLockService,
} from "./week-lock.ts";
import {
  approvalRefusedStart,
  tellRejections,
  toldOf,
} from "./work-order-approval-reads.ts";
import {
  approvalAsksOn,
  approvalAtStart,
  askForApproval,
  endCancelledApproval,
  readApprovals,
  recordStartedBefore,
  ruledWorkOf,
  withApprovals,
} from "./work-order-approvals.ts";
import { effectiveWorkOrderReadiness } from "./work-order-readiness.ts";
import {
  applyHoldCommand,
  applyTimeEntry,
  holdReasonUses,
  holdsOf,
  readHoldReasons,
  saveHoldReasons,
  stopTimersForComplete,
  timeOf,
} from "./work-order-time.ts";

type SiteWorkOrdersView = WorkOrdersView & {
  break_in_work_order_ids?: string[];
};

export interface WorkOrdersService extends ScheduleService, WeekLockService {
  downtime: ReturnType<typeof createDowntimeService>;
  /** Checklists: building, templates, results and the sign-off (#171). */
  checklists: ChecklistsService;
  /** `automatic` when a timer asks, which tells the person of no rejection. */
  list(
    personId: string,
    siteId: string,
    includeBreakIn?: boolean,
    automatic?: boolean,
  ): Promise<SiteWorkOrdersView | WorkOrderError>;
  detail(
    personId: string,
    id: string,
    automatic?: boolean,
  ): Promise<WorkOrderDetail | WorkOrderError>;
  /** `same_problem` is for the summary: the list's own answer leaves it out. */
  similarFixes(
    personId: string,
    id: string,
  ): Promise<RankedFixes | WorkOrderError>;
  estimatedCostSuggestion(
    personId: string,
    id: string,
  ): Promise<EstimatedCostSuggestion | WorkOrderError>;
  binCountAssignmentOptions(
    personId: string,
    id: string,
  ): Promise<BinCountAssignmentOptions | WorkOrderError>;
  changeBinCountAssignment(
    personId: string,
    id: string,
    command: BinCountAssignmentCommand,
  ): Promise<{ id: string } | WorkOrderError>;
  /** A guest's Today (#176): the work orders assigned to them; none for anyone else. */
  guestWork(personId: string): Promise<GuestWork>;
  create(
    personId: string,
    siteId: string,
    input: WorkOrderInput,
  ): Promise<{ detail: WorkOrderDetail; created: boolean } | WorkOrderError>;
  /** A `reason` goes with a plan change that a locked week records (#175). */
  update(
    personId: string,
    id: string,
    changes: WorkOrderChanges & PlanChanges & { reason?: string },
  ): Promise<WorkOrderDetail | WorkOrderError>;
  command(
    personId: string,
    id: string,
    command: WorkOrderCommand,
  ): Promise<WorkOrderDetail | WorkOrderError>;
  partReservations(
    personId: string,
    id: string,
  ): ReturnType<typeof readPartReservations>;
  sitePartKitting(
    personId: string,
    siteId: string,
  ): ReturnType<typeof readSitePartKitting>;
  setReserveAsKitted(
    personId: string,
    siteId: string,
    enabled: boolean,
  ): ReturnType<typeof setReserveAsKitted>;
  changePartReservations(
    personId: string,
    id: string,
    command: PartReservationCommand,
    preview?: boolean,
  ): Promise<
    Exclude<
      Awaited<ReturnType<typeof applyPartReservationCommand>>,
      { error: "wrong_site" }
    >
  >;
  partShortageSources(
    personId: string,
    id: string,
  ): ReturnType<typeof readShortageSources>;
  fillPartShortage(
    personId: string,
    id: string,
    fill: PartShortageFill,
    preview?: boolean,
  ): ReturnType<typeof applyPartShortageFill>;
  /** Whether a fill or move already sent was saved. If not, it never can be. */
  resolvePartChange(
    personId: string,
    id: string,
    change: PartShortageFill | PartReservationCommand,
  ): ReturnType<typeof resolvePartChange>;
  partKit(personId: string, id: string): ReturnType<typeof readPartKit>;
  sitePickList(
    personId: string,
    siteId: string,
  ): ReturnType<typeof readSitePickList>;
  changePartKit(
    personId: string,
    id: string,
    command: PartKitCommand,
  ): Promise<
    Exclude<
      Awaited<ReturnType<typeof applyPartKitCommand>>,
      { error: "wrong_site" }
    >
  >;
  /** The person's own time: a timer start or stop, or time added by hand (#158). */
  logTime(
    personId: string,
    id: string,
    entry: TimeEntryInput,
  ): Promise<{ time: WorkOrderTime; detail: WorkOrderDetail } | WorkOrderError>;
  /** The site's hold reasons, and how many holds gave each (#158). */
  holdReasons(
    personId: string,
    siteId: string,
  ): Promise<(HoldReasons & { used: Record<string, number> }) | WorkOrderError>;
  saveHoldReasons(
    personId: string,
    siteId: string,
    input: { version: number; reasons: HoldReasonInput[] },
  ): Promise<
    | (HoldReasons & { used: Record<string, number> })
    | HoldReasonsError
    | { error: "hold_reasons_changed" }
    | WorkOrderError
  >;
  /** Close-out fields typed by hand (#162). */
  editCloseOut(
    personId: string,
    id: string,
    changes: CloseOutChanges,
  ): Promise<{ closeout: CloseOut; detail: WorkOrderDetail } | WorkOrderError>;
  /** Confirming the close-out, by the technician or in their place (Q8). */
  confirmCloseOut(
    personId: string,
    id: string,
    command: CloseOutCommand,
  ): Promise<{ closeout: CloseOut; detail: WorkOrderDetail } | WorkOrderError>;
  closeOutSetting(
    personId: string,
    siteId: string,
  ): Promise<CloseOutSetting | WorkOrderError>;
  /**
   * The close-out setting of a work order's site, to whoever may reach the
   * work order: its site's readers, and a guest assigned to it (#176), who
   * reads no other site setting.
   */
  closeOutSettingFor(
    personId: string,
    workOrderId: string,
  ): Promise<CloseOutSetting | WorkOrderError>;
  saveCloseOutSetting(
    personId: string,
    siteId: string,
    input: CloseOutSettingInput,
  ): Promise<
    | CloseOutSetting
    | CloseOutSettingError
    | { error: "closeout_setting_changed" }
    | WorkOrderError
  >;
  partSuggestions(
    personId: string,
    siteId: string,
    typed: string,
  ): Promise<{ suggestions: string[] } | WorkOrderError>;
  prioritySetting(
    personId: string,
    siteId: string,
  ): Promise<PrioritySetting | WorkOrderError>;
  savePrioritySetting(
    personId: string,
    siteId: string,
    setting: PrioritySetting,
  ): Promise<PrioritySetting | WorkOrderError>;
  forAsset(
    personId: string,
    assetId: string,
    automatic?: boolean,
  ): Promise<AssetWorkView | WorkOrderError>;
}

export interface WorkOrderInput extends Omit<NewWorkOrder, "location_id"> {
  id?: string;
  location_id: string | null;
  /** A Planner's override of the priority Hum gives, with its reason. */
  override?: { priority: Priority; reason: string };
}

export type WorkOrderCommandError = WorkOrderError | { error: "wrong_site" };

export type WorkOrderRow = WorkOrder & {
  field_versions: Record<string, number>;
};

type Db = Pool | PoolClient;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** SQL: the days `work_order_import i` gives for work order `w`, and whether they still say when it closed (#1489). */
export function importedDays(w: string): string {
  return `jsonb_build_object('created_on', i.created_on, 'due', i.due,
      'started_on', i.started_on, 'completed_on', i.completed_on, 'closed_on', i.closed_on,
      'closed_there', i.status = 'closed' AND ${w}.status = 'closed' AND NOT EXISTS (
        SELECT 1 FROM work_order_event e
        WHERE e.work_order_id = ${w}.id AND e.kind = 'reopened'))`;
}

/** SQL: what the old system said of `w`, null for work made in Hum (#1489). */
const IMPORTED = `(SELECT jsonb_build_object('source_id', i.source_id) || ${importedDays("w")}
    FROM work_order_import i WHERE i.work_order_id = w.id) AS imported`;

const COLUMNS = `EXISTS (
  SELECT 1 FROM checklist_result r JOIN checklist_step s ON s.id=r.step_id
  JOIN work_order job ON job.id=hum_checklist_finding_work(s.id)
  WHERE r.work_order_id=w.id AND (r.reading>s.reading_max OR r.reading<s.reading_min)
    AND job.status IN ('complete','closed') AND hum_checklist_finding_settled_by(s.id) IS NULL
 ) AS recheck_needed,w.id, w.site_id, w.code, w.asset_id, w.location_id, w.title,
  w.work_type, w.sub_type_id, w.description, w.estimated_hours::float8 AS estimated_hours,
  w.estimated_cost, w.planned_headcount, w.labour_hours_override::float8 AS labour_hours_override,
  w.status, w.status_since, w.urgency, w.priority, w.priority_overridden,
  w.target_from, w.finish_by, w.lead_id, w.assignee_ids, w.crew_id,
  w.scheduled_day::text AS scheduled_day, w.scheduled_shift_id, w.scheduled_start_time,
  w.pm_id, w.pm_cycle_index, w.pm_due_on::text, w.pm_version, w.pm_tolerance_days,
  w.pm_due_reading, w.pm_tolerance_reading,
  w.pm_version_id, w.planned_parts, w.pm_unplaced_parts,
  (SELECT x.code FROM pm x WHERE x.id = w.pm_id) AS pm_code,
  (SELECT x.title FROM pm x WHERE x.id = w.pm_id) AS pm_title,
  (SELECT m.unit FROM pm_version v JOIN meter m
      ON m.id = (v.snapshot ->> 'meter_id')::uuid
    WHERE v.id = w.pm_version_id) AS pm_meter_unit,
  (SELECT (x.schedule #>> '{open,asset_paused}')::boolean FROM pm x
    WHERE x.id = w.pm_id
      AND (x.schedule #>> '{open,cycle}')::int = w.pm_cycle_index) AS pm_asset_paused,
  w.readiness, w.parts_kitted_stock_met, w.parts_direct_purchase_required, w.purchase_services_booked, w.parts_kit_staging_spot, w.parts_kit_marked_ready, w.parts_kit_ready_at, w.parts_kit_ready_by, w.unplanned, w.follow_up_of, w.follow_up_step_id, ${IMPORTED}, w.created_by, w.created_at, w.version, w.field_versions`;

const EVENT_COLUMNS = `e.id, e.site_id, e.work_order_id, e.kind, e.from_status,
  e.to_status, e.from_priority, e.to_priority, e.reason, e.reason_message_key, e.role, e.company_role,
  e.actor_name, e.made_at, e.made_offline, e.created_at`;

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

export async function readRow(db: Db, id: string): Promise<WorkOrderRow> {
  const res = await db.query(
    `SELECT ${COLUMNS} FROM work_order w WHERE w.id = $1`,
    [id],
  );
  return toRow(res.rows[0]);
}

async function readDetail(
  db: Db,
  id: string,
  personId: string,
  drafting: CloseOutDrafting,
  automatic = false,
): Promise<WorkOrderDetail> {
  const detail = await readUntold(db, id, personId, drafting);
  if (!automatic) await tellRejections(db, personId, [detail.work_order]);
  return detail;
}

/** `readDetail` for an answer with more still to read, which tells once it is whole. */
async function readUntold(
  db: Db,
  id: string,
  personId: string,
  drafting: CloseOutDrafting,
): Promise<WorkOrderDetail> {
  const events = await db.query(
    `SELECT ${EVENT_COLUMNS} FROM work_order_event e
     WHERE e.work_order_id = $1 ORDER BY e.created_at, e.id`,
    [id],
  );
  const media = await db.query(
    `SELECT m.*, EXISTS (
       SELECT 1 FROM audit_entry e
       WHERE e.table_name = 'media' AND e.record_id = m.id
         AND e.before_value ->> 'missing_at' IS NOT NULL
         AND e.after_value ->> 'missing_at' IS NULL) AS arrived_after_missing
     FROM media m WHERE m.work_order_id = $1 AND m.comment_id IS NULL AND m.deleted_at IS NULL
     ORDER BY m.created_at, m.id`,
    [id],
  );
  const order = toOrder(await readRow(db, id));
  const [approved] = await readApprovals(
    db,
    await withRaisedBy(db, [order]),
    await rolesOnWorkOrder(db, personId, order),
  );
  const imported = importedHistoryOf(
    (
      await db.query(
        `SELECT people, history AS lines FROM work_order_import WHERE work_order_id = $1`,
        [id],
      )
    ).rows[0],
  );
  return {
    work_order: approved as WorkOrder,
    approval_asks_on: await approvalAsksOn(db, id),
    events: events.rows.map(toEvent),
    media: media.rows.map(mediaOf).filter((m): m is Media => m !== null),
    holds: await holdsOf(db, id),
    time: await timeOf(db, id),
    late_time: await lateTimeOf(db, id),
    closeout: await readCloseOut(db, id),
    late_closeout: await lateCloseOutsOf(db, id),
    closeout_draft: await shownDraft(db, id, drafting),
    closeout_ai_fields: await aiFieldsOf(db, id),
    agent_fields: await agentFieldsOf(db, id),
    agent_grant_fields: await agentGrantFieldsOf(db, id),
    ...(imported && { imported_history: imported }),
  };
}

/**
 * The work order as a guest assigned to it reads it (#176): its record,
 * photos, recordings and close-out, and of its time and late entries only
 * their own. No other person on it, no status history, no holds.
 */
async function readGuestDetail(
  db: Db,
  id: string,
  guestId: string,
  drafting: CloseOutDrafting,
  automatic = false,
): Promise<WorkOrderDetail> {
  const { approval_asks_on: _, ...full } = await readUntold(
    db,
    id,
    guestId,
    drafting,
  );
  const order = raisedForGuest(full.work_order);
  const assignedBinCount = (
    await db.query<NonNullable<WorkOrderDetail["assigned_bin_count"]>>(
      `SELECT a.id, b.id AS bin_id, p.name AS part_name,
              room.name AS storeroom_name, bin.name AS bin_name,
              coalesce((b.field_versions ->> 'on_hand')::int, 0) AS balance_version,
              CASE
                WHEN c.id IS NOT NULL THEN 'recorded'
                WHEN review.resolution = 'rejected' AND review.undo_until IS NULL THEN 'rejected'
                WHEN review.id IS NOT NULL THEN 'review'
                ELSE 'ready'
              END AS state
       FROM work_order_bin_count_assignment a
       JOIN work_order w ON w.id = a.work_order_id AND w.site_id = a.site_id
       JOIN part_bin b ON b.id = a.part_bin_id AND b.site_id = a.site_id
       JOIN part p ON p.id = b.part_id AND p.deleted_at IS NULL
       JOIN storeroom room ON room.id = b.storeroom_id AND room.deleted_at IS NULL
       JOIN storeroom_bin bin ON bin.id = b.bin_id AND bin.deleted_at IS NULL
       LEFT JOIN part_bin_count c ON c.id = a.id AND c.site_id = a.site_id
       LEFT JOIN LATERAL (
         SELECT id, resolution, undo_until FROM sync_conflict
         WHERE site_id = a.site_id AND table_name = 'part_bin_count'
           AND record_id = a.id AND client_person_id = a.guest_id::text
           AND route = 'review_queue'
         ORDER BY created_at DESC, id DESC LIMIT 1
       ) review ON true
       WHERE w.id = $1 AND a.guest_id = $2 AND w.assignee_ids ? $2::text
         AND hum_site_guest(a.site_id, $2::text)
         AND a.deleted_at IS NULL AND w.deleted_at IS NULL AND b.deleted_at IS NULL
       ORDER BY a.created_at DESC, a.id DESC LIMIT 1`,
      [id, guestId],
    )
  ).rows[0];
  const rejected = await db.query<{ id: string; reason: string }>(
    `SELECT c.id, c.reject_reason AS reason
     FROM work_order w
     JOIN sync_conflict c ON c.site_id = w.site_id
     JOIN sync_change ch ON ch.change_id = c.change_id
     WHERE w.id = $1 AND w.assignee_ids ? $2::text
       AND c.client_person_id = $2::text AND c.route = 'review_queue'
       AND c.resolution = 'rejected' AND c.undo_until IS NULL
       AND c.reject_reason IS NOT NULL
       AND (CASE WHEN c.table_name IN ('work_order', 'work_order_closeout')
                 THEN c.record_id::text
                 ELSE ch.payload -> 'fields' ->> 'work_order_id' END) = w.id::text
     ORDER BY c.resolved_at DESC, c.id`,
    [id, guestId],
  );
  if (!automatic) await tellRejections(db, guestId, [full.work_order]);
  return {
    ...full,
    guest_rejections: rejected.rows,
    ...(assignedBinCount ? { assigned_bin_count: assignedBinCount } : {}),
    work_order: guestView(order, guestId),
    events: [],
    holds: [],
    time: full.time.filter((t) => t.person_id === guestId),
    late_time: full.late_time.filter((l) => l.person_id === guestId),
    late_closeout: full.late_closeout.filter((l) => l.person_id === guestId),
    agent_fields: [],
    agent_grant_fields: [],
    ...(full.imported_history && {
      imported_history: guestImportedHistory(full.imported_history),
    }),
  };
}

/** What a person's own write answers: a guest gets no more than a read gives them. */
async function readDetailFor(
  tx: ActorTx,
  id: string,
  personId: string,
  drafting: CloseOutDrafting,
): Promise<WorkOrderDetail> {
  const { rows } = await tx.client.query<{ guest: boolean }>(
    `SELECT ${guestAssigned("w", "$2")} AS guest FROM work_order w WHERE w.id = $1`,
    [id, personId],
  );
  return rows[0]?.guest
    ? readGuestDetail(tx.client, id, personId, drafting)
    : readDetail(tx.client, id, personId, drafting);
}

/** Its late close-out edits and confirms, open or decided, oldest first (WO rule 18, #162). */
async function lateCloseOutsOf(db: Db, id: string): Promise<LateCloseOut[]> {
  const late = await db.query(
    `SELECT c.id AS review_id, c.client_person_id AS person_id,
            CASE WHEN ch.payload ->> 'op' = 'command'
                 THEN ch.payload -> 'fields' ->> 'kind' ELSE 'edit' END AS kind,
            c.late_reason, c.late_at, c.status, c.resolution
     FROM sync_conflict c
     JOIN sync_change ch ON ch.change_id = c.change_id
     WHERE c.route = 'review_queue' AND c.table_name = 'work_order_closeout'
       AND c.record_id = $1
     ORDER BY c.created_at, c.id`,
    [id],
  );
  return late.rows
    .map((r) =>
      lateCloseOutOf({
        ...r,
        late_at: r.late_at instanceof Date ? r.late_at.toISOString() : null,
      }),
    )
    .filter((l): l is LateCloseOut => l !== null);
}

/** Its late time, open or decided, oldest first (WO rule 18, #158). */
async function lateTimeOf(db: Db, id: string): Promise<LateTime[]> {
  const late = await db.query(
    `SELECT c.id AS review_id, c.client_person_id AS person_id,
            ch.payload -> 'fields' ->> 'kind' AS kind,
            ch.payload -> 'fields' ->> 'started_at' AS started_at,
            ch.payload -> 'fields' ->> 'ended_at' AS ended_at,
            c.late_reason, c.late_at, c.status, c.resolution
     FROM sync_conflict c
     JOIN sync_change ch ON ch.change_id = c.change_id
     WHERE c.route = 'review_queue' AND c.table_name = 'work_order_time'
       AND ch.payload -> 'fields' ->> 'work_order_id' = $1::text
     ORDER BY c.created_at, c.id`,
    [id],
  );
  return late.rows
    .map((r) =>
      parseLateTime({
        ...r,
        late_at: r.late_at instanceof Date ? r.late_at.toISOString() : null,
      }),
    )
    .filter((l): l is LateTime => l !== null);
}

class CreateRefused extends Error {
  readonly refusal: WorkOrderError;
  constructor(refusal: WorkOrderError) {
    super(refusal.error);
    this.refusal = refusal;
  }
}

/** The refusal behind a thrown error: the database's, or the PM engine's on Complete (PM rule 1). */
export function refusal(err: unknown): WorkOrderError | null {
  if (err instanceof PmScheduleError && err.code === "checkpoint_undecided")
    return { error: "work_order_checkpoints_undecided" };
  if (!(err instanceof pg.DatabaseError) || err.code !== "P0001") return null;
  return isWorkOrderRefusal(err.message) ? { error: err.message } : null;
}

function isIdTaken(err: unknown): boolean {
  return (
    err instanceof pg.DatabaseError && err.constraint === "work_order_pkey"
  );
}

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

/** The site's table and targets, or WO rule 6's when it saved none. */
export async function readSetting(
  db: Db,
  siteId: string,
): Promise<PrioritySetting> {
  const res = await db.query(
    `SELECT priority_table, targets, version FROM site_priority_setting
     WHERE site_id = $1 AND deleted_at IS NULL`,
    [siteId],
  );
  if (!res.rows[0]) return defaultPrioritySetting;
  const setting = parsePrioritySetting(res.rows[0]);
  if (!setting) throw new Error("site_priority_setting row does not read");
  return setting;
}

/**
 * The priority Hum gives a new work order (WO rule 6), from the site's
 * table now and the asset's criticality now (none is C), and its target
 * finish from when it was made: now, or earlier on a phone with no signal.
 */
export async function givenPriority(
  db: Db,
  siteId: string,
  assetId: string | null,
  urgency: Urgency,
  madeAt: Date | null,
): Promise<Pick<WorkOrder, "priority" | "target_from" | "finish_by">> {
  const setting = await readSetting(db, siteId);
  const asset = assetId
    ? await db.query("SELECT criticality FROM asset WHERE id = $1", [assetId])
    : null;
  const level = priorityLevel(criticalityOf(asset?.rows[0]?.criticality));
  const priority = priorityOf(setting.priority_table, level, urgency);
  const now = new Date();
  const from = (madeAt && madeAt < now ? madeAt : now).toISOString();
  return {
    priority,
    target_from: from,
    finish_by: finishBy(from, setting.targets, priority),
  };
}

/**
 * A Planner's override (WO rule 6), the one authority for the API and sync:
 * from the priority they saw, with a reason, never on Closed or Cancelled
 * work. Finish by counts from the same start with the site's target now.
 */
export async function applyPriorityChange(
  tx: ActorTx,
  personId: string,
  id: string,
  change: PriorityChange,
  siteId?: string,
  madeAt: Date | null = null,
): Promise<{ row: WorkOrderRow } | WorkOrderCommandError> {
  const found = await tx.client.query<{
    site_id: string;
    status: WorkOrder["status"];
    priority: Priority;
    target_from: Date;
  }>(
    `SELECT w.site_id, w.status, w.priority, w.target_from
     FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = $2::uuid AND w.undone_at IS NULL AND ${siteVisibleTo("$1")}
     FOR NO KEY UPDATE OF w`,
    [personId, id],
  );
  const current = found.rows[0];
  if (!current) return { error: "not_found" };
  if (siteId !== undefined && siteId !== current.site_id)
    return { error: "wrong_site" };
  const held = await rolesAt(tx.client, personId, current.site_id);
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  if (!mayDo(held, "overridePriority")) return { error: "role_refused" };
  const problem = moveReasonProblem(change.reason);
  if (problem) return { error: "invalid", field: "reason", problem };
  if (isLocked(current.status)) return { error: "work_order_locked" };
  if (current.priority !== change.from)
    return { error: "work_order_priority_changed" };

  const { targets } = await readSetting(tx.client, current.site_id);
  await actAs(tx, held, "overridePriority", {
    siteId: current.site_id,
    madeAt,
  });
  await setReason(tx, change.reason.trim());
  await updateRecord(tx, "work_order", id, {
    priority: change.to,
    finish_by: finishBy(current.target_from, targets, change.to),
  });
  await setReason(tx, "");
  return { row: await readRow(tx.client, id) };
}

/** Cancelling from a PM skip uses the same order write and event as a work-order move. */
export async function cancelWorkOrder(
  tx: ActorTx,
  site: string,
  id: string,
  from: WorkOrder["status"],
  reason: string,
) {
  await setReason(tx, reason);
  if (from === "on_hold") {
    const hold = await tx.client.query<{ id: string }>(
      "SELECT id FROM work_order_hold WHERE work_order_id = $1 AND ended_at IS NULL",
      [id],
    );
    if (hold.rows[0])
      await updateRecord(tx, "work_order_hold", hold.rows[0].id, {
        end_kind: "cancelled",
      });
  }
  await updateRecord(tx, "work_order", id, { status: "cancelled" });
  await endCancelledApproval(tx, site, id);
  await setReason(tx, "");
  await emitEvent(tx, { kind: "work_cancelled", siteId: site, recordId: id });
}

export async function hasWorkOrderStarted(
  db: Db,
  id: string,
): Promise<boolean> {
  const { rows } = await db.query<{ started: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM work_order_event
       WHERE work_order_id = $1 AND to_status = 'in_progress'
     ) AS started`,
    [id],
  );
  return rows[0]?.started ?? false;
}

export async function applyWorkOrderCommand(
  tx: ActorTx,
  personId: string,
  id: string,
  move: WorkOrderMove,
  siteId?: string,
  madeAt: Date | null = null,
  now: () => number = Date.now,
  drafting: CloseOutDrafting = NO_DRAFTING,
): Promise<{ row: WorkOrderRow } | WorkOrderCommandError> {
  if (move.kind === "complete" || move.kind === "cancel") {
    const { rows } = await tx.client.query<{ site_id: string }>(
      `SELECT w.site_id FROM work_order w JOIN site s ON s.id = w.site_id
       WHERE w.id = $2::uuid AND w.pm_id IS NOT NULL AND ${workOrderVisibleTo("$1")}`,
      [personId, id],
    );
    const pmSite = rows[0]?.site_id;
    if (pmSite) await lockPartReservations(tx, pmSite);
  }
  const found = await tx.client.query<{
    site_id: string;
    status: WorkOrder["status"];
    readiness: unknown;
    asset_id: string | null;
    pm_id: string | null;
    pm_cycle_index: number | null;
    pm_cycle_ended: boolean;
    pm_tolerance_days: number | null;
    work_type: WorkOrder["work_type"];
    lead_id: string | null;
    assignee_ids: string[];
    crew_id: string | null;
    scheduled_day: string | null;
    scheduled_shift_id: string | null;
  }>(
    `SELECT w.site_id, w.status, w.readiness, w.work_type, w.lead_id, w.assignee_ids, w.crew_id,
       w.scheduled_day::text AS scheduled_day, w.scheduled_shift_id,
       w.asset_id, w.pm_id, w.pm_cycle_index, w.pm_cycle_ended, w.pm_tolerance_days
     FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = $2::uuid AND ${workOrderVisibleTo("$1")}
     FOR NO KEY UPDATE OF w`,
    [personId, id],
  );
  const current = found.rows[0];
  if (!current) return { error: "not_found" };
  if (siteId !== undefined && siteId !== current.site_id)
    return { error: "wrong_site" };
  // A guest assigned to it starts and completes it; every other move is
  // a staff row the guest's grant doesn't hold (#176).
  const held = await rolesOnWorkOrder(tx.client, personId, {
    id,
    site_id: current.site_id,
  });
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  const action = workOrderMoveAction[move.kind];
  if (!mayDo(held, action)) return { error: "role_refused" };
  if ("reason" in move) {
    const problem = moveReasonProblem(move.reason);
    if (problem) return { error: "invalid", field: "reason", problem };
  }
  // A close that finds Hum closed it automatically already wants what is
  // (WO rule 10): a phone that queued Complete then Close gets no refusal.
  if (
    move.kind === "close" &&
    move.from === "complete" &&
    current.status === "closed" &&
    (await closedAutomatically(tx.client, id))
  )
    return { row: await readRow(tx.client, id) };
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

  // WO rule 7: Scheduled needs a day and a shift; the person picks them first.
  if (moveNeedsDayAndShift(current, step.to))
    return { error: "work_order_needs_schedule" };
  if (step.to === "closed" && (await mediaUploading(tx.client, id)))
    return { error: "work_order_media_uploading" };
  // WO rules 10 and 11: Complete and Close wait for the close-out. While an
  // AI draft is pending (#165), Complete waits for no typed field.
  const draftPending =
    step.to === "complete" &&
    (await draftPendingOn(tx.client, id, current.site_id, drafting));
  if (step.to === "complete" || step.to === "closed") {
    const state = await closeOutStateOf(
      tx.client,
      id,
      current,
      drafting,
      draftPending,
    );
    const needs = step.to === "complete" ? state.complete : state;
    // The checklist the work type requires comes first (#400): the
    // technician can't attach one.
    if (state.checklistGap === "none")
      return { error: "work_order_closeout_no_checklist" };
    if (needs.missing.length > 0)
      return { error: "work_order_closeout_incomplete" };
    if (needs.unconfirmed) return { error: "work_order_closeout_unconfirmed" };
  }
  if (
    (move.kind === "start" || move.kind === "complete") &&
    !mayWorkOn(
      workOrderPlanOf(current),
      personId,
      await crewsOf(tx.client, current.site_id),
      heldList(held),
    )
  )
    return { error: "work_order_not_assigned" };
  const asked =
    step.to === "in_progress"
      ? await approvalAtStart(tx, current.site_id, id, held)
      : null;
  const start = checkWorkOrderStart({
    from: current.status,
    to: step.to,
    hasStarted:
      step.to === "in_progress" && (await hasWorkOrderStarted(tx.client, id)),
    readiness: readinessOf(current.readiness),
    approval: asked?.approval ?? null,
    offline: asked?.offline ?? false,
  });
  if ("error" in start) return { error: start.error };

  if (
    move.kind === "complete" &&
    current.pm_id &&
    current.asset_id &&
    !(await checkPmCompletion(tx, current.asset_id))
  )
    return { error: "work_order_asset_retired" };

  await actAs(tx, held, action, { siteId: current.site_id, madeAt });
  const endPm = async (reason: string | null) => {
    if (current.pm_id && current.pm_cycle_index)
      await endPmWorkOrder(
        tx,
        current.site_id,
        current.pm_id,
        {
          id,
          status: current.status,
          pm_cycle_index: current.pm_cycle_index,
          pm_tolerance_days: current.pm_tolerance_days,
          pm_cycle_ended: current.pm_cycle_ended,
        },
        reason,
        madeAt,
        new Date(now()),
      );
  };
  if (move.kind === "cancel") {
    await cancelWorkOrder(
      tx,
      current.site_id,
      id,
      move.from,
      move.reason.trim(),
    );
    await endPm(move.reason.trim());
    return { row: await readRow(tx.client, id) };
  }
  if ("reason" in move) await setReason(tx, move.reason.trim());
  // The database's Complete gate takes Hum's word that the site drafts (#165).
  if (draftPending) await setDraftPending(tx, id);
  // And its Close gate, that the draft is hidden and holds nothing (#1800).
  const hidden = step.to === "closed" && (await draftLetsGo(tx, id, drafting));
  if (hidden) await setDraftHidden(tx, id);
  // Back to Planned takes it off its day and shift (#144), in the same entry.
  await updateRecord(tx, "work_order", id, {
    status: step.to,
    ...(move.from === "scheduled" && step.to === "planned" ? unscheduled : {}),
  });
  if (hidden) await setDraftHidden(tx, "");
  if (asked && start.start === "first") {
    await recordStartedBefore(tx, asked.id, id);
    await emitStartedFirst(tx, {
      id: asked.id,
      site: current.site_id,
      order: id,
    });
  }
  if (draftPending) await setDraftPending(tx, "");
  await setReason(tx, "");
  // Notifications rule 3: the people on the work hear of these moves.
  if (move.kind === "back")
    await emitEvent(tx, {
      kind: "work_moved_back",
      siteId: current.site_id,
      recordId: id,
      payload: { to: step.to },
    });
  else if (move.kind === "reopen")
    await emitEvent(tx, {
      kind: "work_reopened",
      siteId: current.site_id,
      recordId: id,
    });
  if (step.to === "complete") {
    // #383: Complete stops every running timer, as the person completing.
    await stopTimersForComplete(tx, current.site_id, id, madeAt, now);
    await endPm(null);
    // WO rule 10: a type set to close automatically closes now if nothing holds it.
    await closeIfAutomatic(tx, id, drafting);
  }
  return { row: await readRow(tx.client, id) };
}

async function setDraftPending(tx: ActorTx, id: string): Promise<void> {
  await tx.client.query(
    "SELECT set_config('hum.closeout_draft_pending', $1, true)",
    [id],
  );
}

/** Whether its last status change was Hum closing it automatically. */
async function closedAutomatically(db: Db, id: string): Promise<boolean> {
  const res = await db.query<{ kind: string; created_by: string }>(
    `SELECT kind, created_by FROM work_order_event
     WHERE work_order_id = $1 AND kind <> 'priority_changed'
     ORDER BY created_at DESC, id DESC LIMIT 1`,
    [id],
  );
  const last = res.rows[0];
  return last?.kind === "closed" && last.created_by === AUTO_CLOSE_ACTOR;
}

/**
 * A readiness change (#159), the one authority for the API and sync: pick
 * whether a check applies (Planner or Supervisor, before work starts), or
 * mark one met or set it back to not met (the check's own role row). A
 * person always makes it; the database stamps who, the role and when. A
 * repeat answers the current state.
 */
export async function applyReadinessCommand(
  tx: ActorTx,
  personId: string,
  id: string,
  command: ReadinessCommand,
  siteId?: string,
  madeAt: Date | null = null,
): Promise<{ row: WorkOrderRow } | WorkOrderCommandError> {
  const found = await tx.client.query<{
    site_id: string;
    status: WorkOrder["status"];
    readiness: unknown;
    lead_id: string | null;
    assignee_ids: string[];
    crew_id: string | null;
  }>(
    `SELECT w.site_id, w.status, w.readiness, w.lead_id, w.assignee_ids, w.crew_id
     FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = $2::uuid AND w.undone_at IS NULL AND ${siteVisibleTo("$1")}
     FOR NO KEY UPDATE OF w`,
    [personId, id],
  );
  const current = found.rows[0];
  if (!current) return { error: "not_found" };
  if (siteId !== undefined && siteId !== current.site_id)
    return { error: "wrong_site" };
  const held = await rolesAt(tx.client, personId, current.site_id);
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  const action = readinessActionFor(command);
  if (!mayDo(held, action)) return { error: "role_refused" };
  // WO rule 8: on assigned work a Technician marks Permit or lockout only
  // when the work is theirs (#159 after #157).
  if (
    command.kind === "readiness_mark" &&
    !mayMarkCheckOn(
      workOrderPlanOf(current),
      command.check,
      personId,
      await crewsOf(tx.client, current.site_id),
      heldList(held),
    )
  )
    return { error: "work_order_readiness_not_assigned" };
  if (command.kind === "readiness_mark") {
    const problem = readinessNoteProblem(command.note);
    if (problem) return { error: "invalid", field: "note", problem };
  }
  const readiness = readinessOf(current.readiness);
  const refused = readinessCommandProblem(current.status, readiness, command);
  if (refused) return { error: refused };
  // Acknowledge older clients' marks without recording a fictitious stock change.
  if (command.kind === "readiness_mark" && command.check === "parts_kitted")
    return { row: await readRow(tx.client, id) };
  const next = effectiveWorkOrderReadiness(readiness, {
    manual: {
      command,
      actor: { id: personId, name: "", role: null },
      at: new Date().toISOString(),
    },
  });
  const unchanged =
    next.length === readiness.length &&
    next.every(
      (c, i) => c.check === readiness[i]?.check && c.met === readiness[i]?.met,
    );
  if (unchanged) return { row: await readRow(tx.client, id) };
  await actAs(tx, held, action, { siteId: current.site_id, madeAt });
  await updateRecord(tx, "work_order", id, {
    readiness: JSON.stringify(readinessStored(next)),
  });
  return { row: await readRow(tx.client, id) };
}

export type WorkOrderCommand =
  | WorkOrderMove
  | PriorityChange
  | ReadinessCommand
  | PartReservationCommand
  | PartKitCommand
  | HoldCommand;

/** A work order command from the API or sync: a move, priority, readiness or hold change. */
export async function applyWorkOrderOrPriority(
  tx: ActorTx,
  personId: string,
  id: string,
  command: WorkOrderCommand,
  siteId?: string,
  madeAt: Date | null = null,
  now: () => number = Date.now,
  drafting: CloseOutDrafting = NO_DRAFTING,
): Promise<{ row: WorkOrderRow } | WorkOrderCommandError> {
  if (
    command.kind === "pick_part_reservation" ||
    command.kind === "mark_part_kit_ready"
  ) {
    const result = await applyPartKitCommand(tx, personId, id, command, {
      expectedSite: siteId,
      madeAt,
    });
    return "error" in result ? result : { row: await readRow(tx.client, id) };
  }
  if (
    command.kind === "reserve_part" ||
    command.kind === "move_part_reservation"
  ) {
    const result = await applyPartReservationCommand(
      tx,
      personId,
      id,
      command,
      { expectedSite: siteId, madeAt },
    );
    return "error" in result ? result : { row: await readRow(tx.client, id) };
  }
  if (command.kind === "readiness_applies" || command.kind === "readiness_mark")
    return applyReadinessCommand(tx, personId, id, command, siteId, madeAt);
  if (command.kind === "priority")
    return applyPriorityChange(tx, personId, id, command, siteId, madeAt);
  if (
    command.kind === "hold" ||
    command.kind === "resume" ||
    command.kind === "undo_hold"
  ) {
    const done = await applyHoldCommand(
      tx,
      personId,
      id,
      command,
      siteId,
      madeAt,
      now,
    );
    return "error" in done ? done : { row: await readRow(tx.client, id) };
  }
  return applyWorkOrderCommand(
    tx,
    personId,
    id,
    command,
    siteId,
    madeAt,
    now,
    drafting,
  );
}

/**
 * The one way a work order is made (WO rules 6 and 24), for `POST
 * /api/sites/:id/work-orders` and a triage approve (#168): it starts
 * Approved, with the priority Hum gives from the site's table, the asset's
 * criticality now and the urgency picked (its target from `madeAt`, earlier
 * for a phone's offline decision), and a Planner's override if any. It
 * starts with no plan: assignment and scheduling (#157) are later edits.
 * The caller has checked the fields and called `actAs`.
 */
export async function insertWorkOrder(
  tx: ActorTx,
  personId: string,
  siteId: string,
  input: WorkOrderInput & { location_id: string },
  madeAt: Date | null = null,
  pm?: {
    pm_id: string;
    pm_cycle_index: number;
    pm_due_on: string | null;
    pm_due_reading?: number;
    pm_version: number;
    pm_version_id: string;
    pm_tolerance_days: number | null;
    pm_tolerance_reading?: number;
    planned_parts: string;
    crew_id: string | null;
  },
): Promise<{ id: string }> {
  const given = await givenPriority(
    tx.client,
    siteId,
    input.asset_id,
    input.urgency,
    madeAt,
  );
  const made = await createRecord(tx, "work_order", {
    ...(input.id ? { id: input.id } : {}),
    site_id: siteId,
    asset_id: input.asset_id,
    location_id: input.location_id,
    ...(input.follow_up_of ? { follow_up_of: input.follow_up_of } : {}),
    ...(input.follow_up_step_id
      ? { follow_up_step_id: input.follow_up_step_id }
      : {}),
    status: "approved",
    urgency: input.urgency,
    ...given,
    ...stored(fieldsOf(input)),
    ...pm,
  });
  const override = input.override;
  if (override && override.priority !== given.priority) {
    const changed = await applyPriorityChange(tx, personId, made.id, {
      kind: "priority",
      from: given.priority,
      to: override.priority,
      reason: override.reason,
    });
    if ("error" in changed) throw new Error(changed.error);
  }
  await emitWorkOrderCreated(tx, made.id);
  await askForApproval(tx, made.id, null);
  return { id: made.id };
}

function fieldsOf(input: WorkOrderInput): WorkOrderChanges {
  return {
    title: input.title,
    work_type: input.work_type,
    sub_type_id: input.sub_type_id,
    description: input.description,
    estimated_hours: input.estimated_hours,
    planned_headcount: input.planned_headcount ?? null,
    labour_hours_override: input.labour_hours_override ?? null,
  };
}

function stored(
  changes: WorkOrderChanges & PlanChanges,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...changes };
  if (changes.title !== undefined) out.title = changes.title.trim();
  if (changes.description !== undefined)
    out.description = optionalText(changes.description);
  return out;
}

const PLAN_KEYS: readonly string[] = planFields;

/**
 * An edit of a work order's fields or plan, the one path for `PATCH
 * /api/work-orders/:id` and a confirmed Draft week (#175): the fields need
 * editWorkOrders, the plan planWorkOrders, and WO rule 7's day and shift.
 */
export async function applyWorkOrderUpdate(
  tx: ActorTx,
  personId: string,
  id: string,
  changes: WorkOrderChanges & PlanChanges,
  reason?: string,
): Promise<{ row: WorkOrderRow } | WorkOrderError> {
  const problem = workOrderFieldsProblem(changes);
  if (problem) return { error: "invalid", ...problem };
  const found = await tx.client.query(
    `SELECT ${COLUMNS} FROM work_order w JOIN site s ON s.id = w.site_id
     WHERE w.id = $2::uuid AND w.undone_at IS NULL AND ${siteVisibleTo("$1")}
     FOR NO KEY UPDATE OF w`,
    [personId, id],
  );
  if (!found.rows[0]) return { error: "not_found" };
  const current = toRow(found.rows[0]);
  const held = await rolesAt(tx.client, personId, current.site_id);
  if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
  const plans = Object.keys(changes).some((k) => PLAN_KEYS.includes(k));
  const edits = Object.keys(changes).some((k) => !PLAN_KEYS.includes(k));
  if (
    (edits && !mayDo(held, "editWorkOrders")) ||
    (plans && !mayDo(held, "planWorkOrders"))
  )
    return { error: "role_refused" };
  if (isLocked(current.status)) return { error: "work_order_locked" };
  if (plans) {
    const plan = planProblem(
      { ...planOf(current), ...changes },
      current.status,
    );
    if (plan === "needs_schedule")
      return { error: "work_order_needs_schedule" };
    if (plan === "schedule_incomplete")
      return { error: "work_order_schedule_incomplete" };
    if (plan === "lead_twice") return { error: "work_order_lead_twice" };
    if (plan !== null) return { error: "bad_request" };
  }
  const next = Object.fromEntries(
    Object.entries(stored(changes)).filter(
      ([field, value]) =>
        !isDeepStrictEqual(
          current[field as keyof WorkOrder] ?? null,
          value ?? null,
        ),
    ),
  );
  if (Object.keys(next).length === 0) return { row: current };
  if ("assignee_ids" in next)
    next.assignee_ids = JSON.stringify(next.assignee_ids);
  await actAs(tx, held, edits ? "editWorkOrders" : "planWorkOrders");
  if (reason) await setReason(tx, reason);
  const before = plans ? await readWorkPlan(tx.client, id) : null;
  await updateRecord(tx, "work_order", id, next);
  if (before) await emitPlanChanges(tx, id, before);
  await askForApproval(tx, id, ruledWorkOf({ ...current }));
  return { row: await readRow(tx.client, id) };
}

/** The work orders at the site, newest first: all, or only these statuses or ids. */
export async function workOrdersAt(
  db: Db,
  siteId: string,
  only: { statuses?: readonly WorkOrder["status"][]; ids?: string[] } = {},
): Promise<WorkOrder[]> {
  const orders = await db.query(
    `SELECT ${COLUMNS} FROM work_order w WHERE w.site_id = $1 AND w.undone_at IS NULL
       AND ($2::text[] IS NULL OR w.status = ANY ($2))
       AND ($3::uuid[] IS NULL OR w.id = ANY ($3))
     ORDER BY w.created_at DESC, w.id`,
    [siteId, only.statuses ?? null, only.ids ?? null],
  );
  return orders.rows.map((r) => toOrder(toRow(r)));
}

export function createWorkOrdersService({
  pool,
  now = Date.now,
  drafting = NO_DRAFTING,
}: {
  pool: Pool;
  /** The server's clock, for the Undo time of putting on hold. */
  now?: () => number;
  /** Whether a site drafts close-outs, for the Complete gate (#165). */
  drafting?: CloseOutDrafting;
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

  async function earlierCreate(
    personId: string,
    siteId: string,
    input: WorkOrderInput,
  ): Promise<{ detail: WorkOrderDetail; created: false } | WorkOrderError> {
    const res = await pool.query<{
      after_value: Record<string, unknown>;
      created_by: string;
      override: WorkOrderInput["override"] | null;
    }>(
      `SELECT made.after_value, made.created_by, (
         SELECT jsonb_build_object('priority', event.to_priority, 'reason', event.reason)
         FROM work_order_event event
         WHERE event.work_order_id = made.record_id
           AND event.sync_txid = made.sync_txid
           AND hum_sync_era(event.sync_seq) = hum_sync_era(made.sync_seq)
           AND event.kind = 'priority_changed'
       ) AS override
       FROM audit_entry made
       WHERE made.table_name = 'work_order' AND made.record_id = $1 AND made.action = 'create'`,
      [input.id],
    );
    const made = res.rows[0];
    const sent: Record<string, unknown> = {
      site_id: siteId,
      asset_id: input.asset_id,
      follow_up_of: input.follow_up_of ?? null,
      follow_up_step_id: input.follow_up_step_id ?? null,
      ...(input.asset_id === null ? { location_id: input.location_id } : {}),
      urgency: input.urgency,
      ...stored(fieldsOf(input)),
    };
    const was = (key: string) => {
      const value = made?.after_value[key] ?? null;
      return key === "estimated_hours" && value !== null
        ? Number(value)
        : value;
    };
    const override =
      input.override && input.override.priority !== was("priority")
        ? {
            priority: input.override.priority,
            reason: input.override.reason.trim(),
          }
        : null;
    if (
      !made ||
      made.created_by !== personId ||
      !isDeepStrictEqual(Object.keys(sent).map(was), Object.values(sent)) ||
      !isDeepStrictEqual(made.override, override)
    )
      return { error: "id_taken" };
    return {
      detail: await readDetail(pool, input.id as string, personId, drafting),
      created: false,
    };
  }

  async function visibleOrder(
    personId: string,
    id: string,
  ): Promise<{ site_id: string; held: HeldRoles } | null> {
    const res = await pool.query<{ site_id: string; guest: boolean }>(
      `SELECT w.site_id, ${guestAssigned("w", "$1")} AS guest
       FROM work_order w JOIN site s ON s.id = w.site_id
       WHERE w.id = $2::uuid AND ${workOrderVisibleTo("$1")}`,
      [personId, id],
    );
    const row = res.rows[0];
    if (row?.guest)
      return {
        site_id: row.site_id,
        held: { company: null, site: [], guest: true },
      };
    const held = row ? await readableSite(pool, personId, row.site_id) : null;
    return row && held ? { site_id: row.site_id, held } : null;
  }

  return {
    ...createScheduleService({ pool }),
    ...createWeekLockService({ pool }),
    downtime: createDowntimeService(pool),
    checklists: createChecklistsService({ pool }),

    async list(personId, siteId, includeBreakIn, automatic) {
      const held = await readableSite(pool, personId, siteId);
      if (!held) return { error: "not_found" };
      const subTypes = await pool.query(
        `SELECT t.id, t.organisation_id, t.work_type, t.name, t.deleted_at
         FROM work_sub_type t JOIN site s ON s.organisation_id = t.organisation_id
         WHERE s.id = $1 AND t.deleted_at IS NULL ORDER BY t.work_type, t.name`,
        [siteId],
      );
      const orders = await workOrdersAt(pool, siteId);
      const shown = await readApprovals(
        pool,
        await withRaisedBy(pool, orders),
        held,
      );
      const view = {
        work_orders: shown,
        ...(includeBreakIn
          ? {
              break_in_work_order_ids: await breakInWorkOrderIds(
                pool,
                siteId,
                orders,
              ),
            }
          : {}),
        sub_types: subTypes.rows
          .map(workSubTypeOf)
          .filter((t): t is WorkSubType => t !== null),
        priority_setting: await readSetting(pool, siteId),
        shifts: await shiftsOf(pool, siteId),
        crews: await crewsOf(pool, siteId),
        people: await peopleOf(pool, siteId),
      };
      if (!automatic) await tellRejections(pool, personId, shown);
      return view;
    },

    async prioritySetting(personId, siteId) {
      const held = await readableSite(pool, personId, siteId);
      if (!held) return { error: "not_found" };
      if (!mayDo(held, "editSites")) return { error: "role_refused" };
      return readSetting(pool, siteId);
    },

    async savePrioritySetting(personId, siteId, setting) {
      const held = await readableSite(pool, personId, siteId);
      if (!held) return { error: "not_found" };
      if (!mayDo(held, "editSites")) return { error: "role_refused" };
      try {
        return await write(personId, async (tx) => {
          const found = await tx.client.query<{ id: string; version: number }>(
            `SELECT id, version FROM site_priority_setting
             WHERE site_id = $1 AND deleted_at IS NULL FOR UPDATE`,
            [siteId],
          );
          const row = found.rows[0];
          if ((row?.version ?? 0) !== setting.version)
            return { error: "priority_setting_changed" as const };
          await actAs(tx, held, "editSites");
          const values = {
            priority_table: JSON.stringify(setting.priority_table),
            targets: JSON.stringify(setting.targets),
          };
          if (row)
            await updateRecord(tx, "site_priority_setting", row.id, values);
          else
            await createRecord(tx, "site_priority_setting", {
              site_id: siteId,
              ...values,
            });
          return readSetting(tx.client, siteId);
        });
      } catch (err) {
        if (
          err instanceof pg.DatabaseError &&
          err.constraint === "site_priority_setting_once"
        )
          return { error: "priority_setting_changed" };
        throw err;
      }
    },

    async similarFixes(personId, id) {
      const visible = await visibleOrder(personId, id);
      if (!visible) return { error: "not_found" };
      const guest = visible.held.guest === true;
      return readRankedFixes(pool, personId, id, { guest, now: now() });
    },

    async estimatedCostSuggestion(personId, id) {
      const visible = await visibleOrder(personId, id);
      if (!visible) return { error: "not_found" };
      if (!mayDo(visible.held, "editWorkOrders"))
        return { error: "role_refused" };
      const { lines, amount, unpriced } = await reservedParts(
        pool,
        visible.site_id,
        id,
      );
      return {
        amount,
        reserved_parts: lines.length,
        unpriced_parts: unpriced,
      };
    },

    async binCountAssignmentOptions(personId, id) {
      const visible = await visibleOrder(personId, id);
      if (!visible) return { error: "not_found" };
      if (!mayDo(visible.held, "assignGuestBinCount"))
        return { error: "role_refused" };
      const [guests, bins, assignments] = await Promise.all([
        pool.query<BinCountAssignmentOptions["guests"][number]>(
          `SELECT p.id, p.name FROM work_order w
           JOIN person p ON w.assignee_ids ? p.id::text
           WHERE w.id = $1 AND w.deleted_at IS NULL AND p.deleted_at IS NULL
             AND hum_site_guest(w.site_id, p.id::text)
           ORDER BY p.name, p.id`,
          [id],
        ),
        pool.query<BinCountAssignmentOptions["bins"][number]>(
          `SELECT b.id, p.name AS part_name, r.name AS storeroom_name, sb.name AS bin_name
           FROM part_bin b
           JOIN part p ON p.id = b.part_id AND p.deleted_at IS NULL AND NOT p.tracks_serial_spares
           JOIN storeroom r ON r.id = b.storeroom_id AND r.deleted_at IS NULL
           JOIN storeroom_bin sb ON sb.id = b.bin_id AND sb.deleted_at IS NULL
           WHERE b.site_id = $1 AND b.deleted_at IS NULL
           ORDER BY p.name, r.name, sb.name, b.id`,
          [visible.site_id],
        ),
        pool.query<NonNullable<BinCountAssignmentOptions["assignment"]>>(
          `SELECT a.id, a.guest_id, a.part_bin_id AS bin_id, g.name AS guest_name, p.name AS part_name,
                  r.name AS storeroom_name, sb.name AS bin_name
           FROM work_order_bin_count_assignment a
           JOIN person g ON g.id = a.guest_id
           JOIN part_bin b ON b.id = a.part_bin_id
           JOIN part p ON p.id = b.part_id
           JOIN storeroom r ON r.id = b.storeroom_id
           JOIN storeroom_bin sb ON sb.id = b.bin_id
           WHERE a.work_order_id = $1 AND a.site_id = $2 AND a.deleted_at IS NULL
           ORDER BY a.created_at DESC, a.id DESC LIMIT 1`,
          [id, visible.site_id],
        ),
      ]);
      return {
        guests: guests.rows,
        bins: bins.rows,
        assignment: assignments.rows[0] ?? null,
      };
    },

    changeBinCountAssignment(personId, id, command) {
      return withActor(pool, personId, async (tx) => {
        if (command.kind === "assign") {
          // Import undo locks stock before work orders and checks for assignments.
          // Wait in that order before checking whether the bin is still live.
          const { rows } = await tx.client.query<{ site_id: string }>(
            `SELECT w.site_id FROM work_order w JOIN site s ON s.id = w.site_id
             WHERE w.id = $2 AND w.deleted_at IS NULL AND ${siteVisibleTo("$1")}`,
            [personId, id],
          );
          if (!rows[0]) return { error: "not_found" };
          await lockPartReservations(tx, rows[0].site_id);
        }
        const order = (
          await tx.client.query<{ site_id: string; status: string }>(
            "SELECT site_id, status FROM work_order WHERE id = $1 AND deleted_at IS NULL FOR NO KEY UPDATE",
            [id],
          )
        ).rows[0];
        if (!order) return { error: "not_found" };
        const held = await rolesAt(tx.client, personId, order.site_id);
        if (!mayDo(held, "readSiteRecords")) return { error: "not_found" };
        if (!mayDo(held, "assignGuestBinCount"))
          return { error: "role_refused" };
        // The work order serializes edits. Only revoke must wait for a guest
        // posting a count, which locks the assignment before taking stock.
        // i18n-ignore: SQL row lock
        const lock = command.kind === "revoke" ? "FOR NO KEY UPDATE" : "";
        const assignment = (
          await tx.client.query<{
            id: string;
            guest_id: string;
            part_bin_id: string;
          }>(
            `SELECT id, guest_id, part_bin_id FROM work_order_bin_count_assignment
             WHERE work_order_id = $1 AND site_id = $2 AND deleted_at IS NULL
             ORDER BY created_at DESC, id DESC LIMIT 1 ${lock}`,
            [id, order.site_id],
          )
        ).rows[0];
        await actAs(tx, held, "assignGuestBinCount");
        if (command.kind === "revoke") {
          if (assignment?.id !== command.assignment_id)
            return { error: "not_found" };
          const pendingReview = await tx.client.query(
            `SELECT 1 FROM sync_conflict WHERE site_id = $1 AND record_id = $2
             AND table_name = 'part_bin_count' AND route = 'review_queue'
             AND (resolution IS NULL OR undo_until IS NOT NULL)`,
            [order.site_id, assignment.id],
          );
          if (pendingReview.rowCount) return { error: "bad_request" };
          await removeRecord(
            tx,
            "work_order_bin_count_assignment",
            assignment.id,
          );
          return { id: assignment.id };
        }
        if (order.status === "closed" || order.status === "cancelled")
          return { error: "bad_request" };
        const eligible = await tx.client.query(
          `SELECT 1 FROM work_order w
           JOIN person g ON g.id = $2 AND g.deleted_at IS NULL
           JOIN part_bin b ON b.id = $3 AND b.site_id = w.site_id AND b.deleted_at IS NULL
           JOIN part p ON p.id = b.part_id AND p.deleted_at IS NULL AND NOT p.tracks_serial_spares
           JOIN storeroom r ON r.id = b.storeroom_id AND r.deleted_at IS NULL
           JOIN storeroom_bin sb ON sb.id = b.bin_id AND sb.deleted_at IS NULL
           WHERE w.id = $1 AND w.assignee_ids ? g.id::text
             AND hum_site_guest(w.site_id, g.id::text)`,
          [id, command.guest_id, command.bin_id],
        );
        if (!eligible.rowCount) return { error: "not_found" };
        if (assignment) {
          if (
            assignment.guest_id === command.guest_id &&
            assignment.part_bin_id === command.bin_id
          )
            return { id: assignment.id };
          return { error: "bad_request" };
        }
        const created = await createRecord(
          tx,
          "work_order_bin_count_assignment",
          {
            id: randomUUID(),
            site_id: order.site_id,
            work_order_id: id,
            guest_id: command.guest_id,
            part_bin_id: command.bin_id,
          },
        );
        return { id: created.id };
      });
    },

    async guestWork(personId) {
      const res = await pool.query<GuestWork["work_orders"][number]>(
        `SELECT w.id, w.code, w.title, w.status, w.priority,
                w.scheduled_day::text AS scheduled_day,
                coalesce(a.name, l.name) AS place
         FROM work_order w
         JOIN location l ON l.id = w.location_id
         LEFT JOIN asset a ON a.id = w.asset_id
         WHERE ${guestAssigned("w", "$1")}
         ORDER BY w.priority, w.code, w.id`,
        [personId],
      );
      const rows = await withTitleBy(pool, res.rows, (w) => w.id);
      return {
        work_orders: await withApprovals(pool, rows, {
          id: personId,
          held: { company: null, site: [], guest: true },
        }),
      };
    },

    async detail(personId, id, automatic) {
      const visible = await visibleOrder(personId, id);
      if (!visible) return { error: "not_found" };
      if (visible.held.guest)
        return readGuestDetail(pool, id, personId, drafting, automatic);
      const detail = await readUntold(pool, id, personId, drafting);
      const photos = await pool.query<{ id: string }>(
        `SELECT m.id FROM request r
         JOIN media m ON m.request_id = r.id AND m.site_id = r.site_id
         WHERE r.site_id = $1 AND r.work_order_id = $2 AND r.deleted_at IS NULL
           AND m.kind = 'photo' AND m.verified_at IS NOT NULL
           AND m.deleted_at IS NULL AND m.purged_at IS NULL AND m.comment_id IS NULL
         ORDER BY m.created_at, m.id`,
        [visible.site_id, id],
      );
      if (photos.rows.length)
        detail.request_photo_ids = photos.rows.map((photo) => photo.id);
      if (detail.work_order.created_by === AUTOMATION_ACTOR) {
        const raised = await raisedByRule(
          pool,
          id,
          personId,
          mayDo(visible.held, "buildAutomationRules"),
        );
        if (raised) detail.raised_by_rule = raised;
      }
      if (detail.work_order.purchase_services_booked != null)
        detail.service_bookings = await serviceBookingsOf(
          pool,
          visible.site_id,
          id,
          mayDo(visible.held, "readPurchases"),
        );
      if (!automatic) await tellRejections(pool, personId, [detail.work_order]);
      return detail;
    },

    async create(personId, siteId, input) {
      const held = await readableSite(pool, personId, siteId);
      if (!held) return { error: "not_found" };
      // A Planner, or a person on the work raising a step's follow-up (#171).
      if (
        !mayDo(held, "planWorkOrders") &&
        !(input.follow_up_step_id && mayDo(held, "startAndCompleteWork"))
      )
        return { error: "role_refused" };
      const problem = workOrderFieldsProblem(fieldsOf(input));
      if (problem) return { error: "invalid", ...problem };
      const reason = input.override && moveReasonProblem(input.override.reason);
      if (reason) return { error: "invalid", field: "reason", problem: reason };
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
          "SELECT location_id FROM asset WHERE id = $1 AND site_id = $2 AND undone_at IS NULL",
          [input.asset_id, siteId],
        );
        locationId = asset.rows[0]?.location_id ?? null;
        if (!locationId) return { error: "work_order_asset_missing" };
      }
      if (!locationId) return { error: "bad_request" };
      try {
        return await write(personId, async (tx) => {
          const allowed = await workOrderCreateAction(
            tx,
            held,
            personId,
            siteId,
            input,
          );
          if ("error" in allowed) throw new CreateRefused(allowed);
          await actAs(tx, held, allowed.action);
          const made = await insertWorkOrder(tx, personId, siteId, {
            ...input,
            location_id: locationId,
          });
          return {
            detail: await readDetail(tx.client, made.id, personId, drafting),
            created: true,
          };
        });
      } catch (err) {
        if (err instanceof CreateRefused) return err.refusal;
        if (input.id && isIdTaken(err))
          return earlierCreate(personId, siteId, input);
        throw err;
      }
    },

    async update(personId, id, { reason, ...changes }) {
      return write(personId, async (tx) => {
        const updated = await applyWorkOrderUpdate(
          tx,
          personId,
          id,
          changes,
          reason,
        );
        return "error" in updated
          ? updated
          : readDetail(tx.client, id, personId, drafting);
      });
    },

    partReservations(personId, id) {
      return readPartReservations(pool, personId, id);
    },

    sitePartKitting(personId, siteId) {
      return readSitePartKitting(pool, personId, siteId);
    },

    setReserveAsKitted(personId, siteId, enabled) {
      return write(personId, (tx) =>
        setReserveAsKitted(tx, personId, siteId, enabled),
      );
    },

    async changePartReservations(personId, id, command, preview = false) {
      const result = await write(personId, (tx) =>
        applyPartReservationCommand(tx, personId, id, command, { preview }),
      );
      return "error" in result && result.error === "wrong_site"
        ? { error: "not_found" }
        : result;
    },

    partShortageSources(personId, id) {
      return readShortageSources(pool, personId, id);
    },

    fillPartShortage(personId, id, fill, preview) {
      return write(personId, (tx) =>
        applyPartShortageFill(tx, personId, id, fill, preview),
      );
    },

    resolvePartChange(personId, id, change) {
      return write(personId, (tx) =>
        resolvePartChange(tx, personId, id, change),
      );
    },

    partKit(personId, id) {
      return readPartKit(pool, personId, id);
    },

    sitePickList(personId, siteId) {
      return readSitePickList(pool, personId, siteId);
    },

    async changePartKit(personId, id, command) {
      const result = await write(personId, (tx) =>
        applyPartKitCommand(tx, personId, id, command),
      );
      return "error" in result && result.error === "wrong_site"
        ? { error: "not_found" }
        : result;
    },

    async command(personId, id, command) {
      const result = await write(personId, async (tx) => {
        const applied = await applyWorkOrderOrPriority(
          tx,
          personId,
          id,
          command,
          undefined,
          null,
          now,
          drafting,
        );
        if (!("error" in applied))
          return readDetailFor(tx, id, personId, drafting);
        if (approvalRefusedStart(applied.error))
          await toldOf(tx.client, personId, [id]);
        return applied;
      });
      return "error" in result && result.error === "wrong_site"
        ? { error: "not_found" }
        : (result as WorkOrderDetail | WorkOrderError);
    },

    async logTime(personId, id, entry) {
      const result = await write(personId, async (tx) => {
        const logged = await applyTimeEntry(tx, personId, id, entry, { now });
        return "error" in logged
          ? logged
          : {
              time: logged.time,
              detail: await readDetailFor(tx, id, personId, drafting),
            };
      });
      return "error" in result && result.error === "wrong_site"
        ? { error: "not_found" }
        : (result as
            | { time: WorkOrderTime; detail: WorkOrderDetail }
            | WorkOrderError);
    },

    async editCloseOut(personId, id, changes) {
      const result = await write(personId, async (tx) => {
        const edited = await applyCloseOutEdit(tx, personId, id, changes);
        return "error" in edited
          ? edited
          : {
              ...edited,
              detail: await readDetailFor(tx, id, personId, drafting),
            };
      });
      return closeOutAnswer(result);
    },

    async confirmCloseOut(personId, id, command) {
      const result = await write(personId, async (tx) => {
        const confirmed = await applyCloseOutCommand(
          tx,
          personId,
          id,
          command,
          drafting,
        );
        return "error" in confirmed
          ? confirmed
          : {
              ...confirmed,
              detail: await readDetailFor(tx, id, personId, drafting),
            };
      });
      return closeOutAnswer(result);
    },

    async closeOutSetting(personId, siteId) {
      if (!(await readableSite(pool, personId, siteId)))
        return { error: "not_found" };
      return readCloseOutSetting(pool, siteId);
    },

    async closeOutSettingFor(personId, workOrderId) {
      const visible = await visibleOrder(personId, workOrderId);
      if (!visible) return { error: "not_found" };
      return readCloseOutSetting(pool, visible.site_id);
    },

    async saveCloseOutSetting(personId, siteId, input) {
      const held = await readableSite(pool, personId, siteId);
      if (!held) return { error: "not_found" };
      if (!mayDo(held, "editSites")) return { error: "role_refused" };
      try {
        return await withActor(pool, personId, (tx) =>
          saveCloseOutSetting(tx, held, siteId, input),
        );
      } catch (err) {
        if (
          err instanceof pg.DatabaseError &&
          (err.constraint === "site_closeout_setting_once" ||
            err.message === "closeout_entry_kept")
        )
          return err.message === "closeout_entry_kept"
            ? { error: "closeout_entry_kept" }
            : { error: "closeout_setting_changed" };
        throw err;
      }
    },

    async partSuggestions(personId, siteId, typed) {
      if (!(await readableSite(pool, personId, siteId)))
        return { error: "not_found" };
      return { suggestions: await partSuggestionsAt(pool, siteId, typed) };
    },

    async holdReasons(personId, siteId) {
      if (!(await readableSite(pool, personId, siteId)))
        return { error: "not_found" };
      return {
        ...(await readHoldReasons(pool, siteId)),
        used: await holdReasonUses(pool, siteId),
      };
    },

    async saveHoldReasons(personId, siteId, input) {
      const held = await readableSite(pool, personId, siteId);
      if (!held) return { error: "not_found" };
      if (!mayDo(held, "editSites")) return { error: "role_refused" };
      try {
        const saved = await withActor(pool, personId, (tx) =>
          saveHoldReasons(tx, held, siteId, input),
        );
        if ("error" in saved) return saved;
        return { ...saved, used: await holdReasonUses(pool, siteId) };
      } catch (err) {
        if (
          err instanceof pg.DatabaseError &&
          (err.constraint === "site_hold_reasons_once" ||
            err.message === "hold_reason_kept")
        )
          return err.message === "hold_reason_kept"
            ? { error: "hold_reason_kept" }
            : { error: "hold_reasons_changed" };
        throw err;
      }
    },

    async forAsset(personId, assetId, automatic) {
      const res = await pool.query<{ site_id: string }>(
        `SELECT a.site_id FROM asset a JOIN site s ON s.id = a.site_id
         WHERE a.id = $2::uuid AND a.deleted_at IS NULL AND a.undone_at IS NULL
           AND ${siteVisibleTo("$1")}`,
        [personId, assetId],
      );
      const site = res.rows[0]?.site_id;
      const held = site && (await readableSite(pool, personId, site));
      if (!site || !held) return { error: "not_found" };
      const below = await pool.query<{ id: string }>(
        `WITH RECURSIVE below AS (
           SELECT a.id FROM asset a
           WHERE a.parent_id = $1 AND a.deleted_at IS NULL AND a.undone_at IS NULL
           UNION ALL
           SELECT a.id FROM asset a JOIN below ON a.parent_id = below.id
           WHERE a.deleted_at IS NULL AND a.undone_at IS NULL)
         SELECT id FROM below`,
        [assetId],
      );
      const ids = [assetId, ...below.rows.map((r) => r.id)];
      const orders = await pool.query(
        `SELECT ${COLUMNS} FROM work_order w
         WHERE w.site_id = $1 AND w.asset_id = ANY($2::uuid[]) AND w.undone_at IS NULL
         ORDER BY w.created_at DESC, w.id`,
        [site, ids],
      );
      const reasons = await pool.query<{ id: string; reason: string }>(
        `SELECT DISTINCT ON (e.work_order_id) e.work_order_id AS id, e.reason
         FROM work_order_event e JOIN work_order w ON w.id = e.work_order_id
         WHERE w.site_id = $1 AND w.asset_id = ANY($2::uuid[]) AND w.undone_at IS NULL
           AND w.status = 'cancelled' AND e.kind = 'cancelled'
         ORDER BY e.work_order_id, e.created_at DESC`,
        [site, ids],
      );
      const workOrders = await readApprovals(
        pool,
        await withRaisedBy(
          pool,
          orders.rows.map((r) => toOrder(toRow(r))),
        ),
        held,
      );
      const crews = mayDo(held, "linkAssetDowntime")
        ? await crewsOf(pool, site)
        : [];
      if (!automatic) await tellRejections(pool, personId, workOrders);
      return {
        work_orders: workOrders,
        child_assets: below.rows.length,
        downtime_work_order_ids: workOrders
          .filter(
            (order) =>
              order.asset_id === assetId &&
              mayRecordDowntimeOn(heldList(held), order, personId, crews),
          )
          .map((order) => order.id),
        downtime_link_work_order_ids: workOrders
          .filter(
            (order) =>
              order.asset_id === assetId &&
              mayLinkDowntimeTo(heldList(held), order, personId, crews),
          )
          .map((order) => order.id),
        cancel_reasons: Object.fromEntries(
          reasons.rows.map((r) => [r.id, r.reason]),
        ),
      };
    },
  };
}

function closeOutAnswer<T>(result: T | CloseOutError): T | WorkOrderError {
  return typeof result === "object" &&
    result !== null &&
    "error" in result &&
    result.error === "wrong_site"
    ? { error: "not_found" }
    : (result as T | WorkOrderError);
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
const optionalNumber = (v: unknown): v is number | null | undefined =>
  v === undefined || v === null || typeof v === "number";
const lower = (v: string | null | undefined) => (v ? v.toLowerCase() : null);

const CREATE_KEYS = [
  "id",
  "follow_up_of",
  "follow_up_step_id",
  "asset_id",
  "location_id",
  "urgency",
  "override",
  ...editableWorkOrderFields,
  ...labourPlanFields,
];

function readOverride(
  value: unknown,
): { priority: Priority; reason: string } | undefined | null {
  if (value === undefined) return undefined;
  if (
    !isObject(value) ||
    Object.keys(value).length !== 2 ||
    !isPriority(value.priority) ||
    !isText(value.reason)
  )
    return null;
  return { priority: value.priority, reason: value.reason };
}

export function readNewWorkOrder(
  body: unknown,
): WorkOrderInput | WorkOrderError {
  if (
    !isObject(body) ||
    Object.keys(body).some((k) => !CREATE_KEYS.includes(k))
  )
    return { error: "bad_request" };
  const { id, asset_id, location_id, title, work_type, sub_type_id } = body;
  const { follow_up_of, follow_up_step_id } = body;
  const { description, estimated_hours, urgency } = body;
  const { planned_headcount, labour_hours_override } = body;
  const override = readOverride(body.override);
  if (
    !isUrgency(urgency) ||
    override === null ||
    !optionalId(id) ||
    !optionalId(follow_up_of) ||
    !optionalId(follow_up_step_id) ||
    (follow_up_step_id && !follow_up_of) ||
    !optionalId(asset_id) ||
    !optionalId(location_id) ||
    (!asset_id && !location_id) ||
    !isText(title) ||
    !isWorkType(work_type) ||
    !optionalId(sub_type_id) ||
    !optionalTextValue(description) ||
    !optionalNumber(estimated_hours) ||
    !optionalNumber(planned_headcount) ||
    !optionalNumber(labour_hours_override)
  )
    return { error: "bad_request" };
  return {
    ...(id ? { id: id.toLowerCase() } : {}),
    ...(follow_up_of ? { follow_up_of: follow_up_of.toLowerCase() } : {}),
    ...(follow_up_step_id
      ? { follow_up_step_id: follow_up_step_id.toLowerCase() }
      : {}),
    asset_id: lower(asset_id),
    location_id: lower(location_id),
    title,
    work_type,
    sub_type_id: lower(sub_type_id),
    description: description ?? null,
    estimated_hours: estimated_hours ?? null,
    ...(typeof planned_headcount === "number" ? { planned_headcount } : {}),
    ...(typeof labour_hours_override === "number"
      ? { labour_hours_override }
      : {}),
    urgency,
    ...(override ? { override } : {}),
  };
}

export function readWorkOrderChanges(
  body: unknown,
): (WorkOrderChanges & PlanChanges & { reason?: string }) | WorkOrderError {
  const keys: readonly string[] = [
    ...editableWorkOrderFields,
    "estimated_cost",
    ...labourPlanFields,
    ...planFields,
  ];
  if (!isObject(body)) return { error: "bad_request" };
  const { reason, ...fields } = body;
  if (
    Object.keys(fields).length === 0 ||
    Object.keys(fields).some((k) => !keys.includes(k))
  )
    return { error: "bad_request" };
  const plan = readPlanChanges(fields);
  if (!plan) return { error: "bad_request" };
  const out: WorkOrderChanges & PlanChanges & { reason?: string } = { ...plan };
  if (reason !== undefined) {
    if (typeof reason !== "string" || moveReasonProblem(reason))
      return { error: "bad_request" };
    out.reason = reason.trim();
  }
  if ("title" in fields) {
    if (!isText(fields.title)) return { error: "bad_request" };
    out.title = fields.title;
  }
  if ("work_type" in fields) {
    if (!isWorkType(fields.work_type)) return { error: "bad_request" };
    out.work_type = fields.work_type;
  }
  if ("sub_type_id" in fields) {
    if (!optionalId(fields.sub_type_id) || fields.sub_type_id === undefined)
      return { error: "bad_request" };
    out.sub_type_id = lower(fields.sub_type_id);
  }
  if ("description" in fields) {
    if (fields.description !== null && !isText(fields.description))
      return { error: "bad_request" };
    out.description = fields.description;
  }
  if ("estimated_hours" in fields) {
    if (
      fields.estimated_hours !== null &&
      typeof fields.estimated_hours !== "number"
    )
      return { error: "bad_request" };
    out.estimated_hours = fields.estimated_hours;
  }
  for (const field of [...labourPlanFields, "estimated_cost"] as const) {
    if (!(field in fields)) continue;
    const value = fields[field];
    if (value !== null && typeof value !== "number")
      return { error: "bad_request" };
    out[field] = value;
  }
  return out;
}
