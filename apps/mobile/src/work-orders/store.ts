import {
  applyWorkOrderCommands,
  approvalStopsStart,
  assetWork,
  awaitsSubmitAgain,
  type CloseOut,
  type CloseOutChanges,
  type CloseOutDraft,
  type CloseOutProblem,
  type CloseOutSetting,
  type CloseOutState,
  type CloseOutValueField,
  type CloseOutValues,
  type ComponentsKnown,
  type ConfirmReason,
  checklistGate,
  checkWorkOrderStart,
  closeOutAiFieldOf,
  closeOutChangesProblem,
  closeOutDraftOf,
  closeOutMissing,
  closeOutOf,
  closeOutRuleFor,
  componentOffered,
  confirmProblem,
  crewTimersOf,
  type DraftConfirmProblem,
  type DraftEdits,
  defaultCloseOutSetting,
  defaultHoldReasons,
  defaultLabourSetting,
  defaultPrioritySetting,
  draftConfirmation,
  draftHoldsClose,
  draftPendingFor,
  emptyCloseOut,
  type FailedComponent,
  finishBy,
  type HoldableStatus,
  type HoldReasons,
  holdNoteProblem,
  isHoldable,
  isLocked,
  isUrgency,
  type LabourSetting,
  liveHoldReasons,
  madeFromPm,
  moveNeedsDayAndShift,
  moveReasonProblem,
  type NewWorkOrder,
  nextStatus,
  normaliseCloseOutChanges,
  optionalText,
  type PlanChanges,
  type PlanProblem,
  type PriorityChange,
  type PrioritySetting,
  parseCloseOutCommand,
  parseCloseOutSetting,
  parseHoldCommand,
  parseHoldReasons,
  parseLabourSetting,
  parsePriorityChange,
  parsePrioritySetting,
  parseReadinessCommand,
  parseWorkOrderMove,
  partSuggestions,
  placementFields,
  planProblem,
  priorityLevel,
  priorityOf,
  type ReadinessCommand,
  type ReasonProblem,
  readinessNoteProblem,
  type SiteCrew,
  type SitePerson,
  type SiteShift,
  seenMatches,
  siteCrewOf,
  siteGuestPersonOf,
  sitePersonOf,
  siteShiftOf,
  type TimeEntryInput,
  type TimeSheet,
  type TreeAsset,
  timeSheet,
  type WorkOrder,
  type WorkOrderActor,
  type WorkOrderApproval,
  type WorkOrderChanges,
  type WorkOrderEvent,
  type WorkOrderField,
  type WorkOrderHold,
  type WorkOrderMove,
  type WorkOrderProblem,
  type WorkOrderStatus,
  type WorkOrderTime,
  type WorkSubType,
  workOrderEventOf,
  workOrderFieldsProblem,
  workOrderHoldOf,
  workOrderOf,
  workOrderPlanOf,
  workOrderTimeOf,
  workSubTypeOf,
} from "@hum/session";
import {
  type Change,
  type Json,
  type RefusalReason,
  sameCommandAgain,
} from "@hum/sync";
import type { DeviceStore, RefusedChange, SyncState } from "@hum/sync/device";
import { assetsOf } from "../assets/store.ts";
import { newDeviceId } from "../auth/device-id.ts";
import { hasCatalogueParts } from "../parts/part-issue-queue.ts";
import { quotedTitle, raisedOrders } from "../requests/model.ts";
import { checklistOf } from "./checklist.ts";
import { approvalRefusal } from "./copy.ts";

const TABLE = "work_order";

export interface WorkOrderRefusal {
  change_id: string;
  reason: RefusalReason;
  detail: string | null;
  move: WorkOrderMove | null;
  priority: PriorityChange | null;
  readiness: ReadinessCommand | null;
  made_at: string;
}

export interface WorkOrderNode extends WorkOrder {
  sync: SyncState;
  /** A close-out, time or parts change here is pending or still refused. */
  details_unsent?: true;
  refusal: WorkOrderRefusal | null;
  /** Hum refused to add it, so it is only this phone's draft (#1701). */
  refused_create?: true;
  /** Its photos and recordings, and how many Hum has verified (#160). */
  media: { verified: number; total: number } | null;
  /** When Hum last said its `approval` waits (#1521). */
  approval_read_at?: string;
}

/** An approval as the phone last knew it. */
export interface KnownApproval {
  /** IDs still ahead of the look, or a terminal answer for this rejection. */
  seen?: readonly string[] | "done";
  approval: WorkOrderApproval;
  /** When Hum said so (ISO time), or null when the saved time can't be read. */
  read_at: string | null;
}

/** By work order. One that isn't here has no approval this phone knows of. */
export type KnownApprovals = ReadonlyMap<string, KnownApproval>;

/** The site's priority table and targets as the phone last pulled them. */
export function prioritySettingOf(
  store: DeviceStore,
  siteId: string,
): PrioritySetting {
  const row = store
    .records("site_priority_setting")
    .find((r) => r.site_id === siteId && !r.data.deleted_at);
  return (
    (row && parsePrioritySetting({ ...row.data, version: row.version })) ??
    defaultPrioritySetting
  );
}

/** Work with a close-out, time or parts change in flight or refused. */
function detailsUnsent(store: DeviceStore): Set<string> {
  const ids = new Set<string>();
  const add = (id: unknown) => typeof id === "string" && ids.add(id);
  for (const { change, state, awaitingCopy, receipt } of store.outbox()) {
    if (
      change.table !== CLOSE_OUT_TABLE &&
      change.table !== TIME_TABLE &&
      change.table !== "part_movement"
    )
      continue;
    if (
      state === "sent" &&
      !awaitingCopy &&
      !(
        receipt?.outcome === "refused" &&
        store
          .refusedChanges(change.table, change.record_id)
          .some((refusal) => refusal.change.change_id === change.change_id)
      )
    )
      continue;
    if (change.table === CLOSE_OUT_TABLE) {
      add(change.record_id);
      continue;
    }
    const row = store.record(change.table, change.record_id)?.data;
    add(row?.work_order_id);
    // A return names only the issue it came from.
    if (typeof row?.issue_id === "string")
      add(store.record(change.table, row.issue_id)?.data.work_order_id);
  }
  return ids;
}

const removed = ({ data }: { data: Record<string, unknown> }) =>
  data.deleted_at != null;

/**
 * Whether undoing its import took this work order out (#1489). Its row stays
 * on the phone, marked, and no list or page shows it.
 */
export function workOrderRemoved(store: DeviceStore, id: string): boolean {
  const record = store.record(TABLE, id);
  return record !== undefined && removed(record);
}

/**
 * `assets` is the site's assets as this phone shows them (`assetsOf`), so a
 * queued work order gets the priority its form showed, even from a score not
 * yet sent.
 */
