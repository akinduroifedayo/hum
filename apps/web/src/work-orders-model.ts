import {
  type Action,
  allowedMoves,
  type CriticalityAnswers,
  type CriticalityLevel,
  currentSite,
  draftFields,
  draftOverride,
  draftProblems,
  finishBy,
  isLocked,
  type MediaKind,
  mayHere,
  type Priority,
  type PrioritySetting,
  priorityLevel,
  priorityOf,
  priorityRuleText,
  type ReadinessCheckName,
  type Session,
  searchWorkOrders,
  siteClock,
  siteDayTime,
  type TargetFinish,
  targetText,
  type WorkOrder,
  type WorkOrderDetail,
  type WorkOrderDraft,
  type WorkOrderMoveKind,
  type WorkOrderStatus,
  type WorkOrdersView,
  workOrderLists,
} from "@hum/session";
import { mediaCopy } from "./media-copy.ts";
import { readinessCopy } from "./readiness-copy.ts";
import type { CreateWorkOrder, WorkOrdersFailure } from "./work-orders-api.ts";
import { workOrdersCopy as words } from "./work-orders-copy.ts";

export type WorkOrderView = "open" | "closed";

/** The page for a role that can't read work orders (a Requester): a plain note, and no request for the list. */
export function noReadOf(
  session: Session,
): { title: string; body: string } | null {
  if (mayHere(session, "readSiteRecords")) return null;
  return {
    title: words.noReadTitle,
    body: words.noReadBody(currentSite(session).name),
  };
}

/** A view's rows by search and the chosen priorities (none chosen shows every priority). */
export function queueOf<W extends WorkOrder>(
  orders: readonly W[],
  view: WorkOrderView,
  query: string,
  chosen: readonly Priority[] = [],
): {
  rows: W[];
  total: number;
  open: number;
  closed: number;
  byPriority: Record<Priority, number>;
} {
  const lists = workOrderLists(orders);
  const all = view === "open" ? lists.open : lists.closed;
  const byPriority: Record<Priority, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const w of all) byPriority[w.priority]++;
  return {
    rows: searchWorkOrders(all, query).filter(
      (w) => chosen.length === 0 || chosen.includes(w.priority),
    ),
    total: all.length,
    open: lists.open.length,
    closed: lists.closed.length,
    byPriority,
  };
}

/** `Priority`, or `Priority: 1, 2` naming the chosen levels in order. */
export function priorityChipText(chosen: readonly Priority[]): string {
  return chosen.length === 0
    ? words.priorityChip
    : words.priorityChipOn([...chosen].sort().join(", "));
}

export function togglePriority(
  chosen: readonly Priority[],
  p: Priority,
): Priority[] {
  return chosen.includes(p)
    ? chosen.filter((c) => c !== p)
    : [...chosen, p].sort();
}

/** `Priority 3 · Finish by Fri 4 Dec, 10:52`: the header's two values. */
export function priorityHeader(
  order: Pick<WorkOrder, "priority" | "finish_by">,
  timeZone: string,
): { chip: string; finish: string } {
  return {
    chip: words.priority(order.priority),
    finish: words.finishBy(siteDayTime(order.finish_by, timeZone)),
  };
}

export interface PriorityCard {
  priority: Priority;
  within: string;
  /** `Crit A with Normal urgency gives Priority 2.`; the change dialog has none. */
  rule: string | null;
}

export function priorityCard(
  priority: Priority,
  targets: TargetFinish,
  rule: string | null = null,
): PriorityCard {
  return {
    priority,
    within: words.finishWithin(targetText(targets[priority])),
    rule,
  };
}

/**
 * The priority Hum gives a new work order (WO rule 6) and its card, once the
 * place and urgency are chosen: a location, or an unscored asset, is Crit C.
 */
export function newPriority(
  form: WorkOrderForm,
  assets: readonly { id: string; criticality: CriticalityAnswers | null }[],
  setting: PrioritySetting,
): { given: Priority; card: PriorityCard } | null {
  if (form.urgency === null) return null;
  let level: CriticalityLevel;
  if (form.on === "asset") {
    const asset = assets.find((a) => a.id === form.asset_id);
    if (!asset) return null;
    level = priorityLevel(asset.criticality);
  } else {
    if (!form.location_id) return null;
    level = "C";
  }
  const given = priorityOf(setting.priority_table, level, form.urgency);
  return {
    given,
    card: priorityCard(
      form.priority ?? given,
      setting.targets,
      priorityRuleText(level, form.urgency, given),
    ),
  };
}

/**
 * The override line once a different level is picked: `Priority changed from
 * 2 to 3`, and `Use Priority N` (Hum's own level) unless that is the pick.
 */
export function overrideOf(
  from: Priority,
  picked: Priority,
  given: Priority | null,
): { heading: string; useGiven: Priority | null } | null {
  if (picked === from) return null;
  return {
    heading: words.priorityChanged(from, picked),
    useGiven: given === null || given === picked ? null : given,
  };
}

