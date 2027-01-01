import { t } from "@hum/i18n/web";
import {
  type Action,
  type AskDraft,
  allowedMoves,
  byScheduledDay,
  type ChecklistFollowUp,
  type CriticalityAnswers,
  type CriticalityLevel,
  currentSite,
  dayAndShift,
  dayLabel,
  draftFields,
  draftOverride,
  draftProblems,
  estimatedCostText,
  finishBy,
  hasUnmetChecks,
  hoursText,
  isAssignedTo,
  isLocked,
  isShiftWorkingOn,
  labourCopy,
  labourEstimateText,
  type MediaKind,
  mayHere,
  mayMarkCheckOn,
  mayWorkOn,
  moveFrom,
  moveNeedsDayAndShift,
  NEEDS_DAY_AND_SHIFT,
  namesOf,
  needsDayAndShift,
  type PlanChanges,
  type Priority,
  type PrioritySetting,
  planChanges,
  planOf,
  planProblem,
  priorityLevel,
  priorityOf,
  priorityRuleText,
  type ReadinessCheckName,
  type Role,
  rotationSummary,
  type Session,
  type SiteCrew,
  type SitePerson,
  type SiteShift,
  searchWorkOrders,
  shiftHoursLabel,
  shiftsWorkingOn,
  shiftTimeLine,
  siteClock,
  siteDayTime,
  siteWorkers,
  type TargetFinish,
  targetText,
  validEstimatedCost,
  type WorkOrder,
  type WorkOrderDetail,
  type WorkOrderDraft,
  type WorkOrderMove,
  type WorkOrderMoveKind,
  type WorkOrderPlan,
  type WorkOrderStatus,
  type WorkOrdersView,
  type WorkType,
  withKnownApproval,
  workingRunsAround,
  workOrderLists,
  workOrderStatuses,
  workTypeLabels,
} from "@hum/session";
import { closeOutCopy } from "./close-out-copy.ts";
import { closeOutRefusal, partProblemText } from "./close-out-model.ts";
import { mediaCopy } from "./media-copy.ts";
import { readinessCopy } from "./readiness-copy.ts";
import { isLate } from "./work-orders/queue-groups.ts";
import type { CreateWorkOrder, WorkOrdersFailure } from "./work-orders-api.ts";
import { workOrdersCopy as words } from "./work-orders-copy.ts";

export type WorkOrderView = "open" | "closed";

/** The page for a role that can't read work orders (a Requester): what's missing, who can help, and no request for the list. */
export function noReadOf(
  session: Session,
): { title: string; body: string } | null {
  if (mayHere(session, "readSiteRecords")) return null;
  return {
    title: words.noReadBody(currentSite(session).name),
    body: t("web.pms.listAccessBody"),
  };
}

/**
 * The work order list with no rows (DESIGN.md Quiet and empty states, #822).
 * A search or filter that matches nothing is text only with its reset. The
 * open view with nothing filtered is all done, the flat quiet line; the
 * closed view with nothing in it is the first-use empty.
 */
export type WorkOrdersEmpty =
  | { kind: "search"; reset: "clearSearch" }
  | { kind: "filtered"; reset: "clearFilters" }
  | { kind: "allDone" }
  | { kind: "closed" };

export function workOrdersEmptyOf({
  query,
  chosen,
  filtered,
  view,
}: {
  query: string;
  chosen: readonly Priority[];
  filtered?: boolean;
  view: WorkOrderView;
}): WorkOrdersEmpty {
  if (filtered || chosen.length > 0)
    return { kind: "filtered", reset: "clearFilters" };
  if (query.trim() !== "") return { kind: "search", reset: "clearSearch" };
  return view === "open" ? { kind: "allDone" } : { kind: "closed" };
}

export type OrderColumn =
  | "id"
  | "workOrder"
  | "status"
  | "priority"
  | "dayAndShift";
export const optionalOrderColumns = [
  "id",
  "priority",
  "type",
  "dayAndShift",
  "lead",
] as const;
export type OptionalOrderColumn = (typeof optionalOrderColumns)[number];
export const orderGroups = [
  "lead",
  "dayAndShift",
  "priority",
  "status",
] as const;
export type OrderGroup = (typeof orderGroups)[number];

export interface OrderDisplay {
  hidden: OptionalOrderColumn[];
  group: OrderGroup | null;
  folded: string[];
}