export function workOrdersOf(
  store: DeviceStore,
  siteId: string,
  actor: WorkOrderActor & { id: string },
  assets: readonly Pick<TreeAsset, "id" | "criticality">[],
  approvals: KnownApprovals = new Map(),
): {
  orders: WorkOrderNode[];
  pending: WorkOrderEvent[];
  setting: PrioritySetting;
  /** Every hold at the site as shown, queued ones `pending` (#158). */
  holds: WorkOrderHold[];
} {
  const setting = prioritySettingOf(store, siteId);
  const made = new Map<string, Change>();
  const refusedCreates = new Set<string>();
  for (const { change, receipt } of store.outbox())
    if (change.table === TABLE && change.op === "create") {
      made.set(change.record_id, change);
      if (receipt?.outcome === "refused") refusedCreates.add(change.record_id);
      else refusedCreates.delete(change.record_id);
    }
  const raised = raisedOrders(store, siteId);
  const unsentDetails = detailsUnsent(store);
  const nodes: WorkOrderNode[] = [];
  const pending: WorkOrderEvent[] = [];
  for (const { record, sync, refusal: latest, media } of store.recordsWithSync(
    TABLE,
  )) {
    if (record.site_id !== siteId || removed(record)) continue;
    const refusal = latest && refusalShown(store, record.id, latest);
    const create = made.get(record.id);
    const at = create?.made_at ?? new Date(0).toISOString();
    const start = create?.on_the_spot;
    const urgency = record.data.urgency;
    const given =
      record.version === 0 && isUrgency(urgency)
        ? priorityOf(
            setting.priority_table,
            priorityLevel(
              assets.find((a) => a.id === record.data.asset_id)?.criticality ??
                null,
            ),
            urgency,
          )
        : null;
    const startCheck = checkWorkOrderStart({
      from: null,
      to: "in_progress",
      hasStarted: false,
      readiness: [],
    });
    const unsent =
      record.version === 0
        ? {
            status:
              start && !("error" in startCheck) ? "in_progress" : "approved",
            ...(start ? { unplanned: true, lead_id: actor.id } : {}),
            status_since: at,
            created_by: actor.id,
            created_at: at,
            code: null,
            priority: given,
            priority_overridden: false,
            target_from: at,
            finish_by: given && finishBy(at, setting.targets, given),
          }
        : {};
    const order = workOrderOf({
      ...record.data,
      ...unsent,
      version: record.version,
    });
    if (!order) continue;
    if (record.version === 0)
      pending.push({
        id: `created-${order.id}`,
        site_id: siteId,
        work_order_id: order.id,
        kind: "created",
        from_status: null,
        to_status: order.status,
        from_priority: null,
        to_priority: order.priority,
        reason: null,
        role: actor.role,
        company_role: actor.role === null ? null : false,
        actor_name: actor.name,
        made_at: at,
        made_offline: create?.made_offline ?? true,
        created_at: at,
      });
    const source = raised.get(order.id);
    nodes.push({
      ...order,
      ...quotedTitle(source, order.title),
      // Until anyone changes the description, its words are the program's.
      ...(source?.description === order.description && {
        request_raised_by: source.by,
      }),
      sync,
      ...(unsentDetails.has(order.id) && { details_unsent: true }),
      ...(record.version === 0 &&
        refusedCreates.has(order.id) && { refused_create: true }),
      media,
      refusal: refusal
        ? {
            change_id: refusal.change.change_id,
            reason: refusal.reason,
            detail: refusal.detail ?? null,
            move:
              refusal.change.op === "command"
                ? parseWorkOrderMove(refusal.change.fields)
                : null,
            priority:
              refusal.change.op === "command"
                ? parsePriorityChange(refusal.change.fields)
                : null,
            readiness:
              refusal.change.op === "command"
                ? parseReadinessCommand(refusal.change.fields)
                : null,
            made_at: refusal.change.made_at,
          }
        : null,
    });
  }
  const commands = store.commandsShown(TABLE).flatMap((change) => {
    const command =
      change.site_id === siteId
        ? (parseWorkOrderMove(change.fields) ??
          parsePriorityChange(change.fields) ??
          parseReadinessCommand(change.fields) ??
          parseHoldCommand(change.fields))
        : null;
    return command
      ? [
          {
            work_order_id: change.record_id,
            change_id: change.change_id,
            command,
            at: change.made_at,
          },
        ]
      : [];
  });
  const startedOrders = new Set<string>();
  for (const { site_id, data } of commands.length > 0 || approvals.size > 0
    ? store.records("work_order_event")
    : [])
    if (
      site_id === siteId &&
      data.to_status === "in_progress" &&
      typeof data.work_order_id === "string"
    )
      startedOrders.add(data.work_order_id);
  const shown = applyWorkOrderCommands(
    nodes,
    commands,
    actor,
    setting.targets,
    {
      reasons: holdReasonsOf(store, siteId).reasons,
      holds: pulledHolds(store).filter((h) => h.site_id === siteId),
      personId: actor.id,
    },
    startedOrders,
  );
  for (const { to_status, work_order_id } of shown.events)
    if (to_status === "in_progress") startedOrders.add(work_order_id);
  for (const hold of shown.holds)
    if (hold.from_status === "in_progress")
      startedOrders.add(hold.work_order_id);
  return {
    orders: shown.orders.map((order) =>
      withApproval(order, approvals, startedOrders),
    ),
    pending: [...pending, ...shown.events],
    setting,
    holds: shown.holds,
  };
}

/**
 * The refusal a work order's card shows: its latest, unless the oldest one
 * left is a start its approval stopped. What was queued after that start was
 * refused because of it, so its reason comes first (#1523).
 */
function refusalShown(
  store: DeviceStore,
  id: string,
  latest: RefusedChange,
): RefusedChange {
  const [oldest] = store.refusedChanges(TABLE, id);
  return oldest && approvalRefusal(oldest) ? oldest : latest;
}

/**
 * The approval this phone last read, beside the work order it shows. A start
 * the phone knows of, its own unsent one included, came before the decision.
 * A guest's `held` says only that a start is stopped, so it ends with one.
 */
function withApproval(
  order: WorkOrderNode,
  approvals: KnownApprovals,
  started: ReadonlySet<string>,
): WorkOrderNode {
  const known = approvals.get(order.id);
  if (!known || order.status === "cancelled") return order;
  const { approval, read_at } = known;
  const hasStarted =
    started.has(order.id) ||
    order.status === "in_progress" ||
    order.status === "complete" ||
    order.status === "closed";
  if (approval.state === "held" && hasStarted) return order;
  return {
    ...order,
    approval:
      approval.state === "held"
        ? approval
        : {
            ...approval,
            started_before: approval.started_before || hasStarted,
          },
    ...(read_at === null ? {} : { approval_read_at: read_at }),
  };
}

export function eventsOf(
  store: DeviceStore,
  workOrderId: string,
  pending: readonly WorkOrderEvent[],
): WorkOrderEvent[] {
  const pulled = store
    .records("work_order_event")
    .map((r) => workOrderEventOf(r.data))
    .filter(
      (e): e is WorkOrderEvent => e !== null && e.work_order_id === workOrderId,
    );
  return [...pulled, ...pending.filter((e) => e.work_order_id === workOrderId)];
}

export function subTypesOf(store: DeviceStore): WorkSubType[] {
  return store
    .records("work_sub_type")
    .map((r) => workSubTypeOf(r.data))
    .filter((t): t is WorkSubType => t !== null);
}

export type WorkOrderResult =
  | { ok: true; id: string }
  | { ok: false; field: WorkOrderField; problem: WorkOrderProblem };

function stored(changes: WorkOrderChanges): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const [field, value] of Object.entries(changes))
    out[field] =
      field === "title"
        ? String(value).trim()
        : field === "description"
          ? optionalText(value as string | null)
          : (value as Json);
  return out;
}

/**
 * Queues a new work order, and a Planner's override of the priority they saw
 * Hum give as its own command after it (WO rule 6).
 */
export function createWorkOrder(
  store: DeviceStore,
  siteId: string,
  input: NewWorkOrder,
  override: Omit<PriorityChange, "kind"> | null = null,
): WorkOrderResult {
  const problem = workOrderFieldsProblem(input);
  if (problem) return { ok: false, ...problem };
  const reason = override && moveReasonProblem(override.reason);
  if (reason) return { ok: false, field: "reason", problem: reason };
  const { asset_id, location_id, urgency, ...fields } = input;
  const { record_id } = store.create(TABLE, siteId, {
    asset_id,
    location_id,
    status: "approved",
    urgency,
    ...stored(fields),
  });
  if (override && override.to !== override.from)
    overridePriority(store, record_id, { kind: "priority", ...override });
  return { ok: true, id: record_id };
}

/** A Planner's override, queued as a whole command with the priority they saw. */
export function overridePriority(
  store: DeviceStore,
  id: string,
  change: PriorityChange,
): WorkOrderResult {
  const problem = moveReasonProblem(change.reason);
  if (problem) return { ok: false, field: "reason", problem };
  store.command(TABLE, id, { ...change, reason: change.reason.trim() });
  return { ok: true, id };
}

/**
 * A readiness change (#159), queued as a whole command, with or without
 * signal: pick whether a check applies, or mark it met or set it back with
 * an optional note. Hum's rules decide when it arrives.
 */
export function changeReadiness(
  store: DeviceStore,
  id: string,
  command: ReadinessCommand,
): WorkOrderResult {
  if (command.kind === "readiness_applies") {
    store.command(TABLE, id, { ...command });
    return { ok: true, id };
  }
  const problem = readinessNoteProblem(command.note);
  if (problem) return { ok: false, field: "note", problem };
  const note = (command.note ?? "").trim();
  store.command(TABLE, id, { ...command, note: note === "" ? null : note });
  return { ok: true, id };
}

/** An edit's answer: queued, a field's problem, or rejected work the web corrects. */
export type EditResult = WorkOrderResult | { ok: false; approval: "rejected" };

/**
 * Queues an edit. Rejected work that never started is changed on the web
 * (DESIGN.md, *Work order approvals (#1460)*), so nothing is queued for it.
 */
export function editWorkOrder(
  store: DeviceStore,
  id: string,
  changes: WorkOrderChanges,
  approval: WorkOrder["approval"] = null,
): EditResult {
  if (awaitsSubmitAgain(approval)) return { ok: false, approval: "rejected" };
  const problem = workOrderFieldsProblem(changes);
  if (problem) return { ok: false, ...problem };
  if (Object.keys(changes).length > 0) store.update(TABLE, id, stored(changes));
  return { ok: true, id };
}

/** A move's answer: queued, a problem with its reason, or a day and shift it still needs. */
export type MoveResult =
  | WorkOrderResult
  | { ok: false; plan: "needs_schedule" }
  | { ok: false; approval: "waiting" };