/** The priority Hum gave on create, which a Planner's override never moves. */
export function humPriority(detail: WorkOrderDetail): Priority | null {
  const created = detail.events.find((e) => e.kind === "created");
  if (created?.to_priority) return created.to_priority;
  return detail.work_order.priority_overridden
    ? null
    : detail.work_order.priority;
}

/** The new target a pick gives, counted from the same start (WO rule 6). */
export function finishLine(
  order: Pick<WorkOrder, "target_from">,
  targets: TargetFinish,
  picked: Priority,
  timeZone: string,
  now: Date,
): { text: string; past: boolean } {
  const at = finishBy(order.target_from, targets, picked);
  return {
    text: words.finishLine(
      siteDayTime(at, timeZone),
      targetText(targets[picked]),
    ),
    past: new Date(at) < now,
  };
}

/** A Planner may change the priority of open work only. */
export function mayChangePriority(
  order: WorkOrder,
  may: (action: Action) => boolean,
): boolean {
  return !isLocked(order.status) && may("overridePriority");
}

/** `Hum gave Priority 2`, muted under a `Priority changed` Activity entry. */
export function activityNote(
  action: string,
  given: Priority | null,
): string | null {
  return action === "Priority changed" && given !== null
    ? words.humGave(given)
    : null;
}

export type StatusTone = "outline" | "cobalt" | "amber" | "check" | "lock";

export function statusTone(status: WorkOrderStatus): StatusTone {
  switch (status) {
    case "in_progress":
      return "cobalt";
    case "on_hold":
      return "amber";
    case "complete":
      return "check";
    case "cancelled":
      return "lock";
    default:
      return "outline";
  }
}

export function clockTime(
  iso: string,
  timeZone: string,
  seconds = false,
): string {
  if (!seconds) return siteClock(iso, timeZone);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

export interface MoveOption {
  kind: WorkOrderMoveKind;
  to: WorkOrderStatus;
  asks: boolean;
  label: string;
  effect: string;
  /** Close while a photo or recording is uploading (WO rule 20). */
  disabled: boolean;
}

const ASKS: ReadonlySet<WorkOrderMoveKind> = new Set([
  "close",
  "back",
  "cancel",
  "reopen",
]);

export function moveOptions(
  status: WorkOrderStatus,
  may: (action: Action) => boolean,
  closeWaits = false,
): MoveOption[] {
  return allowedMoves(status, may)
    .filter((m) => m.kind !== "reopen")
    .map((m) => ({
      kind: m.kind,
      to: m.to,
      asks: ASKS.has(m.kind),
      label:
        m.kind === "back"
          ? words.backTo(m.to)
          : m.kind === "cancel"
            ? words.cancelWorkOrderAction
            : (statusLabel(m.to) ?? m.to),
      effect:
        m.kind === "close" && closeWaits
          ? mediaCopy.closeWaits
          : m.kind === "back"
            ? words.requiresReason
            : m.kind === "cancel"
              ? words.cancelEffect
              : (words.forward[m.to] ?? ""),
      disabled: m.kind === "close" && closeWaits,
    }));
}

export function mayReopen(
  status: WorkOrderStatus,
  may: (action: Action) => boolean,
): boolean {
  return allowedMoves(status, may).some((m) => m.kind === "reopen");
}

function statusLabel(status: WorkOrderStatus): string | undefined {
  return {
    requested: "Requested",
    approved: "Approved",
    planned: "Planned",
    scheduled: "Scheduled",
    in_progress: "In progress",
    on_hold: "On hold",
    complete: "Complete",
    closed: "Closed",
    cancelled: "Cancelled",
  }[status];
}

export type WorkOrderDialog =
  | { kind: "new" }
  | { kind: "start"; id: string }
  | { kind: "readinessChoose"; id: string }
  | { kind: "readinessSetBack"; id: string; check: ReadinessCheckName }
  | { kind: "edit"; id: string }
  | { kind: "priority"; id: string }
  | { kind: "deleteRecording"; id: string; media: string }
  | { kind: "markMissing"; id: string; media: string; mediaKind: MediaKind }
  | {
      kind: "back" | "cancel" | "close" | "reopen";
      id: string;
      from: WorkOrderStatus;
      to: WorkOrderStatus;
    };

export type DetailState =
  | { kind: "loading" }
  | { kind: "loaded"; detail: WorkOrderDetail; at: string }
  | {
      kind: "stale";
      detail: WorkOrderDetail;
      at: string;
      failure: WorkOrdersFailure;
    }
  | { kind: "failed"; failure: WorkOrdersFailure; tried: string };

export function detailAfter(
  was: DetailState | undefined,
  result:
    | { ok: true; value: WorkOrderDetail }
    | { ok: false; error: WorkOrdersFailure },
  now: string,
): DetailState {
  if (result.ok) return { kind: "loaded", detail: result.value, at: now };
  if (result.error.error === "not_found")
    return { kind: "failed", failure: result.error, tried: now };
  if (was?.kind === "loaded" || was?.kind === "stale")
    return {
      kind: "stale",
      detail: was.detail,
      at: was.at,
      failure: result.error,
    };
  return { kind: "failed", failure: result.error, tried: now };
}

export function shownDetail(
  state: DetailState | undefined,
  row: WorkOrder | undefined,
): WorkOrderDetail | null {
  if (state?.kind === "loaded" || state?.kind === "stale") return state.detail;
  return row ? { work_order: row, events: [], media: [] } : null;
}

export function withOrder(
  view: WorkOrdersView,
  order: WorkOrder,
): WorkOrdersView {
  const others = view.work_orders.filter((w) => w.id !== order.id);
  return { ...view, work_orders: [order, ...others] };
}

export function refusalText(
  failure: WorkOrdersFailure,
  code: string,
  statusNow: WorkOrderStatus | null,
): string {
  switch (failure.error) {
    case "no_connection":
      return words.noConnectionNote;
    case "server_error":
      return words.serverErrorNote;
    case "work_order_status_changed":
      return statusNow
        ? words.refused.work_order_status_changed(code, statusNow)
        : words.refused.other;
    case "work_order_priority_changed":
      return words.refused.work_order_priority_changed(code);
    case "work_order_locked":
      return words.refused.work_order_locked(code);
    case "work_order_media_uploading":
      return words.refused.work_order_media_uploading;
    case "work_order_permit_not_met":
    case "work_order_readiness_not_applicable":
    case "work_order_readiness_choice_status":
      return readinessCopy.refused[failure.error](code);
    case "work_order_readiness_role_refused":
    case "work_order_readiness_needs_person":
      return words.refused.role_refused;
    case "role_refused":
      return words.refused.role_refused;
    case "work_order_sub_type_invalid":
      return words.refused.sub_type;
    case "work_order_asset_missing":
    case "work_order_asset_retired":
      return words.refused.asset;
    case "work_order_location_missing":
      return words.refused.location;
    case "invalid":
      return failure.field === "reason"
        ? failure.problem === "too_long"
          ? words.reasonLong
          : words.reasonBlank
        : failure.field === "note"
          ? readinessCopy.noteLong
          : failure.field === "title"
            ? failure.problem === "too_long"
              ? words.titleLong
              : words.titleBlank
            : failure.field === "estimated_hours"
              ? words.hoursProblem
              : words.problemLong;
    default:
      return words.refused.other;
  }
}

export function refusalReloads(failure: WorkOrdersFailure): boolean {
  return (
    failure.error === "work_order_status_changed" ||
    failure.error === "work_order_priority_changed" ||
    failure.error === "work_order_locked" ||
    failure.error === "work_order_media_uploading" ||
    failure.error === "work_order_permit_not_met" ||
    failure.error === "work_order_readiness_not_applicable" ||
    failure.error === "work_order_readiness_choice_status" ||
    failure.error === "role_refused" ||
    failure.error === "not_found"
  );
}

export function reasonError(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed === "") return words.reasonBlank;
  return [...trimmed].length > 500 ? words.reasonLong : null;
}