export const defaultOrderDisplay: OrderDisplay = {
  hidden: [],
  group: null,
  folded: [],
};

export function toggleOrderColumn(
  display: OrderDisplay,
  column: OptionalOrderColumn,
): OrderDisplay {
  const { hidden } = display;
  return {
    ...display,
    hidden: hidden.includes(column)
      ? hidden.filter((value) => value !== column)
      : [...hidden, column],
  };
}

export function toggleOrderGroup(
  display: OrderDisplay,
  id: string,
): OrderDisplay {
  const { folded } = display;
  return {
    ...display,
    folded: folded.includes(id)
      ? folded.filter((value) => value !== id)
      : [...folded, id],
  };
}

/** Group by the identities of the actual people and shifts, even if their labels match. */
export function orderGroupValue(order: WorkOrder, group: OrderGroup) {
  switch (group) {
    case "lead":
      return order.lead_id;
    case "dayAndShift":
      return JSON.stringify([order.scheduled_day, order.scheduled_shift_id]);
    case "priority":
      return order.priority;
    case "status":
      return order.status;
  }
}

export type OrderSort = { column: OrderColumn; descending: boolean };
export type QueueFilters = {
  mine: boolean;
  statuses: WorkOrderStatus[];
  notReady: boolean;
  unplanned: boolean;
  sort: OrderSort | null;
  /** Past its finish time, by the rule the late mark uses. */
  late?: boolean;
  /** What a report's filters narrowed the list to. */
  carried?: readonly CarriedRecord[];
};
/** A record a report's own filter named: an asset, a location with everything in it, or a person. */
export interface CarriedRecord {
  field: "asset" | "location" | "assignee";
  id: string;
  /** Its field and name, as one part of the search box: `Asset: Pump 4`. */
  text: string;
}

export const initialQueue: QueueFilters = {
  mine: false,
  statuses: [],
  notReady: false,
  unplanned: false,
  sort: null,
};

/** The statuses a person picks. They replace `Late`, which the same label shows. */
export const withStatuses = (
  filters: QueueFilters,
  statuses: readonly WorkOrderStatus[],
): QueueFilters => ({ ...filters, statuses: [...statuses], late: false });

/** Between two parts of the box, and never inside one: see `boxPart`. */
const CARRIED_BETWEEN = " · ";
const NO_BREAK = "\u00a0";
/**
 * A carried record as its part of the box. A name can hold a dot of its own, so
 * the spaces around one there don't break, which looks the same.
 */
const boxPart = ({ text }: CarriedRecord) =>
  text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/ (?=·)|(?<=·) /g, NO_BREAK);
/** What a report carried in, as the search box shows it. */
export const carriedText = (carried: readonly CarriedRecord[]) =>
  carried.map(boxPart).join(CARRIED_BETWEEN);

/**
 * The carried records still in the search box, and the words left to search
 * for. A part says its field, so two records of one name stay apart, and only a
 * whole part counts, so no name is taken for another. Rows match by its id.
 * Taken out of the box, a record no longer narrows the list. The person's own
 * words stay as they are, to the character.
 */
export function carriedIn(
  query: string,
  carried: readonly CarriedRecord[],
): { records: CarriedRecord[]; words: string } {
  const left = new Map(carried.map((record) => [boxPart(record), record]));
  const found = new Set<CarriedRecord>();
  // No name holds a dot between ordinary spaces, so each of these is a boundary.
  const segments = query.split(/(?<=^| )·(?= |$)/).map((text) => {
    const part = text.trim();
    const record = left.get(part);
    if (!record) return text;
    left.delete(part);
    found.add(record);
    return null;
  });
  // What is left of a half-deleted part gets back the spaces its name has.
  const cut = [...left.keys()];
  const typed = segments.map((text) =>
    text !== null && cut.some((part) => part.includes(text.trim()))
      ? text.replace(/\u00a0(?=·)|(?<=·)\u00a0/g, " ")
      : text,
  );
  if (found.size === 0) return { records: [], words: typed.join("·") };
  // The words between two records are one run, without the dots around it.
  const runs: string[][] = [[]];
  for (const text of typed)
    if (text === null) runs.push([]);
    else runs.at(-1)?.push(text);
  const isWord = (text: string) => text.trim() !== "";
  return {
    records: carried.filter((record) => found.has(record)),
    words: runs
      .filter((run) => run.some(isWord))
      .map((run) =>
        run
          .slice(run.findIndex(isWord), run.findLastIndex(isWord) + 1)
          .join("·")
          .replace(/^ +| +$/g, ""),
      )
      .join(CARRIED_BETWEEN),
  };
}