/**
 * Queues a move as a whole command. A move to Scheduled needs a day and a
 * shift on the work order as the phone shows it, unsent plan edits
 * included (WO rule 7); without both nothing is queued. Nor is a start while
 * its approval, as `workOrdersOf` shows it, still waits (Approval rule 5).
 */
export function moveWorkOrder(
  store: DeviceStore,
  id: string,
  move: WorkOrderMove,
  approval: WorkOrder["approval"] = null,
  queue: typeof commandAgain = (to, table, record, fields) =>
    to.command(table, record, fields),
): MoveResult {
  if ("reason" in move) {
    const problem = moveReasonProblem(move.reason);
    if (problem) return { ok: false, field: "reason", problem };
  }
  const to = nextStatus(move.from, move.kind)?.to;
  if (to !== undefined && startWaits(move.from, to, approval))
    return { ok: false, approval: "waiting" };
  const shown = workOrderPlanOf(store.record(TABLE, id)?.data ?? {});
  if (to !== undefined && moveNeedsDayAndShift(shown, to))
    return { ok: false, plan: "needs_schedule" };
  queue(store, TABLE, id, {
    ...move,
    ...("reason" in move ? { reason: move.reason.trim() } : {}),
  });
  return { ok: true, id };
}

function startWaits(
  from: WorkOrderMove["from"],
  to: WorkOrder["status"],
  approval: WorkOrder["approval"],
): boolean {
  const start = checkWorkOrderStart({
    from,
    to,
    hasStarted:
      approval && approval.state !== "held" ? approval.started_before : false,
    // The permit is asked about before the move is queued.
    readiness: [],
    approval: approval ?? null,
  });
  return "error" in start;
}

/**
 * Moves, time and edits from a screen, which may have been drawn before the
 * phone learned of an approval. Each reads the approval, and any start on this
 * phone, when it is called.
 */
export function startCommands(
  store: DeviceStore,
  {
    siteId,
    actor,
    assets,
    approvals,
  }: {
    siteId: string;
    actor: WorkOrderActor & { id: string };
    assets: readonly Pick<TreeAsset, "id" | "criticality">[];
    approvals: () => KnownApprovals | undefined;
  },
) {
  const approvalNow = (id: string) =>
    workOrdersOf(store, siteId, actor, assets, approvals()).orders.find(
      (order) => order.id === id,
    )?.approval;
  return {
    edit: (id: string, changes: WorkOrderChanges): EditResult =>
      editWorkOrder(store, id, changes, approvalNow(id)),
    /** Rejected before any start: only the web changes it (#1523). */
    correctedOnWeb: (id: string): boolean => awaitsSubmitAgain(approvalNow(id)),
    move: (id: string, move: WorkOrderMove): MoveResult =>
      moveWorkOrder(store, id, move, approvalNow(id)),
    resume: (id: string, holdId: string) =>
      approvalStopsStart(approvalNow(id))
        ? null
        : resumeWork(store, id, holdId),
    logTime: (
      order: { id: string; site_id: string },
      entry: PhoneTimeEntry,
    ): TimeResult =>
      logTime(store, order, actor.id, entry, approvalNow(order.id)),
  };
}

export function discardRefusal(
  store: DeviceStore,
  refusal: WorkOrderRefusal,
): void {
  store.discard(refusal.change_id);
}

export function assetWorkOf<W extends WorkOrder>(
  orders: readonly W[],
  assetId: string,
  assets: readonly Pick<TreeAsset, "id" | "parent_id">[],
): { open: W[]; history: W[]; childAssets: number } {
  const ids = new Set([assetId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const a of assets)
      if (a.parent_id !== null && ids.has(a.parent_id) && !ids.has(a.id)) {
        ids.add(a.id);
        grew = true;
      }
  }
  return { ...assetWork(orders, ids), childAssets: ids.size - 1 };
}

function siteRows<T>(
  store: DeviceStore,
  table: string,
  siteId: string,
  read: (row: unknown) => T | null,
): T[] {
  return store
    .records(table)
    .filter((r) => r.site_id === siteId)
    .map((r) => read({ ...r.data, version: r.version }))
    .filter((x): x is T => x !== null);
}

/** The site's shifts as last pulled, archived ones too, so a plan can still name its shift (#157). */
export function shiftsOf(store: DeviceStore, siteId: string): SiteShift[] {
  return siteRows(store, "site_shift", siteId, siteShiftOf);
}

export function crewsOf(store: DeviceStore, siteId: string): SiteCrew[] {
  return siteRows(store, "site_crew", siteId, siteCrewOf);
}

/**
 * Everyone who belongs to the site, by name and roles, and its contractor
 * guests (#176); the phone never holds their email.
 */
export function sitePeopleOf(store: DeviceStore, siteId: string): SitePerson[] {
  return [
    ...siteRows(store, "site_member", siteId, sitePersonOf),
    ...siteRows(store, "site_guest", siteId, siteGuestPersonOf),
  ];
}

export type PlanResult =
  | { ok: true; id: string }
  | { ok: false; plan: PlanProblem }
  | { ok: false; field: "reason"; problem: ReasonProblem };

/**
 * A Planner's assignment and schedule (WO rules 7 and 8), queued as a field
 * edit with or without signal, so two Planners' days clash by field (WO
 * rule 19). The whole plan it leaves is checked before anything is queued.
 */
export function planWorkOrder(
  store: DeviceStore,
  id: string,
  changes: PlanChanges,
  /** Its status as the phone shows it, queued moves included; Scheduled needs both (WO rule 7). */
  status?: string,
  /**
   * Why it moves in a locked week (#175). It goes with a change of day,
   * shift, crew or lead, and a locked week's change record keeps it once
   * the change uploads. A blank one is none.
   */
  reason?: string,
): PlanResult {
  const shown = store.record(TABLE, id);
  const plan = { ...workOrderPlanOf(shown?.data ?? {}), ...changes };
  const problem = planProblem(
    plan,
    status ??
      (typeof shown?.data.status === "string" ? shown.data.status : undefined),
  );
  if (problem) return { ok: false, plan: problem };
  const why = reason?.trim() || undefined;
  const reasonProblem = why === undefined ? null : moveReasonProblem(why);
  if (reasonProblem)
    return { ok: false, field: "reason", problem: reasonProblem };
  if (Object.keys(changes).length > 0)
    store.update(
      TABLE,
      id,
      changes as Record<string, Json>,
      placementFields.some((field) => field in changes) ? why : undefined,
    );
  return { ok: true, id };
}

// On hold and each person's time on the phone (#158). Holds, resumes and
// undos queue as whole work order commands; time entries queue as creates.
// Both work with no signal.

const HOLD_TABLE = "work_order_hold";
const TIME_TABLE = "work_order_time";

export function labourSettingOf(
  store: DeviceStore,
  siteId: string,
): LabourSetting {
  const row = store
    .confirmedRecords("site_labour_setting")
    .find((r) => r.site_id === siteId);
  return (
    (row && parseLabourSetting({ ...row.data, version: row.version })) ??
    defaultLabourSetting
  );
}

/** The site's hold reasons as the phone last pulled them, else WO rule 9's. */
export function holdReasonsOf(store: DeviceStore, siteId: string): HoldReasons {
  const row = store
    .records("site_hold_reasons")
    .find((r) => r.site_id === siteId && !r.data.deleted_at);
  return (
    (row && parseHoldReasons({ ...row.data, version: row.version })) ??
    defaultHoldReasons
  );
}

function pulledHolds(store: DeviceStore): WorkOrderHold[] {
  return store
    .records(HOLD_TABLE)
    .map((r) => workOrderHoldOf(r.data))
    .filter((h): h is WorkOrderHold => h !== null);
}

/** Everyone's time on a work order, queued entries included. */
export function timeEntriesOf(
  store: DeviceStore,
  workOrderId: string,
): WorkOrderTime[] {
  const made = new Map<string, string>();
  for (const { change } of store.outbox())
    if (change.table === TIME_TABLE && change.op === "create")
      made.set(change.record_id, change.made_at);
  const rows = store
    .records(TIME_TABLE)
    .filter((r) => r.data.work_order_id === workOrderId)
    .map((r) =>
      workOrderTimeOf({
        ...r.data,
        id: r.id,
        site_id: r.site_id,
        hold_id: r.data.hold_id ?? null,
        created_by: r.data.created_by ?? r.data.person_id,
        created_at: r.data.created_at ?? made.get(r.id),
      }),
    )
    .filter((t): t is WorkOrderTime => t !== null);
  const known = new Set(rows.map((r) => r.id));
  for (const change of store.onTheSpotStarts()) {
    const start = change.on_the_spot;
    const id =
      change.record_id === workOrderId
        ? change.record_id
        : start.timer_snapshot.find((p) => p.work_order_id === workOrderId)
            ?.stop_id;
    if (!id || known.has(id)) continue;
    const starting = change.record_id === workOrderId;
    rows.push({
      id,
      site_id: change.site_id,
      work_order_id: workOrderId,
      person_id: start.person_id,
      kind: starting ? "start" : "stop",
      started_at: starting ? change.made_at : null,
      ended_at: starting ? null : change.made_at,
      hold_id: null,
      stop_reason: starting ? null : "switched",
      created_at: change.made_at,
      created_by: start.person_id,
    });
  }
  return rows;
}