export type WorkOrderForm = WorkOrderDraft;

export type FormProblems = Partial<
  Record<
    "place" | "urgency" | "reason" | "title" | "hours" | "description",
    string
  >
>;

export function formProblems(
  form: WorkOrderForm,
  editing: boolean,
  given: Priority | null = null,
): FormProblems {
  const found = draftProblems(form, editing, given);
  const problems: FormProblems = {};
  if (found.place)
    problems.place = form.on === "asset" ? words.pickAsset : words.pickLocation;
  if (found.urgency) problems.urgency = words.urgencyMissing;
  if (found.priority_reason)
    problems.reason =
      found.priority_reason === "too_long"
        ? words.reasonLong
        : words.reasonBlank;
  if (found.hours) problems.hours = words.hoursProblem;
  if (found.title)
    problems.title =
      found.title === "blank" ? words.titleBlank : words.titleLong;
  if (found.description) problems.description = words.problemLong;
  return problems;
}

/** The create body; call it only once `formProblems` is empty (urgency chosen). */
export function createInput(
  form: WorkOrderForm,
  id: string,
  given: Priority | null,
): CreateWorkOrder {
  if (form.urgency === null) throw new Error("a new work order needs urgency");
  const override = draftOverride(form, given);
  return {
    id,
    asset_id: form.on === "asset" ? form.asset_id : null,
    location_id: form.on === "location" ? form.location_id : null,
    ...draftFields(form),
    urgency: form.urgency,
    ...(override ? { override } : {}),
  };
}

export function codeOf(order: Pick<WorkOrder, "code">): string {
  return order.code ?? words.codeOnUpload;
}

export function mayEdit(
  order: WorkOrder,
  may: (action: Action) => boolean,
): boolean {
  return !isLocked(order.status) && may("editWorkOrders");
}