/** Whether anything but a plain search narrows the list, so `Clear filters` shows. */
export const queueNarrowed = (
  filters: QueueFilters,
  chosen: readonly Priority[],
  query: string,
): boolean =>
  filters.mine ||
  chosen.length > 0 ||
  filters.statuses.length > 0 ||
  filters.notReady ||
  filters.unplanned ||
  !!filters.late ||
  carriedIn(query, filters.carried ?? []).records.length > 0;

/** `Clear filters`: an empty box and every filter off, in the order chosen. */
export const clearedQueue = ({ sort }: QueueFilters) => ({
  query: "",
  chosen: [] as Priority[],
  filters: { ...initialQueue, sort },
});

/** A location and every one above it. */
export function locationsHolding(
  id: string,
  places: ReadonlyMap<string, { parent_id?: string | null }>,
): string[] {
  const path: string[] = [];
  for (
    let next: string | null | undefined = id;
    next && !path.includes(next);
    next = places.get(next)?.parent_id
  )
    path.push(next);
  return path;
}

export function nextOrderSort(
  sort: OrderSort | null,
  column: OrderColumn,
): OrderSort | null {
  if (sort?.column !== column) return { column, descending: false };
  return sort.descending ? null : { column, descending: true };
}

function compareOrders(
  column: OrderColumn,
  a: WorkOrder,
  b: WorkOrder,
): number {
  switch (column) {
    case "id":
      return (a.code ?? "").localeCompare(b.code ?? "", undefined, {
        numeric: true,
      });
    case "workOrder":
      return a.title.localeCompare(b.title);
    case "status":
      return (
        workOrderStatuses.indexOf(a.status) -
        workOrderStatuses.indexOf(b.status)
      );
    case "priority":
      return a.priority - b.priority;
    case "dayAndShift":
      return byScheduledDay(a, b);
  }
}