/**
 * A work order's time sheet as the phone shows it: pulled and queued time,
 * with every hold as shown (`workOrdersOf().holds`), so a queued hold stops
 * the timers that ran when it began, and a queued Complete stops the timers
 * running when it was made, as Hum will (#383).
 */
export function timeSheetOf(
  store: DeviceStore,
  workOrderId: string,
  holds: readonly WorkOrderHold[],
  now: string,
): TimeSheet {
  const completions = store
    .commandsShown(TABLE)
    .filter(
      (c) =>
        c.record_id === workOrderId &&
        parseWorkOrderMove(c.fields)?.kind === "complete",
    )
    .map((c) => c.made_at);
  return timeSheet(
    timeEntriesOf(store, workOrderId),
    holds.filter((h) => h.work_order_id === workOrderId),
    now,
    completions,
  );
}

export interface CrewTime {
  /** Who has a timer running on Hum's copy, and on which work order. */
  running: ReadonlyMap<string, string>;
  /** People with a change Hum hasn't confirmed: neither Free nor working. */
  unsettled: ReadonlySet<string>;
}

/**
 * Crew availability from confirmed records only (#861): the pulled work
 * orders, time and holds, never this phone's queued starts, stops, holds or
 * Completes. Anyone a queued change touches is unsettled, so a Supervisor's
 * Free never rests on a change Hum may refuse. Only the given site counts:
 * Hum switches timers per site and person, so time elsewhere doesn't.
 */
export function confirmedCrewTime(
  store: Pick<DeviceStore, "confirmedRecords" | "outbox">,
  siteId: string,
  now: string,
): CrewTime {
  const here = (r: { site_id: string | null }) => r.site_id === siteId;
  const times = store
    .confirmedRecords(TIME_TABLE)
    .filter(here)
    .map((r) =>
      workOrderTimeOf({
        ...r.data,
        id: r.id,
        site_id: r.site_id,
        hold_id: r.data.hold_id ?? null,
        created_by: r.data.created_by ?? r.data.person_id,
      }),
    )
    .filter((t): t is WorkOrderTime => t !== null);
  const holds = store
    .confirmedRecords(HOLD_TABLE)
    .filter(here)
    .map((r) => workOrderHoldOf(r.data))
    .filter((h): h is WorkOrderHold => h !== null);
  const orders = store
    .confirmedRecords(TABLE)
    .filter((r) => here(r) && !r.data.deleted_at)
    .map((r) => ({ id: r.id, status: String(r.data.status) }));
  const timers = crewTimersOf(orders, times, holds, now);
  const crewOf = timers.on_order;
  const running = new Map(
    [...timers.working].map(([person, timer]) => [person, timer.order_id]),
  );
  const timeOwner = new Map(times.map((t) => [t.id, t.person_id]));
  const unsettled = new Set(timers.left_on);
  for (const { change, state, awaitingCopy } of store.outbox()) {
    if ((state === "sent" && !awaitingCopy) || !here(change)) continue;
    const { fields } = change;
    if (change.table === TIME_TABLE) {
      const person =
        typeof fields.person_id === "string"
          ? fields.person_id
          : timeOwner.get(change.record_id);
      if (person) unsettled.add(person);
    }
    const orderId =
      change.table === TABLE
        ? change.record_id
        : typeof fields.work_order_id === "string"
          ? fields.work_order_id
          : null;
    if (change.table !== TIME_TABLE && orderId)
      for (const id of crewOf.get(orderId) ?? []) unsettled.add(id);
    if (change.on_the_spot) {
      unsettled.add(change.on_the_spot.person_id);
      for (const id of crewOf.get(change.record_id) ?? []) unsettled.add(id);
    }
  }
  return { running, unsettled };
}

export type HoldResult =
  | { ok: true; hold_id: string; change_id: string }
  | { ok: false; field: "note"; problem: ReasonProblem }
  | { ok: false; problem: "reason_not_offered" | "not_holdable" };

/** Queues putting a work order on hold with a reason from the site's list. */
export function putOnHold(
  store: DeviceStore,
  order: { id: string; site_id: string; status: string },
  reasonKey: string,
  note: string | null,
  newId: () => string = () => newDeviceId(),
): HoldResult {
  if (!isHoldable(order.status)) return { ok: false, problem: "not_holdable" };
  const offered = liveHoldReasons(holdReasonsOf(store, order.site_id).reasons);
  if (!offered.some((r) => r.key === reasonKey))
    return { ok: false, problem: "reason_not_offered" };
  const problem = holdNoteProblem(note);
  if (problem) return { ok: false, field: "note", problem };
  const holdId = newId();
  const change_id = store.command(TABLE, order.id, {
    kind: "hold",
    from: order.status as HoldableStatus,
    hold_id: holdId,
    reason_key: reasonKey,
    note: note?.trim() ? note.trim() : null,
  });
  return { ok: true, hold_id: holdId, change_id };
}

/** Queues resuming: back to the status the hold left (WO rule 24). */
export function resumeWork(
  store: DeviceStore,
  workOrderId: string,
  holdId: string,
): string {
  return store.command(TABLE, workOrderId, { kind: "resume", hold_id: holdId });
}

/**
 * Undo after putting on hold (#158). While the hold hasn't started
 * uploading and nothing was queued on the work order after it, it is taken
 * back and nothing reaches Hum (`withdrawn`). Once it is on its way, Undo
 * goes to Hum as a command, which Hum judges within its Undo time
 * (`queued`). With something queued after it, Undo is refused and Resume
 * is the way back (`refused`).
 */
export function undoHold(
  store: DeviceStore,
  hold: { change_id: string; work_order_id: string; hold_id: string },
): "withdrawn" | "queued" | "refused" {
  const outbox = store.outbox();
  const mine = outbox.find((e) => e.change.change_id === hold.change_id);
  const later = outbox.some(
    (e) =>
      mine !== undefined &&
      e.seq > mine.seq &&
      e.state !== "sent" &&
      (e.change.record_id === hold.work_order_id ||
        (e.change.table === TIME_TABLE &&
          e.change.fields.work_order_id === hold.work_order_id &&
          e.change.fields.kind !== "manual")),
  );
  if (later) return "refused";
  if (store.withdraw(hold.change_id)) return "withdrawn";
  store.command(TABLE, hold.work_order_id, {
    kind: "undo_hold",
    hold_id: hold.hold_id,
  });
  return "queued";
}

export type TimeResult =
  | { ok: true; id: string }
  | { ok: false; problem: "time_invalid" | "approval" };

export type PhoneTimeEntry =
  | Extract<TimeEntryInput, { kind: "manual" }>
  | (Extract<TimeEntryInput, { kind: "start" | "stop" }> & { at: string });

/**
 * Queues the person's own time: a timer start or stop at the phone's time,
 * or a stretch added by hand (only ever added, never trimmed). A stop says
 * why: by the person, unless they switched to another work order (#161). A
 * timer doesn't start while the approval still stops the work (Approval rule 5).
 */
export function logTime(
  store: DeviceStore,
  order: { id: string; site_id: string },
  personId: string,
  entry: PhoneTimeEntry,
  approval: WorkOrder["approval"] = null,
): TimeResult {
  if (entry.kind === "start" && approvalStopsStart(approval))
    return { ok: false, problem: "approval" };
  const fields: Record<string, Json> =
    entry.kind === "manual"
      ? { started_at: entry.started_at, ended_at: entry.ended_at }
      : entry.kind === "start"
        ? { started_at: entry.at }
        : { ended_at: entry.at, stop_reason: entry.reason ?? "stopped_by_me" };
  if (entry.kind === "manual") {
    const length = Date.parse(entry.ended_at) - Date.parse(entry.started_at);
    if (!(length > 0 && length <= 24 * 60 * 60 * 1000))
      return { ok: false, problem: "time_invalid" };
  }
  const { record_id } = store.create(TIME_TABLE, order.site_id, {
    work_order_id: order.id,
    person_id: personId,
    kind: entry.kind,
    ...(entry.kind !== "start" && entry.category !== undefined
      ? { category: entry.category }
      : {}),
    ...fields,
  });
  return { ok: true, id: record_id };
}

// Close-out by hand (#162; WO rules 11 and 21). The close-out shares the
// work order's id; typing it, confirming it and Complete all work with no
// signal, each its own queued change.

const CLOSE_OUT_TABLE = "work_order_closeout";

/** The site's close-out setting as the phone last pulled it, else WO rule 11's. */
export function closeOutSettingOf(
  store: DeviceStore,
  siteId: string,
): CloseOutSetting {
  const row = store
    .records("site_closeout_setting")
    .find((r) => r.site_id === siteId && !r.data.deleted_at);
  return (
    (row && parseCloseOutSetting({ ...row.data, version: row.version })) ??
    defaultCloseOutSetting
  );
}

/**
 * What a failed component can name on this work order (#1725): what this
 * phone holds inside its machine, and the site's list. Work that doesn't
 * ask reads no asset. A guest names only the list, as Hum checks.
 */
export function componentsKnownOf(
  store: DeviceStore,
  order: { id: string; site_id: string; work_type: string },
  guest = false,
): ComponentsKnown {
  const asks = componentOffered(order.work_type);
  const machine = store.record(TABLE, order.id)?.data.asset_id;
  return {
    workType: order.work_type,
    assetId: typeof machine === "string" ? machine : null,
    assets:
      asks && !guest && typeof machine === "string"
        ? assetsOf(store, order.site_id)
        : [],
    entries: closeOutSettingOf(store, order.site_id).components,
  };
}

function pendingCloseOutEditSeq(
  store: DeviceStore,
  workOrderId: string,
): number {
  let latest = -1;
  for (const entry of store.outbox()) {
    if (
      entry.change.table !== CLOSE_OUT_TABLE ||
      entry.change.record_id !== workOrderId ||
      (entry.change.op !== "create" && entry.change.op !== "update")
    )
      continue;
    if (
      entry.receipt?.outcome === "refused" ||
      entry.receipt?.outcome === "late"
    )
      continue;
    if (entry.state !== "sent" || entry.awaitingCopy) latest = entry.seq;
  }
  return latest;
}

/** Close-out commands still on their way to Hum, oldest first: unsent, or sent and waiting for the pulled copy. */
function queuedCloseOutCommands(store: DeviceStore, workOrderId: string) {
  return store
    .outbox()
    .filter(
      (entry) =>
        entry.change.table === CLOSE_OUT_TABLE &&
        entry.change.record_id === workOrderId &&
        entry.change.op === "command" &&
        (entry.state !== "sent" || entry.awaitingCopy) &&
        entry.receipt?.outcome !== "refused" &&
        entry.receipt?.outcome !== "late",
    )
    .map((entry) => ({
      seq: entry.seq,
      command: parseCloseOutCommand(entry.change.fields),
    }));
}

const DRAFT_TABLE = "closeout_draft";
const DRAFT_DECISIONS: ReadonlySet<string> = new Set([
  "confirm_draft",
  "confirm_draft_for",
  "dismiss_draft",
]);

/**
 * The draft as pulled. Once a pull said the site drafts no close-outs, an
 * undecided one is hidden, as on Hum (#1800): it offers nothing, holds nothing
 * and the close-out is typed by hand. So is one from the old copy while the
 * site downloads again, because Hum may have taken it away; the whole new copy
 * says. A decision already queued on it still shows, and Hum judges it.
 */
function pulledDraft(
  store: DeviceStore,
  workOrderId: string,
): CloseOutDraft | null {
  const r = store.record(DRAFT_TABLE, workOrderId);
  const draft = r
    ? closeOutDraftOf({
        ...r.data,
        id: r.id,
        site_id: r.site_id,
        version: r.version,
      })
    : null;
  if (!draft || !draftHoldsClose(draft.state)) return draft;
  const old =
    store.redownloading(draft.site_id) &&
    !queuedCloseOutCommands(store, workOrderId).some(
      ({ command }) => command && DRAFT_DECISIONS.has(command.kind),
    );
  return old || store.closeOutDrafting(draft.site_id) === false ? null : draft;
}

/**
 * Hum's AI draft of the close-out as the phone shows it (#165): the pulled
 * draft, dismissed or confirmed at once by a queued command that hasn't
 * reached Hum yet. Null before Hum has drafted, and while AI is off.
 */
export function closeOutDraftShown(
  store: DeviceStore,
  workOrderId: string,
): CloseOutDraft | null {
  const draft = pulledDraft(store, workOrderId);
  if (!draft || draft.state === "dismissed" || draft.state === "confirmed")
    return draft;
  for (const { command } of queuedCloseOutCommands(store, workOrderId)) {
    if (command?.kind === "dismiss_draft")
      return { ...draft, state: "dismissed" };
    if (
      (command?.kind === "confirm_draft" ||
        command?.kind === "confirm_draft_for") &&
      draft.state === "ready" &&
      JSON.stringify(command.proposal) === JSON.stringify(draft.proposal)
    )
      return { ...draft, state: "confirmed" };
  }
  return draft;
}