export function queueOf<W extends WorkOrder>(
  orders: readonly W[],
  view: WorkOrderView,
  query: string,
  chosen: readonly Priority[] = [],
  filters: QueueFilters = initialQueue,
  place?: (order: W) => string,
  viewer?: {
    personId: string;
    crews: readonly Pick<SiteCrew, "id" | "member_ids">[];
  },
  narrowing?: {
    now: Date;
    /** The location it is at and every one that holds it. */
    locationsOf: (order: W) => readonly string[];
  },
) {
  const lists = workOrderLists(orders);
  const all = lists[view];
  const { late = false } = filters;
  const { records, words: find } = carriedIn(query, filters.carried ?? []);
  const isOn = (w: W, { field, id }: CarriedRecord) =>
    field === "asset"
      ? w.asset_id === id
      : field === "location"
        ? !!narrowing?.locationsOf(w).includes(id)
        : isAssignedTo(w, id, viewer?.crews ?? []);
  const byPriority: Record<Priority, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const byStatus = new Map<WorkOrderStatus, number>();
  let notReady = 0;
  let unplanned = 0;
  let personal = 0;
  const assigned = (w: W) =>
    !!viewer && isAssignedTo(w, viewer.personId, viewer.crews);
  const rows = searchWorkOrders(all, find, place).filter((w) => {
    if (!records.every((record) => isOn(w, record))) return false;
    const inTime = !late || (!!narrowing && isLate(w, narrowing.now));
    const status =
      filters.statuses.length === 0 || filters.statuses.includes(w.status);
    const priority = chosen.length === 0 || chosen.includes(w.priority);
    const unmet = hasUnmetChecks(w);
    const readiness = !filters.notReady || unmet;
    const planning = !filters.unplanned || w.unplanned;
    const mine = assigned(w);
    // Picking a status ends `Late`, so its counts are of all the work.
    if (!inTime) {
      if (priority && readiness && planning && (!filters.mine || mine))
        byStatus.set(w.status, (byStatus.get(w.status) ?? 0) + 1);
      return false;
    }
    if (status && priority && readiness && planning && mine) personal++;
    if (filters.mine && !mine) return false;
    if (status && readiness && planning) byPriority[w.priority]++;
    if (priority && readiness && planning)
      byStatus.set(w.status, (byStatus.get(w.status) ?? 0) + 1);
    if (priority && status && planning && unmet) notReady++;
    if (priority && status && readiness && w.unplanned) unplanned++;
    return status && priority && readiness && planning;
  });
  const { sort } = filters;
  if (sort)
    rows.sort(
      (a, b) => compareOrders(sort.column, a, b) * (sort.descending ? -1 : 1),
    );
  return {
    rows,
    total: all.length,
    open: lists.open.length,
    closed: lists.closed.length,
    progressTotal: lists.open.filter((order) => order.status === "in_progress")
      .length,
    waitingTotal: lists.open.filter(hasUnmetChecks).length,
    byPriority,
    byStatus,
    personal,
    showMine: filters.mine || all.some(assigned),
    showUnplanned: filters.unplanned || all.some((w) => w.unplanned),
    notReady,
    unplanned,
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

export type StatusTone = "outline" | "focus" | "amber" | "clear" | "neutral";

export function statusTone(status: WorkOrderStatus): StatusTone {
  switch (status) {
    case "in_progress":
      return "focus";
    case "on_hold":
      return "amber";
    case "complete":
      return "clear";
    case "closed":
    case "cancelled":
      return "neutral";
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
  /** It has no day and shift: a move into Scheduled asks for them first (WO rule 7). */
  needsPick = false,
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
          : m.to === "scheduled" && needsPick
            ? m.kind === "back"
              ? words.backPickFirst
              : words.pickDayAndShiftFirst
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
    requested: t("web.work-orders-model.statusLabel.requested"),
    approved: t("web.work-orders-model.statusLabel.to_plan"),
    planned: t("web.work-orders-model.statusLabel.planned"),
    scheduled: t("web.work-orders-model.statusLabel.scheduled"),
    in_progress: t("web.work-orders-model.statusLabel.in_progress"),
    on_hold: t("web.work-orders-model.statusLabel.on_hold"),
    complete: t("web.work-orders-model.statusLabel.complete"),
    closed: t("web.work-orders-model.statusLabel.closed"),
    cancelled: t("web.work-orders-model.statusLabel.cancelled"),
  }[status];
}

export type WorkOrderDialog =
  | {
      kind: "new";
      source?: WorkOrder;
      stepFollowUp?: ChecklistFollowUp;
      /** A follow-up Ask Hum drafted, for the person to check and save (M5). */
      draft?: AskDraft;
    }
  | { kind: "start"; id: string }
  | { kind: "readinessChoose"; id: string }
  | { kind: "readinessSetBack"; id: string; check: ReadinessCheckName }
  | { kind: "edit"; id: string }
  | { kind: "estimate"; id: string }
  | { kind: "priority"; id: string }
  | {
      kind: "plan";
      id: string;
      /**
       * The move into Scheduled that opened it (WO rule 7): `schedule` saves
       * the day and shift, then schedules; `back` saves them, then asks for
       * the move-back reason.
       */
      then?: "schedule" | "back";
    }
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
  fromWrite = false,
): DetailState {
  if (result.ok) {
    const previous =
      was?.kind === "loaded" || was?.kind === "stale" ? was.detail : null;
    // A write's answer leaves out what only the detail read has.
    const kept =
      fromWrite && previous?.work_order.id === result.value.work_order.id
        ? previous
        : null;
    const { value } = result;
    const detail = {
      ...(kept?.request_photo_ids && {
        request_photo_ids: kept.request_photo_ids,
      }),
      ...(kept?.raised_by_rule && { raised_by_rule: kept.raised_by_rule }),
      ...value,
      work_order: withKnownApproval(previous?.work_order, value.work_order),
    };
    return { kind: "loaded", detail, at: now };
  }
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

/**
 * When the Cost section reads again (#416): the work order's version and its
 * time count (time entries don't bump the version), once the detail has
 * loaded. Null while it loads, so the list row's stand-in never reads.
 */
export function costRefreshKey(state: DetailState | undefined): string | null {
  if (state?.kind !== "loaded" && state?.kind !== "stale") return null;
  return `${state.detail.work_order.version}:${state.detail.time.length}`;
}

export function shownDetail(
  state: DetailState | undefined,
  row: WorkOrder | undefined,
): WorkOrderDetail | null {
  if (state?.kind === "loaded" || state?.kind === "stale") return state.detail;
  return row
    ? {
        work_order: row,
        events: [],
        media: [],
        holds: [],
        time: [],
        late_time: [],
        closeout: null,
        late_closeout: [],
      }
    : null;
}

/** The list's row, when it is newer than the order as it was opened. */
export const newerInList = (
  state: DetailState | undefined,
  row: WorkOrder | undefined,
): WorkOrder | null =>
  state?.kind === "loaded" &&
  row &&
  row.version > state.detail.work_order.version
    ? row
    : null;

export function withOrder(
  view: WorkOrdersView,
  order: WorkOrder,
): WorkOrdersView {
  const others = view.work_orders.filter((w) => w.id !== order.id);
  const known = view.work_orders.find((w) => w.id === order.id);
  return { ...view, work_orders: [withKnownApproval(known, order), ...others] };
}

/** A list read again, with what the one before it knew of each approval. */
export function listAfter(
  was: WorkOrdersView | null,
  view: WorkOrdersView,
): WorkOrdersView {
  const known = new Map(was?.work_orders.map((order) => [order.id, order]));
  return {
    ...view,
    work_orders: view.work_orders.map((order) =>
      withKnownApproval(known.get(order.id), order),
    ),
  };
}

export function refusalText(
  failure: WorkOrdersFailure,
  code: string,
  statusNow: WorkOrderStatus | null,
  /** The work order's type and whether the viewer may add a checklist, for `work_order_closeout_no_checklist` (#400). */
  checklistFor?: { workType: WorkType; mayAuthor: boolean },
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
    case "work_order_closeout_no_checklist":
      return checklistFor
        ? closeOutCopy.needsChecklist(
            workTypeLabels[checklistFor.workType],
            checklistFor.mayAuthor,
          )
        : words.refused.other;
    case "work_order_waiting_approval":
      return t("web.workOrderApproval.refused");
    case "work_order_approval_rejected":
      return t("web.workOrderApproval.refusedRejected");
    case "work_order_permit_not_met":
    case "work_order_readiness_not_applicable":
    case "work_order_readiness_choice_status":
    case "work_order_readiness_not_assigned":
      return readinessCopy.refused[failure.error](code);
    case "work_order_readiness_role_refused":
    case "work_order_readiness_needs_person":
      return words.refused.role_refused;
    case "role_refused":
      return words.refused.role_refused;
    // A route's order: the run is on the phones (#522).
    case "work_order_checkpoints_undecided":
      return t("web.routes.checkpointsUndecided");
    case "work_order_sub_type_invalid":
      return words.refused.sub_type;
    case "work_order_asset_missing":
    case "work_order_asset_retired":
      return words.refused.asset;
    case "work_order_location_missing":
      return words.refused.location;
    case "work_order_follow_up_missing":
      return words.refused.followUp;
    case "checklist_finding_linked":
      return words.refused.stepLinked;
    case "checklist_finding_decided":
      return words.refused.stepDecided;
    case "work_order_needs_schedule":
      return words.refused.work_order_needs_schedule(code);
    case "work_order_shift_off":
    case "work_order_schedule_incomplete":
    case "work_order_person_invalid":
    case "work_order_crew_invalid":
    case "work_order_shift_invalid":
    case "work_order_lead_twice":
    case "work_order_not_assigned":
      return words.refused[failure.error];
    case "invalid":
      if (failure.field === "parts_used")
        return partProblemText(failure.problem) ?? words.refused.other;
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
              : failure.field === "planned_headcount"
                ? labourCopy.crewSizeProblem
                : failure.field === "labour_hours_override"
                  ? labourCopy.overrideProblem
                  : words.problemLong;
    default:
      // Close-out refusals (#162) on Complete, Close and confirming.
      return closeOutRefusal(failure) ?? words.refused.other;
  }
}

export function refusalReloads(failure: WorkOrdersFailure): boolean {
  return (
    failure.error === "work_order_status_changed" ||
    failure.error === "work_order_priority_changed" ||
    failure.error === "work_order_locked" ||
    failure.error === "work_order_media_uploading" ||
    failure.error === "work_order_permit_not_met" ||
    failure.error === "work_order_waiting_approval" ||
    failure.error === "work_order_approval_rejected" ||
    failure.error === "work_order_readiness_not_applicable" ||
    failure.error === "work_order_readiness_choice_status" ||
    failure.error === "work_order_readiness_not_assigned" ||
    failure.error === "role_refused" ||
    failure.error === "work_order_not_assigned" ||
    failure.error === "work_order_closeout_no_checklist" ||
    failure.error === "work_order_closeout_incomplete" ||
    failure.error === "work_order_closeout_changed" ||
    failure.error === "work_order_closeout_draft_missing" ||
    failure.error === "work_order_closeout_draft_not_ready" ||
    failure.error === "work_order_closeout_draft_changed" ||
    failure.error === "work_order_closeout_draft_decided" ||
    failure.error === "work_order_closeout_draft_ai_off" ||
    failure.error === "work_order_person_invalid" ||
    failure.error === "work_order_crew_invalid" ||
    failure.error === "work_order_shift_invalid" ||
    failure.error === "checklist_finding_linked" ||
    failure.error === "checklist_finding_decided" ||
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
    | "place"
    | "urgency"
    | "reason"
    | "title"
    | "hours"
    | "headcount"
    | "labour_override"
    | "description",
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
  if (found.headcount) problems.headcount = labourCopy.crewSizeProblem;
  if (found.labour_override)
    problems.labour_override = labourCopy.overrideProblem;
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

/** A Planner assigns and schedules open work only (Q8, WO rules 7 and 8). */
export function mayPlan(
  order: WorkOrder,
  may: (action: Action) => boolean,
): boolean {
  return !isLocked(order.status) && may("planWorkOrders");
}

/**
 * The person's role rows for this work order: once it is assigned, Start and
 * Complete belong to its lead, others, crew and a Supervisor (WO rule 8), and
 * a Technician marks Permit or lockout only on work that is theirs (#159).
 */
export function mayForOrder(
  order: WorkOrder,
  may: (action: Action) => boolean,
  viewer: { personId: string; roles: readonly Role[] },
  crews: readonly SiteCrew[],
): (action: Action) => boolean {
  const works = mayWorkOn(order, viewer.personId, crews, viewer.roles);
  // #159: on assigned work a Technician marks Permit or lockout only when it's theirs.
  const marks = mayMarkCheckOn(
    order,
    "permit_or_lockout",
    viewer.personId,
    crews,
    viewer.roles,
  );
  return (action) =>
    action === "startAndCompleteWork"
      ? works && may(action)
      : action === "markPermitOrLockoutCheck"
        ? marks && may(action)
        : may(action);
}

export interface PlanBlock {
  dayAndShift: string;
  /** Scheduled before WO rule 7 with no day and shift: shown in amber. */
  needsDayAndShift: boolean;
  /** `06:00–14:00 · start time not set`; null when not scheduled. */
  shiftLine: string | null;
  hours: string;
  crewSize: string;
  labour: string;
  lead: string;
  /** Other technicians, then the crew. */
  with: string;
}

export function planBlock(
  order: WorkOrder,
  view: {
    shifts: readonly SiteShift[];
    crews: readonly SiteCrew[];
    people: readonly SitePerson[];
  },
): PlanBlock {
  const others = namesOf(order.assignee_ids, view.people);
  const crew = view.crews.find((c) => c.id === order.crew_id);
  const joined = [...others, ...(crew ? [words.crewNamed(crew.name)] : [])];
  return {
    dayAndShift: dayAndShiftText(order, view.shifts),
    needsDayAndShift: needsDayAndShift(order),
    shiftLine: shiftTimeLine(order, [...view.shifts]),
    hours:
      order.estimated_hours === null
        ? words.notSet
        : hoursText(order.estimated_hours),
    crewSize: String(order.planned_headcount ?? words.notSet),
    labour: labourEstimateText(order),
    lead:
      (order.lead_id && namesOf([order.lead_id], view.people)[0]) ||
      words.noLead,
    with: joined.length ? joined.join(", ") : words.nobodyElse,
  };
}

/** `$4,850`, or `None`: a typed 0 is `$0`. */
export function estimatedCostFact(order: WorkOrder, currency: string): string {
  return order.estimated_cost == null
    ? t("web.estimatedCost.none")
    : estimatedCostText(currency, order.estimated_cost);
}

/** `Thu 3 Dec · Day shift`, `Needs a day and shift` or `Not scheduled`. */
export function dayAndShiftText(
  order: WorkOrder,
  shifts: readonly SiteShift[],
): string {
  if (needsDayAndShift(order)) return NEEDS_DAY_AND_SHIFT;
  return dayAndShift(order, shifts) ?? words.notScheduled;
}

/**
 * WO rule 7: a move into Scheduled on work with no day and shift opens the
 * day and shift pick instead of moving straight there.
 */
export function moveOpensPlan(
  order: WorkOrder,
  option: Pick<MoveOption, "kind" | "to">,
): "schedule" | "back" | null {
  if (!moveNeedsDayAndShift(order, option.to)) return null;
  return option.kind === "back" ? "back" : "schedule";
}

/** What saving the pick sends: the changed plan fields, then the move it was opened for. */
export function planSteps(
  plan: WorkOrderPlan,
  order: WorkOrder,
  then: "schedule" | "back" | undefined,
): { body: PlanChanges; move: WorkOrderMove | null } {
  return {
    body: planBody(plan, order),
    move: then === "schedule" ? moveFrom(order.status, "schedule") : null,
  };
}

/** The list's `Day and shift` and `Lead` cells. */
export function listPlanCells(
  order: WorkOrder,
  view: { shifts: readonly SiteShift[]; people: readonly SitePerson[] },
): { dayAndShift: string; lead: string } {
  return {
    dayAndShift: dayAndShiftText(order, view.shifts),
    lead:
      (order.lead_id && namesOf([order.lead_id], view.people)[0]) ||
      words.noLead,
  };
}

export function offShiftReason(
  shiftId: string | null,
  day: string | null,
  shifts: readonly SiteShift[],
): string | null {
  if (shiftId === null || day === null) return null;
  const shift = shifts.find((s) => s.id === shiftId);
  if (!shift || shift.archived_at !== null || isShiftWorkingOn(shift, day))
    return null;
  return words.offShift(
    shift.name,
    dayLabel(day),
    workingRunsAround(shift, day).join(
      t("web.work-orders-model.offShiftReason"),
    ),
  );
}

export type PlanChangeBaseline = Pick<
  WorkOrderPlan,
  "crew_id" | "scheduled_day" | "scheduled_shift_id"
>;

export function planFacts(
  plan: WorkOrderPlan,
  shifts: readonly SiteShift[],
  crews: readonly SiteCrew[],
  options: { changedFrom?: PlanChangeBaseline } = {},
): PlanErrors {
  const baseline = options.changedFrom;
  const crewChanged = !baseline || plan.crew_id !== baseline.crew_id;
  const scheduleChanged =
    !baseline ||
    plan.scheduled_day !== baseline.scheduled_day ||
    plan.scheduled_shift_id !== baseline.scheduled_shift_id;
  const shift = shifts.find((s) => s.id === plan.scheduled_shift_id);
  const crew = crews.find((c) => c.id === plan.crew_id);
  const off = scheduleChanged
    ? offShiftReason(plan.scheduled_shift_id, plan.scheduled_day, shifts)
    : null;
  return {
    ...(crewChanged && crew?.archived_at ? { crew: words.crewArchived } : {}),
    ...(scheduleChanged && shift?.archived_at
      ? { shift: words.shiftArchived }
      : off
        ? { shift: off }
        : {}),
  };
}

export interface PlanPerson {
  id: string;
  name: string;
  gone: boolean;
}

export function planPeople(
  people: readonly SitePerson[],
  plan: Pick<WorkOrderPlan, "lead_id" | "assignee_ids">,
): PlanPerson[] {
  const workers = siteWorkers(people);
  // Guests on the plan are listed with Contractors (#176).
  const guests = new Set(people.filter((p) => p.guest).map((p) => p.id));
  const onPlan = [
    ...new Set([...(plan.lead_id ? [plan.lead_id] : []), ...plan.assignee_ids]),
  ].filter((id) => !guests.has(id));
  const kept = onPlan
    .filter((id) => !workers.some((w) => w.id === id))
    .map((id) => ({
      id,
      name: namesOf([id], people)[0] ?? words.noLongerHere,
      gone: true,
    }));
  return [
    ...workers.map((p) => ({ id: p.id, name: p.name, gone: false })),
    ...kept,
  ];
}

/**
 * The contractors to tick as other people on the work (#176): the site's
 * guests whose access stands, and any already on it, those marked gone.
 */
export function planContractors(
  people: readonly SitePerson[],
  plan: Pick<WorkOrderPlan, "assignee_ids">,
): PlanPerson[] {
  return people
    .filter((p) => p.guest && (p.active || plan.assignee_ids.includes(p.id)))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => ({ id: p.id, name: p.name, gone: !p.active }));
}

export function shiftPatternHelp(
  shiftId: string | null,
  shifts: readonly SiteShift[],
): string | null {
  const shift = shifts.find((s) => s.id === shiftId);
  if (!shift) return null;
  const hours = shiftHoursLabel(shift);
  if (shift.rotation_kind === "cycle")
    return words.shiftCycle(
      shift.name,
      rotationSummary(shift),
      dayLabel(shift.effective_on),
      hours,
    );
  return shift.days_of_week?.length === 7
    ? words.shiftEveryDay(shift.name, hours)
    : words.shiftWeekly(shift.name, rotationSummary(shift), hours);
}

/** The shift picker: the shifts working that day first, then the rest (live only). */
export function shiftChoices(
  shifts: readonly SiteShift[],
  day: string | null,
): { working: SiteShift[]; off: SiteShift[] } {
  const live = shifts
    .filter((s) => s.archived_at === null)
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  if (day === null) return { working: live, off: [] };
  const working = shiftsWorkingOn(shifts, day);
  return {
    working,
    off: live.filter((s) => !working.some((w) => w.id === s.id)),
  };
}

export type PlanErrors = Partial<
  Record<"assignees" | "crew" | "day" | "shift" | "start", string>
>;

/**
 * What blocks `Save` in the assign dialog, beside the field it belongs to.
 * `status` is the work order's status once saved: Scheduled needs a day and
 * a shift (WO rule 7).
 */
export function planErrors(
  plan: WorkOrderPlan,
  shifts: readonly SiteShift[],
  status?: WorkOrderStatus,
  crews: readonly SiteCrew[] = [],
  options: { changedFrom?: PlanChangeBaseline } = {},
): PlanErrors {
  const facts = planFacts(plan, shifts, crews, options);
  if (Object.keys(facts).length > 0) return facts;
  switch (planProblem(plan, status)) {
    case "needs_schedule":
      return plan.scheduled_day === null
        ? { day: words.scheduledNeedsBoth }
        : { shift: words.scheduledNeedsBoth };
    case "schedule_incomplete":
      if (plan.scheduled_day !== null && plan.scheduled_shift_id === null)
        return { shift: words.pickShift };
      if (plan.scheduled_shift_id !== null && plan.scheduled_day === null)
        return { day: words.pickDay };
      return { start: words.startNeedsDay };
    case "lead_twice":
    case "duplicate_person":
      return { assignees: words.leadTwice };
    case "not_day":
      return { day: words.pickDay };
    case "not_time":
      return { start: words.startNeedsDay };
    default:
      return {};
  }
}

/** Picking a lead takes them off the others, so they're never on it twice. */
export function withLead(
  plan: WorkOrderPlan,
  lead: string | null,
): WorkOrderPlan {
  return {
    ...plan,
    lead_id: lead,
    assignee_ids: plan.assignee_ids.filter((id) => id !== lead),
  };
}

export function toggleAssignee(plan: WorkOrderPlan, id: string): WorkOrderPlan {
  return {
    ...plan,
    assignee_ids: plan.assignee_ids.includes(id)
      ? plan.assignee_ids.filter((a) => a !== id)
      : [...plan.assignee_ids, id],
  };
}

export function clearedSchedule(plan: WorkOrderPlan): WorkOrderPlan {
  return {
    ...plan,
    scheduled_day: null,
    scheduled_shift_id: null,
    scheduled_start_time: null,
  };
}

/** What `Save` sends: only the plan fields that changed. */
export function planBody(plan: WorkOrderPlan, order: WorkOrder): PlanChanges {
  return planChanges(plan, planOf(order));
}

/** The move-back confirmation: from Scheduled it names the day and shift it leaves. */
export function backIntroOf(
  order: WorkOrder,
  to: WorkOrderStatus,
  shifts: readonly SiteShift[],
): string {
  const when =
    order.status === "scheduled" && to === "planned"
      ? dayAndShift(order, shifts)
      : null;
  return when ? words.backIntroScheduled(when) : words.backIntro;
}

/** The typed amount: null when blank, undefined when it isn't an amount. */
export function typedCost(text: string): number | null | undefined {
  const typed = text.trim();
  if (typed === "") return null;
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(typed)) return undefined;
  const amount = Number(typed);
  return validEstimatedCost(amount) ? amount : undefined;
}