/** The AI decisions as pulled by the phone, oldest first. */
export function closeOutLedgerOf(store: DeviceStore, workOrderId: string) {
  return store
    .records("closeout_ai_field")
    .filter((record) => record.data.work_order_id === workOrderId)
    .flatMap((record) => {
      const field = closeOutAiFieldOf({ ...record.data, id: record.id });
      return field ? [field] : [];
    })
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/** A work order's close-out as the phone shows it, unsent edits included. */
export function closeOutShown(
  store: DeviceStore,
  workOrderId: string,
): CloseOut | null {
  const r = store.record(CLOSE_OUT_TABLE, workOrderId);
  const pulled = r
    ? closeOutOf({
        ...r.data,
        id: r.id,
        site_id: r.site_id,
        version: r.version,
      })
    : null;
  const shown = withQueuedDraftConfirm(store, workOrderId, pulled);
  // Any edit to a close-out clears its confirmation on Hum (#162).
  if (
    shown &&
    pendingCloseOutEditSeq(store, workOrderId) >
      queuedDraftConfirmSeq(store, workOrderId)
  ) {
    return {
      ...shown,
      confirmed_at: null,
      confirmed_by: null,
      confirmed_by_name: null,
      confirmed_for: null,
      confirmed_for_name: null,
      confirm_reason: null,
      confirm_note: null,
    };
  }
  return shown;
}

/** The seq of the newest queued draft confirm the close-out shows, or -1. */
function queuedDraftConfirmSeq(
  store: DeviceStore,
  workOrderId: string,
): number {
  let seq = -1;
  for (const queued of queuedCloseOutCommands(store, workOrderId))
    if (
      queued.command?.kind === "confirm_draft" ||
      queued.command?.kind === "confirm_draft_for"
    )
      seq = queued.seq;
  return seq;
}

/**
 * The close-out with a queued draft confirm applied as Hum will apply it
 * (#165): Hum's values, or the person's edits, in fields still empty, and
 * confirmed. A confirm for another proposal than the pulled one shows
 * nothing: Hum will refuse it.
 */
function withQueuedDraftConfirm(
  store: DeviceStore,
  workOrderId: string,
  pulled: CloseOut | null,
): CloseOut | null {
  const draft = pulledDraft(store, workOrderId);
  if (draft?.state !== "ready" || !draft.proposal) return pulled;
  const order = store.record(TABLE, workOrderId);
  let shown = pulled;
  for (const { command } of queuedCloseOutCommands(store, workOrderId)) {
    if (
      (command?.kind !== "confirm_draft" &&
        command?.kind !== "confirm_draft_for") ||
      JSON.stringify(command.proposal) !== JSON.stringify(draft.proposal)
    )
      continue;
    const lists = closeOutSettingOf(store, draft.site_id).lists;
    const typeLists =
      lists[String(order?.data.work_type) as keyof typeof lists] ??
      lists.corrective;
    const decided = draftConfirmation(
      draft.proposal,
      shown && valuesOf(shown),
      command.edits,
      typeLists,
    );
    if ("problem" in decided) continue;
    const base = shown ?? emptyCloseOut(workOrderId, draft.site_id);
    shown = {
      ...base,
      ...decided.values,
      confirmed_at: base.confirmed_at ?? new Date().toISOString(),
    };
  }
  return shown;
}

export type CloseOutResult =
  | { ok: true; change_id: string }
  | { ok: false; field: CloseOutValueField; problem: CloseOutProblem };

/** Close-out fields Hum refused that nobody has corrected or discarded, oldest first. */
function refusedEdits(store: DeviceStore, workOrderId: string): Change[] {
  return store
    .refusedChanges(CLOSE_OUT_TABLE, workOrderId)
    .map(({ change }) => change)
    .filter(({ op }) => op === "create" || op === "update");
}

/** Why Hum refuses a confirm or a move when only the close-out behind it was wrong. */
const CLOSE_OUT_REFUSALS: readonly string[] = [
  "work_order_closeout_changed",
  "work_order_closeout_incomplete",
  "work_order_closeout_unconfirmed",
];

/**
 * Whether correcting the close-out can answer this refused command: Hum
 * refused it for its close-out, or it is already a correction itself. One
 * kept from before a restore is never sent again: Hum may not hold it.
 */
const correctable = ({ change, detail }: RefusedChange) =>
  change.op === "command" &&
  !change.before_restore &&
  (change.resends !== undefined || CLOSE_OUT_REFUSALS.includes(detail ?? ""));

/**
 * The one refused command that doing `fields` again corrects (#1725): the
 * latest `correctable` one with the same kind and person confirmed for. Any
 * other refusal, of the same kind too, waits for its own Discard.
 */
function correctedBy(
  store: DeviceStore,
  table: string,
  id: string,
  fields: Record<string, Json>,
): string | undefined {
  return store
    .refusedChanges(table, id)
    .findLast(
      (refusal) =>
        correctable(refusal) &&
        sameCommandAgain(table, refusal.change.fields, fields),
    )?.change.change_id;
}

/** Queues a command, as the correction of the refused one it answers if there is one. */
function commandAgain(
  store: DeviceStore,
  table: string,
  id: string,
  fields: Record<string, Json>,
): string {
  const corrects = correctedBy(store, table, id, fields);
  return corrects
    ? store.resendCommand(corrects, fields)
    : store.command(table, id, fields);
}

/**
 * Queues close-out fields typed on the phone: the first save creates the
 * close-out under the work order's id, later ones edit it. A pick is from
 * the work type's list on the site, or Other in words. `known` is what the
 * sheet offered as components, so a save doesn't read every asset again.
 * Fields Hum refused go again with it, checked against the lists as they
 * are now.
 */
export function saveCloseOut(
  store: DeviceStore,
  order: { id: string; site_id: string; work_type: string },
  changes: CloseOutChanges,
  known?: ComponentsKnown,
): CloseOutResult {
  const lists = closeOutSettingOf(store, order.site_id).lists;
  const forType =
    lists[order.work_type as keyof typeof lists] ?? lists.corrective;
  const refused = refusedEdits(store, order.id);
  const shown = store.record(CLOSE_OUT_TABLE, order.id)?.data ?? {};
  const sent = {
    ...Object.fromEntries(
      refused
        .flatMap((change) => Object.keys(change.fields))
        .map((field) => [field, shown[field] ?? null]),
    ),
    ...changes,
  } as CloseOutChanges;
  const components = sent.component
    ? (known ?? componentsKnownOf(store, order))
    : undefined;
  const problem = closeOutChangesProblem(sent, forType, components);
  if (problem) return { ok: false, ...problem };
  const fields = normaliseCloseOutChanges(
    changes,
    forType,
    components,
  ) as Record<string, Json>;
  if (refused.length > 0)
    return {
      ok: true,
      change_id: store.resendRefused(CLOSE_OUT_TABLE, order.id, fields),
    };
  const change_id = store.record(CLOSE_OUT_TABLE, order.id)
    ? store.update(CLOSE_OUT_TABLE, order.id, fields)
    : store.create(CLOSE_OUT_TABLE, order.site_id, fields, undefined, order.id)
        .change_id;
  return { ok: true, change_id };
}

const valuesOf = (c: CloseOut): CloseOutValues => ({
  problem: c.problem,
  cause: c.cause,
  remedy: c.remedy,
  parts_used: c.parts_used,
  note: c.note,
  ...(c.component ? { component: c.component } : {}),
});

/** Hum's close-out changed under the person: nothing was written, and they read it again. */
type CloseOutChanged = { ok: false; problem: "closeout_changed" };

/** The job takes no confirm now, or none for that person: nothing was written. */
type CantConfirm = { ok: false; problem: "cant_confirm" };
const CANT_CONFIRM: CantConfirm = { ok: false, problem: "cant_confirm" };

/**
 * Whether the job takes a confirm as the phone holds it at this moment, asked
 * wherever one is queued: a screen's own copy can be older than the last pull
 * (#1725). Hum refuses one on a Closed or Cancelled job, and one made for
 * somebody who isn't on it (`onTheWork` on the server).
 */
export function takesConfirm(
  store: DeviceStore,
  workOrderId: string,
  confirmFor?: string,
): boolean {
  const siteId = store.record(TABLE, workOrderId)?.site_id;
  if (siteId === undefined) return false;
  const actor = { id: "", name: "", role: null };
  const { orders } = workOrdersOf(store, siteId, actor, []);
  const order = orders.find(({ id }) => id === workOrderId);
  if (!order || isLocked(order.status)) return false;
  if (confirmFor === undefined) return true;
  return (
    order.lead_id === confirmFor ||
    order.assignee_ids.includes(confirmFor) ||
    crewsOf(store, siteId).some(
      ({ id, member_ids }) =>
        id === order.crew_id && member_ids.includes(confirmFor),
    ) ||
    timeSheetOf(store, workOrderId, [], new Date().toISOString()).people.some(
      ({ person_id }) => person_id === confirmFor,
    )
  );
}

/**
 * Whether the close-out still says what this person had on screen
 * (`reviewed`, null for none). A sync can land between reading it and
 * confirming it, and a confirm speaks only for what was read (#1725).
 */
export function closeOutUnchanged(
  store: DeviceStore,
  workOrderId: string,
  reviewed: CloseOut | null,
): boolean {
  const now = closeOutShown(store, workOrderId);
  return seenMatches(
    valuesOf(reviewed ?? emptyCloseOut(workOrderId, "")),
    now && valuesOf(now),
  );
}

export type ConfirmResult =
  | { ok: true; change_id: string }
  | { ok: false; problem: "nothing_to_confirm" }
  | CloseOutChanged
  | CantConfirm
  | { ok: false; field: "note"; problem: ReasonProblem };

function queueConfirm(
  store: DeviceStore,
  workOrderId: string,
  extra: Record<string, Json>,
  reviewed: CloseOut | null,
  confirmFor?: string,
): ConfirmResult {
  if (!takesConfirm(store, workOrderId, confirmFor)) return CANT_CONFIRM;
  if (!closeOutUnchanged(store, workOrderId, reviewed))
    return { ok: false, problem: "closeout_changed" };
  const shown = closeOutShown(store, workOrderId);
  if (!shown) return { ok: false, problem: "nothing_to_confirm" };
  const change_id = commandAgain(store, CLOSE_OUT_TABLE, workOrderId, {
    ...extra,
    seen: valuesOf(shown) as unknown as Json,
  });
  return { ok: true, change_id };
}

/**
 * Queues the technician's confirm of the close-out they `reviewed`. Hum
 * refuses it if the close-out changed there from what they saw.
 */
export function confirmCloseOut(
  store: DeviceStore,
  workOrderId: string,
  reviewed: CloseOut | null,
): ConfirmResult {
  return queueConfirm(store, workOrderId, { kind: "confirm" }, reviewed);
}

/**
 * Queues confirming in place of a technician who can't (Q8). Once they
 * confirmed it themselves there is nothing to confirm for them, and a draft
 * Hum holds for it is confirmed with it, never past it.
 */
export function confirmCloseOutFor(
  store: DeviceStore,
  workOrderId: string,
  input: { for: string; reason: ConfirmReason; note: string | null },
  reviewed: CloseOut | null,
): ConfirmResult | { ok: false; problem: "draft_changed" } {
  const problem = confirmProblem({
    kind: "confirm_for",
    seen: {
      problem: null,
      cause: null,
      remedy: null,
      parts_used: null,
      note: null,
    },
    ...input,
  });
  if (problem) return { ok: false, field: "note", problem };
  if (closeOutShown(store, workOrderId)?.confirmed_at) return CANT_CONFIRM;
  if (closeOutDraftShown(store, workOrderId)?.state === "ready")
    return { ok: false, problem: "draft_changed" };
  const note = input.note?.trim() ? input.note.trim() : null;
  return queueConfirm(
    store,
    workOrderId,
    { kind: "confirm_for", for: input.for, reason: input.reason, note },
    reviewed,
    input.for,
  );
}

export type DraftIdentity = Pick<CloseOutDraft, "source_digest" | "version">;

function sameDraft(draft: CloseOutDraft | null, expected: DraftIdentity) {
  return (
    draft?.source_digest === expected.source_digest &&
    draft.version === expected.version
  );
}

export type DraftCommandResult =
  | { ok: true; change_id: string }
  | { ok: false; problem: "no_draft" | "not_ready" | "draft_changed" }
  | CloseOutChanged
  | CantConfirm
  | ({ ok: false } & DraftConfirmProblem)
  | { ok: false; field: "note"; problem: ReasonProblem };

/**
 * Queues confirming Hum's draft as the phone shows it (#165, AI rule 4):
 * with the person's edits by field (a value of their own, or null to leave
 * Hum's out), checked against the site's lists now. Hum writes only into
 * fields still empty and refuses it if the close-out or the draft changed.
 * So does the phone, from the draft `expected` and the close-out `reviewed`.
 */
export function confirmCloseOutDraft(
  store: DeviceStore,
  order: { id: string; site_id: string; work_type: string },
  edits: DraftEdits,
  standIn?: { for: string; reason: ConfirmReason; note: string | null },
  expected?: DraftIdentity,
  reviewed?: CloseOut | null,
): DraftCommandResult {
  if (!takesConfirm(store, order.id, standIn?.for)) return CANT_CONFIRM;
  const draft = closeOutDraftShown(store, order.id);
  if (expected && !sameDraft(draft, expected))
    return { ok: false, problem: "draft_changed" };
  if (reviewed !== undefined && !closeOutUnchanged(store, order.id, reviewed))
    return { ok: false, problem: "closeout_changed" };
  if (!draft) return { ok: false, problem: "no_draft" };
  if (draft.state !== "ready" || !draft.proposal)
    return { ok: false, problem: "not_ready" };
  const shown = closeOutShown(store, order.id);
  const lists = closeOutSettingOf(store, order.site_id).lists;
  const forType =
    lists[order.work_type as keyof typeof lists] ?? lists.corrective;
  const decided = draftConfirmation(
    draft.proposal,
    shown && valuesOf(shown),
    edits,
    forType,
  );
  if ("problem" in decided) return { ok: false, ...decided };
  const note = standIn?.note?.trim() ? standIn.note.trim() : null;
  if (standIn) {
    const problem = confirmProblem({
      kind: "confirm_for",
      seen: valuesOf(emptyCloseOut(order.id, order.site_id)),
      ...standIn,
    });
    if (problem) return { ok: false, field: "note", problem };
  }
  const normal: DraftEdits = {
    ...Object.fromEntries(
      Object.entries(edits).map(([field, value]) =>
        field === "follow_up" || value === null
          ? [field, value]
          : [
              field,
              normaliseCloseOutChanges({ [field]: value }, forType)[
                field as CloseOutValueField
              ],
            ],
      ),
    ),
    ...(edits.follow_up
      ? { follow_up: { title: edits.follow_up.title.trim() } }
      : {}),
  };
  const change_id = store.command(
    CLOSE_OUT_TABLE,
    order.id,
    {
      kind: standIn ? "confirm_draft_for" : "confirm_draft",
      seen: valuesOf(
        shown ?? emptyCloseOut(order.id, order.site_id),
      ) as unknown as Json,
      proposal: draft.proposal as unknown as Json,
      edits: normal as unknown as Json,
      ...(standIn ? { for: standIn.for, reason: standIn.reason, note } : {}),
    },
    order.site_id,
  );
  return { ok: true, change_id };
}

/** "Dismiss and type instead" (#165): queued; the recording and photos stay. */
export function dismissCloseOutDraft(
  store: DeviceStore,
  workOrderId: string,
  expected?: DraftIdentity,
): DraftCommandResult {
  if (!takesConfirm(store, workOrderId)) return CANT_CONFIRM;
  const draft = closeOutDraftShown(store, workOrderId);
  if (expected && !sameDraft(draft, expected))
    return { ok: false, problem: "draft_changed" };
  if (!draft) return { ok: false, problem: "no_draft" };
  if (draft.state === "dismissed" || draft.state === "confirmed")
    return { ok: false, problem: "not_ready" };
  return {
    ok: true,
    change_id: store.command(
      CLOSE_OUT_TABLE,
      workOrderId,
      { kind: "dismiss_draft" },
      draft.site_id,
    ),
  };
}

/**
 * What the work order still needs before Complete, as the phone shows it:
 * required fields, the time people logged, a confirm, a result on every
 * required checklist step, queued ones included (WO rule 22), and a
 * checklist when the work type requires one and no PM made the work order
 * (#400, WO rule 11). A queued confirm counts while the close-out is still
 * what it saw. An AI draft drafting or ready, queued decisions included,
 * holds Close (#165). Steps come with the site's pull, so before it (or
 * while the site downloads again) the phone can't tell no checklist from
 * one it hasn't got: it holds nothing for that and Hum judges.
 */
export function closeOutStateOf(
  store: DeviceStore,
  order: { id: string; site_id: string; work_type: string },
  holds: readonly WorkOrderHold[],
  now: string,
): CloseOutState {
  const shown = closeOutShown(store, order.id);
  const draft = closeOutDraftShown(store, order.id);
  const checklist = checklistOf(store, order);
  const editSeq = pendingCloseOutEditSeq(store, order.id);
  const queued =
    shown !== null &&
    store.outbox().some((entry) => {
      if (
        entry.change.table !== CLOSE_OUT_TABLE ||
        entry.change.record_id !== order.id ||
        entry.change.op !== "command"
      )
        return false;
      if (entry.state === "sent" && !entry.awaitingCopy) return false;
      if (entry.seq <= editSeq) return false;
      const command = parseCloseOutCommand(entry.change.fields);
      return (
        (command?.kind === "confirm" || command?.kind === "confirm_for") &&
        seenMatches(command.seen, valuesOf(shown))
      );
    });
  return closeOutMissing({
    closeOut:
      shown && queued && shown.confirmed_at === null
        ? { ...shown, confirmed_at: now }
        : shown,
    rule: closeOutRuleFor(
      closeOutSettingOf(store, order.site_id),
      order.work_type,
    ),
    workedMs: timeSheetOf(store, order.id, holds, now).worked_ms,
    checklist: checklist.known ? checklistGate(checklist.state) : null,
    fromPm: madeFromPm(store.record("work_order", order.id)?.data ?? {}),
    draftPending: draftPendingFor({
      drafting: store.closeOutDrafting(order.site_id),
      recording: hasLiveRecording(store, order.id),
      draft,
    }),
    draftState: draft?.state ?? null,
    catalogueParts: hasCatalogueParts(store, order.site_id, order.id),
  });
}

/**
 * A recording on the work order that will reach Hum (#165): queued or
 * synced, not deleted, purged or marked Missing.
 */
function hasLiveRecording(store: DeviceStore, workOrderId: string): boolean {
  return store
    .records("media")
    .some(
      (r) =>
        r.data.work_order_id === workOrderId &&
        r.data.kind === "recording" &&
        !r.data.deleted_at &&
        !r.data.purged_at &&
        !r.data.missing_at,
    );
}

/**
 * A work order's status as its screens show it, read again: Hum's last copy
 * with this phone's unsent moves, holds and resumes on it (`workOrdersOf`). A
 * screen's own copy can be older than the last pull. Null once an undone
 * import took the work order out.
 */
function statusNow(
  store: DeviceStore,
  order: { id: string; site_id: string; status: string },
): WorkOrderStatus | null {
  if (workOrderRemoved(store, order.id)) return null;
  // Who asks and the assets shape names and priority, never the status.
  const actor = { id: "", name: "", role: null };
  const shown = workOrdersOf(store, order.site_id, actor, []).orders;
  return (shown.find((o) => o.id === order.id)?.status ??
    order.status) as WorkOrderStatus;
}

/** Whether a job at this status can be completed, whatever Hum refused before (#1725). */
const mayComplete = (status: WorkOrderStatus | null) =>
  status !== null && nextStatus(status, "complete")?.to === "complete";

/**
 * A move with the close-out checked first: Complete and Close are queued
 * only once the close-out is ready (WO rule 11); other moves go as
 * `moveWorkOrder`.
 */
export function moveWithCloseOut(
  store: DeviceStore,
  order: { id: string; site_id: string; work_type: string },
  move: WorkOrderMove,
  holds: readonly WorkOrderHold[],
  now: string,
): MoveResult | { ok: false; closeout: CloseOutState } {
  const to = nextStatus(move.from, move.kind)?.to;
  if (to === "complete" || to === "closed") {
    const closeout = closeOutStateOf(store, order, holds, now);
    // While an AI draft is pending (#165), Complete goes; Close waits.
    if (!(to === "complete" ? closeout.complete.ready : closeout.ready))
      return { ok: false, closeout };
  }
  return moveWorkOrder(store, order.id, move, null, commandAgain);
}

/**
 * Whether the phone holds the site's lists: its setting row, or a pull of
 * the site (a site with no row uses WO rule 11's). False only before the
 * site's first page lands (P6, P7).
 */
export function closeOutListsKnown(
  store: DeviceStore,
  siteId: string,
): boolean {
  return (
    store
      .records("site_closeout_setting")
      .some((r) => r.site_id === siteId && !r.data.deleted_at) ||
    siteId in store.cursors()
  );
}

/**
 * A close-out edit or confirm that reached Hum after Close or Cancel (WO
 * rule 18): its late receipt on this phone, or the open review entry pulled
 * since. It waits in the supervisor review queue, never the Conflict Inbox.
 */
export function lateCloseOutShown(
  store: DeviceStore,
  workOrderId: string,
): boolean {
  return (
    store
      .outbox()
      .some(
        (e) =>
          e.change.table === CLOSE_OUT_TABLE &&
          e.change.record_id === workOrderId &&
          e.receipt?.outcome === "late",
      ) ||
    store
      .records("sync_conflict")
      .some(
        (r) =>
          r.data.route === "review_queue" &&
          r.data.status === "open" &&
          r.data.table_name === CLOSE_OUT_TABLE &&
          r.data.record_id === workOrderId,
      )
  );
}

export type CompleteResult =
  | MoveResult
  | { ok: false; closeout: CloseOutState }
  | { ok: false; problem: "nothing_to_confirm" }
  | CloseOutChanged
  | CantConfirm
  /** The job's status changed since, so nothing was moved. */
  | { ok: false; moved: true };

/**
 * Complete from the close-out sheet, with or without signal: saves what the
 * person typed, stops while a required field is empty (saved, so nothing
 * typed is lost), confirms it as theirs (the technician typing it confirms
 * it) and queues the move to Complete. `reviewed` is the close-out they had
 * on screen, before `changes`: once it says something else, nothing goes.
 */
export function completeWithCloseOut(
  store: DeviceStore,
  order: { id: string; site_id: string; work_type: string; status: string },
  reviewed: CloseOut | null,
  changes: CloseOutChanges,
  holds: readonly WorkOrderHold[],
  now: string,
  known?: ComponentsKnown,
): CompleteResult | CloseOutResult {
  if (!takesConfirm(store, order.id)) return CANT_CONFIRM;
  if (!closeOutUnchanged(store, order.id, reviewed))
    return { ok: false, problem: "closeout_changed" };
  if (
    Object.keys(changes).length > 0 ||
    refusedEdits(store, order.id).length > 0
  ) {
    const saved = saveCloseOut(store, order, changes, known);
    if (!saved.ok) return saved;
  }
  const status = statusNow(store, order);
  if (status === null || !mayComplete(status))
    return { ok: false, moved: true };
  const state = closeOutStateOf(store, order, holds, now);
  if (state.complete.missing.length > 0) return { ok: false, closeout: state };
  // The technician typing it confirms it once every field is there; with
  // fields still empty, an AI draft on its way fills them (#165) and the
  // confirm waits for it.
  if (state.complete.unconfirmed && state.missing.length === 0) {
    // Theirs now: what they reviewed, with what they typed on it.
    const confirmed = confirmCloseOut(
      store,
      order.id,
      closeOutShown(store, order.id),
    );
    if (!confirmed.ok) return { ok: false, problem: "nothing_to_confirm" };
  }
  return moveWithCloseOut(
    store,
    order,
    { kind: "complete", from: status },
    holds,
    now,
  );
}

/**
 * Confirm or Done on a completed job: saves what the person typed and, when
 * that leaves the close-out unconfirmed with every field there, confirms it
 * as theirs. `reviewed` as in `completeWithCloseOut`.
 */
export function confirmWithCloseOut(
  store: DeviceStore,
  order: { id: string; site_id: string; work_type: string },
  reviewed: CloseOut | null,
  changes: CloseOutChanges,
  holds: readonly WorkOrderHold[],
  now: string,
  known?: ComponentsKnown,
):
  | { ok: true }
  | { ok: false; closeout: CloseOutState }
  | Exclude<CloseOutResult | ConfirmResult, { ok: true }> {
  if (!takesConfirm(store, order.id)) return CANT_CONFIRM;
  if (!closeOutUnchanged(store, order.id, reviewed))
    return { ok: false, problem: "closeout_changed" };
  if (Object.keys(changes).length > 0) {
    const saved = saveCloseOut(store, order, changes, known);
    if (!saved.ok) return saved;
  }
  const state = closeOutStateOf(store, order, holds, now);
  if (state.draftOpen || !state.unconfirmed) return { ok: true };
  if (state.missing.length > 0) return { ok: false, closeout: state };
  return confirmCloseOut(store, order.id, closeOutShown(store, order.id));
}

/**
 * Correct and resend for a failed component Hum refused (#1725): the
 * close-out goes again whole with another component, or none. The person had
 * confirmed and completed it, so those go again with it when Hum refused
 * them too. A confirm made for someone else is theirs to make again.
 *
 * A refused Complete says nothing about the job now. Once it's complete, or
 * anywhere else Complete doesn't fit, only the close-out goes, with its
 * confirm while Hum's copy has none; the refused Complete waits for its own
 * Discard. The same goes while Hum's close-out holds something they haven't
 * seen (`holdsUnseen`). `promised` is what the screen said would happen: when
 * that no longer holds, nothing goes and the person decides again.
 */
export function correctCloseOut(
  store: DeviceStore,
  order: { id: string; site_id: string; work_type: string; status: string },
  component: FailedComponent | null,
  holds: readonly WorkOrderHold[],
  now: string,
  known?: ComponentsKnown,
  promised?: boolean,
): CompleteResult | CloseOutResult {
  const again = refusedWithCloseOut(store, order);
  const completes = again === "complete";
  const status = statusNow(store, order);
  if (
    status === null ||
    isLocked(status) ||
    (promised !== undefined && promised !== completes)
  )
    return { ok: false, moved: true };
  const confirmed = Boolean(
    store.record(CLOSE_OUT_TABLE, order.id)?.data.confirmed_at,
  );
  const saved = saveCloseOut(store, order, { component }, known);
  if (!saved.ok || !again || again === "review") return saved;
  if (again === "confirm") {
    if (!confirmed || mayComplete(status))
      confirmCloseOut(store, order.id, closeOutShown(store, order.id));
    return saved;
  }
  // `refusedWithCloseOut` found nothing in it they haven't seen.
  const completed = completeWithCloseOut(
    store,
    order,
    closeOutShown(store, order.id),
    {},
    holds,
    now,
    known,
  );
  // Work moved on since keeps its refusal; the corrected fields still go.
  return completed.ok ? completed : saved;
}

/**
 * Whether Hum's close-out, once the refused fields go again, would hold
 * anything this person hasn't seen: a value someone else filled that theirs
 * clashes with (`closeOutEdit` on the server keeps Hum's), or one in a field
 * they left alone. What they saw is what their refused confirm says, and what
 * they typed. A confirm never speaks for the rest.
 */
function holdsUnseen(store: DeviceStore, workOrderId: string): boolean {
  const shown = closeOutShown(store, workOrderId);
  if (!shown) return false;
  const hum = store
    .confirmedRecords(CLOSE_OUT_TABLE)
    .find(({ id }) => id === workOrderId);
  const confirmed = store
    .refusedChanges(CLOSE_OUT_TABLE, workOrderId)
    .findLast(({ change }) => change.fields.kind === "confirm");
  const none = valuesOf(emptyCloseOut(workOrderId, shown.site_id));
  const confirm = parseCloseOutCommand(confirmed?.change.fields);
  const seen: CloseOutValues = {
    ...none,
    ...(confirm?.kind === "confirm" ? confirm.seen : null),
  };
  const will = valuesOf(shown);
  for (const change of refusedEdits(store, workOrderId))
    for (const field of Object.keys(change.fields)) {
      const typed = { [field]: shown[field as CloseOutValueField] ?? null };
      Object.assign(seen, typed);
      const filled = hum?.data[field] ?? null;
      const newer =
        change.op === "create" || change.before_restore
          ? filled !== null
          : (hum?.field_versions[field] ?? 0) > (change.base[field] ?? 0);
      if (newer) Object.assign(will, { [field]: filled });
    }
  return !seenMatches(seen, will);
}

/**
 * What goes again with the close-out's fields: the confirm Hum refused with
 * them, or completing the job while it can still be completed. `review` when
 * the job could be, but Hum's close-out would hold something this person
 * hasn't seen: they read it on the work order and complete it there. Only a
 * refusal the correction answers counts (`correctable`), so none it promised
 * to settle is left behind.
 */
export function refusedWithCloseOut(
  store: DeviceStore,
  order: { id: string; site_id: string; status: string },
): "confirm" | "complete" | "review" | null {
  const refused = (table: string, kind: string) =>
    store
      .refusedChanges(table, order.id)
      .filter(({ change }) => change.fields.kind === kind);
  if (refused(CLOSE_OUT_TABLE, "confirm_for").length > 0) return null;
  if (
    refused(TABLE, "complete").some(correctable) &&
    mayComplete(statusNow(store, order))
  )
    return holdsUnseen(store, order.id) ? "review" : "complete";
  return refused(CLOSE_OUT_TABLE, "confirm").some(correctable) &&
    !holdsUnseen(store, order.id)
    ? "confirm"
    : null;
}

/** Part names typed earlier at the site as the phone has them (Q11). */
export function partSuggestionsOf(
  store: DeviceStore,
  siteId: string,
  typed: string,
): string[] {
  return partSuggestions(
    store
      .records(CLOSE_OUT_TABLE)
      .filter((r) => r.site_id === siteId && !r.data.deleted_at)
      .map((r) => closeOutOf({ ...r.data, id: r.id, site_id: r.site_id }))
      .filter((c): c is CloseOut => c !== null),
    typed,
  );
}
