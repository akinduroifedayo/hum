import { t } from "@hum/i18n/mobile";
import {
  type Action,
  addDays,
  allowedMoves,
  type CriticalityAnswers,
  currentSite,
  dayAndShiftParts,
  dayAndShiftSpoken,
  dayLabel,
  draftFields,
  finishBy,
  historyOf,
  hoursText,
  isClock,
  isDay,
  isLocked,
  isShiftWorkingOn,
  type LabourPlan,
  labourEstimateText,
  latestEvent,
  liveCrews,
  liveShifts,
  mayHere,
  NEEDS_DAY_AND_SHIFT,
  type NewWorkOrder,
  namesOf,
  needsDayAndShift,
  nextStatus,
  oldStepDay,
  type PlanChanges,
  type PlanProblem,
  type Priority,
  type PrioritySetting,
  partKitRefusal,
  planChanges,
  planProblem,
  priorityLevel,
  priorityOf,
  priorityRuleText,
  readinessCheckLabels,
  type Session,
  type SiteCrew,
  type SitePerson,
  type SiteShift,
  type StepperStep,
  shiftHoursLabel,
  shiftsWorkingOn,
  shiftTimeLine,
  shownAt,
  siteClock,
  siteDayTime,
  siteGuestsToAssign,
  siteStepTime,
  siteWorkers,
  stepperOf,
  type TargetFinish,
  targetText,
  type WorkOrderDraft,
  type WorkOrderEvent,
  type WorkOrderMoveKind,
  type WorkOrderPlan,
  type WorkOrderStatus,
  type WorkType,
  workingRunsAround,
  workOrderStatusLabels,
  workTypeLabels,
} from "@hum/session";
import { settleInInbox } from "../inbox/copy.ts";
import { draftRefusal } from "./close-out-draft-model.ts";
import {
  approvalRefusal,
  closeOutCopy,
  type RefusalReasonText,
  workOrderCopy as words,
} from "./copy.ts";
import { oldClosing, oldStepText } from "./imported-days.ts";
import type { WorkOrderNode, WorkOrderRefusal } from "./store.ts";

export interface MoveRow {
  kind: WorkOrderMoveKind;
  to: WorkOrderStatus;
  label: string;
  effect: string;
  asks: boolean;
}

/**
 * With `waiting` photos or recordings Hum hasn't verified, Close isn't
 * offered (WO rule 20). `works` is false when the work order is assigned to
 * other people (`mayWorkOn`, WO rule 8): Start and Complete are hidden.
 */
export function moveRows(
  status: WorkOrderStatus,
  may: (action: Action) => boolean,
  waiting = 0,
  works = true,
): MoveRow[] {
  return allowedMoves(status, may)
    .filter(
      (m) =>
        m.kind !== "reopen" &&
        !(m.kind === "close" && waiting > 0) &&
        (works || (m.kind !== "start" && m.kind !== "complete")),
    )
    .map((m) => ({
      kind: m.kind,
      to: m.to,
      asks: m.kind === "close" || m.reason,
      label:
        m.kind === "back"
          ? words.backTo(m.to)
          : m.kind === "cancel"
            ? words.cancelAction
            : workOrderStatusLabels[m.to],
      effect:
        m.kind === "back"
          ? words.requiresReason
          : m.kind === "cancel"
            ? words.cancelEffect
            : (words.forward[m.to] ?? ""),
    }));
}

/** Today for a role that can't read work orders (a Requester): a plain note, never a load error. */
export function noWorkOrdersOf(
  session: Session,
): { title: string; body: string } | null {
  if (mayHere(session, "readSiteRecords")) return null;
  return {
    title: words.noReadTitle,
    body: words.noReadBody(currentSite(session).name),
  };
}

/** The line Change status shows in place of Close while files are on their way. */
export function closeWaitsNote(
  status: WorkOrderStatus,
  may: (action: Action) => boolean,
  waiting: number,
): string | null {
  return waiting > 0 &&
    allowedMoves(status, may).some((m) => m.kind === "close")
    ? words.closeWaits
    : null;
}

export function mayReopen(
  status: WorkOrderStatus,
  may: (action: Action) => boolean,
): boolean {
  return allowedMoves(status, may).some((m) => m.kind === "reopen");
}

/**
 * Why Hum refused a change. A locked work order names what locked it from
 * its pulled events; until they arrive the phone only knows it was locked.
 */
export function refusalWhy<
  R extends Pick<WorkOrderRefusal, "reason" | "detail">,
>(refusal: R, events: readonly WorkOrderEvent[]): RefusalReasonText {
  if (refusal.reason === "not_allowed") return "role";
  if (refusal.reason === "unknown_record" || refusal.reason === "wrong_site")
    return "gone";
  if (refusal.detail === "work_order_locked") {
    const lock = historyOf(events).findLast(
      (e) => e.kind === "cancelled" || e.kind === "closed",
    );
    return lock?.kind === "cancelled"
      ? "cancelled"
      : lock
        ? "closed"
        : "locked";
  }
  if (
    refusal.detail === "work_order_status_changed" ||
    refusal.detail === "work_order_move_invalid"
  )
    return "moved";
  if (refusal.detail === "work_order_media_uploading") return "media";
  if (refusal.detail === "work_order_follow_up_missing")
    return "followUpMissing";
  if (refusal.detail === "checklist_finding_linked") return "stepLinkedFirst";
  if (refusal.detail === "checklist_finding_decided") return "stepDecidedFirst";
  if (refusal.detail === "work_order_priority_changed") return "priority";
  if (refusal.detail === "work_order_permit_not_met") return "permit";
  const approval = approvalRefusal(refusal);
  if (approval) return approval;
  if (
    refusal.detail === "work_order_readiness_not_applicable" ||
    refusal.detail === "work_order_readiness_choice_status"
  )
    return "readiness";
  if (refusal.detail === "work_order_readiness_not_assigned")
    return "readinessNotAssigned";
  if (refusal.detail === "checklist_step_removed") return "stepRemoved";
  if (refusal.detail === "checklist_signed_off") return "signedOff";
  if (refusal.detail === "work_order_closeout_no_checklist")
    return "noChecklist";
  if (
    refusal.detail === "work_order_closeout_incomplete" ||
    refusal.detail === "work_order_closeout_unconfirmed"
  )
    return "closeOut";
  const plan = PLAN_REFUSALS[refusal.detail ?? ""];
  if (plan) return plan;
  return "invalid";
}

/**
 * Why Hum refused, in words. The no-checklist refusal names the work type
 * (#400); without it, it reads like any other refusal.
 */
export function whyText(
  why: RefusalReasonText,
  workType: WorkType | null,
): string {
  if (why !== "noChecklist") return words.why[why];
  return workType
    ? closeOutCopy.needsChecklist(workTypeLabels[workType])
    : words.why.invalid;
}

const PLAN_REFUSALS: Readonly<Record<string, RefusalReasonText>> = {
  work_order_shift_off: "shiftOff",
  work_order_schedule_incomplete: "scheduleIncomplete",
  work_order_person_invalid: "person",
  work_order_crew_invalid: "crew",
  work_order_shift_invalid: "shift",
  work_order_lead_twice: "leadTwice",
  work_order_not_assigned: "notAssigned",
  work_order_needs_schedule: "needsSchedule",
};

/** What a refused plan asks for, or null when Hum refused for another reason. */
export function planRefusalText(code: string): string | null {
  const why = PLAN_REFUSALS[code];
  return why ? whyText(why, null) : null;
}

export { unbroken } from "../primitives.ts";

export const codeOf = (w: { code: string | null }) =>
  w.code ?? words.codeOnUpload;

/** The code in a narrow slot, such as the Android bar title (#68). */
export const barCodeOf = (w: { code: string | null }) =>
  w.code ?? words.noCodeYet;

export function placeOf(
  w: Pick<WorkOrderNode, "asset_id" | "location_id">,
  assets: readonly { id: string; name: string; code: string | null }[],
  places: readonly { id: string; name: string }[],
): string {
  return metaLine(placeParts(w, assets, places), false);
}

/** Where the work is, as meta items: the asset's code and name, or the place. */
export function placeParts(
  w: Pick<WorkOrderNode, "asset_id" | "location_id">,
  assets: readonly { id: string; name: string; code: string | null }[],
  places: readonly { id: string; name: string }[],
): string[] {
  const asset = w.asset_id
    ? assets.find((a) => a.id === w.asset_id)
    : undefined;
  if (asset)
    return [asset.code, asset.name].filter((p): p is string => Boolean(p));
  return [places.find((p) => p.id === w.location_id)?.name ?? words.none];
}

/**
 * A work order's meta line: its items joined by ` · `. At accessibility text
 * sizes each item takes its own line with no separator, so no line ends on a
 * `·` (#372).
 */
export function metaLine(parts: readonly string[], large: boolean): string {
  return parts.join(large ? "\n" : " · ");
}

/**
 * Whether a meta line stacks: always at accessibility sizes, and at any size
 * once the joined line has been measured wrapping, so a `·` never ends or
 * starts a line (#502, DESIGN.md *Long meta line and large text*).
 */
export function metaStacks(
  large: boolean,
  joinedLines: number | null,
): boolean {
  return large || (joinedLines !== null && joinedLines > 1);
}

/** The line over a move's sheet: `WO-1042 · Planned since 07:51`. */
export function moveMetaOf(
  order: Pick<WorkOrderNode, "code" | "status" | "status_since" | "imported">,
  timeZone: string,
): string {
  const old = oldClosing(order);
  if (old && "text" in old)
    return [codeOf(order), workOrderStatusLabels[order.status], old.text].join(
      " · ",
    );
  return words.moveMeta(
    codeOf(order),
    order.status,
    old?.day ?? siteClock(order.status_since, timeZone),
  );
}

/** The status card's line under the pill: `since Sat 5 Dec, 07:51`. */
export function statusLine(
  order: Pick<WorkOrderNode, "status" | "status_since" | "imported">,
  events: readonly WorkOrderEvent[],
  timeZone: string,
): string {
  const last = latestEvent(events);
  if (order.status === "cancelled" && last?.kind === "cancelled")
    return words.cancelledBy(
      siteDayTime(shownAt(last), timeZone),
      [last.actor_name, last.role].filter(Boolean).join(", "),
    );
  const old = oldClosing(order);
  const since =
    old && "text" in old
      ? old.text
      : words.since(old?.day ?? siteDayTime(order.status_since, timeZone));
  return order.status === "closed" ? `${since} · ${words.locked}` : since;
}

export function cancelReasonOf(
  events: readonly WorkOrderEvent[],
): string | null {
  const last = latestEvent(events);
  return last?.kind === "cancelled" ? last.reason : null;
}

export function historyLine(
  events: readonly WorkOrderEvent[],
  timeZone: string,
  imported?: WorkOrderNode["imported"],
): string {
  return historyOf(events)
    .flatMap((e) => {
      if (!e.to_status) return [];
      // An import's own first event says when Hum got the work.
      const when =
        imported && e.kind === "created"
          ? oldStepText(oldStepDay(e.to_status, imported))
          : siteStepTime(shownAt(e), timeZone);
      return [`${workOrderStatusLabels[e.to_status]} ${when}`];
    })
    .join(" · ");
}

export interface StepRow {
  status: WorkOrderStatus;
  state: StepperStep["state"];
  label: string;
  offline: boolean;
  /** `5 Dec 07:51`, `–` for a step not reached, or the old system's day. */
  date: string;
}

export function stepRows(
  status: WorkOrderStatus,
  events: readonly WorkOrderEvent[],
  timeZone: string,
  imported?: WorkOrderNode["imported"],
): StepRow[] {
  return stepperOf(status, events, imported).map((s) => ({
    status: s.status,
    state: s.state,
    label: workOrderStatusLabels[s.status],
    offline:
      s.state !== "future" &&
      events.some((e) => e.to_status === s.status && e.made_offline),
    date: s.at
      ? siteStepTime(s.at, timeZone)
      : s.old_day === undefined
        ? words.notReached
        : oldStepText(s.old_day),
  }));
}

/** #144: done steps are filled 8pt dots, the current step a 2px ring, future steps hollow. */
export const stepDots: Readonly<
  Record<StepperStep["state"], { size: number; filled: boolean; ring: number }>
> = {
  done: { size: 8, filled: true, ring: 0 },
  current: { size: 10, filled: false, ring: 2 },
  future: { size: 10, filled: false, ring: 1 },
};

/** A step's name stays on one line: its date wraps under it first. */
export const stepName = { lines: 1 } as const;

export interface RefusedCard {
  title: string;
  body: string;
  actions: { kind: "discard" | "settle"; label: string }[];
  settleId: string | null;
}

/**
 * One card for a refused change: what was refused, then Discard and
 * Settle in Conflict Inbox. The record's review banner is left only for a
 * field clash the card doesn't cover.
 */
export function refusedCardOf<
  R extends { fields: string[]; itemId: string | null },
>(
  order: Pick<WorkOrderNode, "code" | "refusal"> &
    Partial<Pick<WorkOrderNode, "work_type">>,
  events: readonly WorkOrderEvent[],
  review: R | null,
  timeZone: string,
): { card: RefusedCard | null; banner: R | null } {
  const refusal = order.refusal;
  if (!refusal) return { card: null, banner: review };
  const why =
    draftRefusal(refusal.detail) ??
    partKitRefusal(refusal.detail) ??
    whyText(refusalWhy(refusal, events), order.work_type ?? null);
  const time = siteClock(refusal.made_at, timeZone);
  const to = refusal.move
    ? (nextStatus(refusal.move.from, refusal.move.kind)?.to ?? null)
    : null;
  const settleId = review?.itemId ?? null;
  return {
    card: {
      title: words.refusedTitle,
      body: to
        ? words.refusedMove(codeOf(order), to, time, why)
        : refusal.priority
          ? words.refusedPriority(codeOf(order), refusal.priority.to, time, why)
          : refusal.readiness
            ? words.refusedReadiness(
                codeOf(order),
                readinessCheckLabels[refusal.readiness.check],
                refusal.readiness.kind === "readiness_mark"
                  ? refusal.readiness.met
                  : null,
                time,
                why,
              )
            : words.refusedEdit(codeOf(order), time, why),
      actions: [
        { kind: "discard", label: words.discard },
        ...(settleId
          ? [{ kind: "settle" as const, label: settleInInbox }]
          : []),
      ],
      settleId,
    },
    banner: review && review.fields.length > 0 ? review : null,
  };
}

export interface ReasonScreenText {
  title: string;
  intro: string;
  label: string;
  act: string;
  tone: "primary" | "destructive";
  keep: string;
}

/** `offDay` is the day and shift a move back from Scheduled takes it off (#144). */
export function reasonScreenOf(
  move: "back" | "cancel" | "reopen",
  code: string,
  to: WorkOrderStatus,
  offDay: string | null = null,
): ReasonScreenText {
  switch (move) {
    case "back":
      return {
        title: words.backTitle(code, to),
        intro:
          to === "planned" && offDay
            ? words.backOffDay(offDay)
            : words.backIntro,
        label: words.reason,
        act: words.moveBack,
        tone: "primary",
        keep: words.cancel,
      };
    case "cancel":
      return {
        title: words.cancelTitle(code),
        intro: `${words.cancelIntro} ${words.cancelledForGood}`,
        label: words.cancelReason,
        act: words.cancelWorkOrder,
        tone: "destructive",
        keep: words.keepWorkOrder,
      };
    case "reopen":
      return {
        title: words.reopenTitle(code),
        intro: words.reopenIntro,
        label: words.reason,
        act: words.reopenWorkOrder,
        tone: "primary",
        keep: words.keepClosed,
      };
  }
}

export function newWorkOrderOf(
  draft: WorkOrderDraft,
  assets: readonly { id: string; location_id: string }[],
): NewWorkOrder | null {
  const location =
    draft.on === "asset"
      ? assets.find((a) => a.id === draft.asset_id)?.location_id
      : draft.location_id;
  if (!location || !draft.urgency) return null;
  return {
    asset_id: draft.on === "asset" ? draft.asset_id : null,
    location_id: location,
    urgency: draft.urgency,
    ...draftFields(draft),
  };
}

/**
 * The page's `⋯` rows (#156, #157): Edit, Assign and schedule… and Change
 * priority… for a Planner; none once locked.
 */
export function pageActions(
  status: WorkOrderStatus,
  may: (action: Action) => boolean,
): { id: "edit" | "plan" | "priority"; label: string }[] {
  if (isLocked(status)) return [];
  return [
    ...(may("editWorkOrders")
      ? [{ id: "edit" as const, label: words.edit }]
      : []),
    ...(may("planWorkOrders")
      ? [{ id: "plan" as const, label: words.planAction }]
      : []),
    ...(may("overridePriority")
      ? [{ id: "priority" as const, label: words.changePriorityAction }]
      : []),
  ];
}

/** `Priority 3 · Finish by Tue 8 Dec, 08:00`: the line under the title, and the list rows' end. */
export function priorityMeta(
  order: Pick<WorkOrderNode, "priority" | "finish_by">,
  timeZone: string,
): string {
  return metaLine(priorityParts(order, timeZone), false);
}

/** `Priority N` and `Finish by …`, as two meta items. */
export function priorityParts(
  order: Pick<WorkOrderNode, "priority" | "finish_by">,
  timeZone: string,
): string[] {
  return [
    words.priority(order.priority),
    words.finishBy(siteDayTime(order.finish_by, timeZone)),
  ];
}

/** The priority card: a digit tile, `Priority N`, its target, and what an override changed. */
export interface PriorityCard {
  priority: Priority;
  title: string;
  within: string;
  /** `Crit A with Normal urgency gives Priority 2.` on a new work order. */
  rule: string | null;
  /** Shown once a level other than `from` is picked. */
  changed: string | null;
  /** `Use Priority N`: Hum's own level, offered while another is picked. */
  use: { priority: Priority; label: string } | null;
}

function cardOf(
  targets: TargetFinish,
  from: Priority,
  picked: Priority,
  given: Priority | null,
  rule: string | null,
): PriorityCard {
  return {
    priority: picked,
    title: words.priority(picked),
    within: words.finishWithin(targetText(targets[picked])),
    rule,
    changed: picked === from ? null : words.priorityChanged(from, picked),
    use:
      given !== null && given !== picked
        ? { priority: given, label: words.usePriority(given) }
        : null,
  };
}

/**
 * A new work order's priority as Hum will give it (WO rule 6): the site's
 * table, the asset's criticality (none, or a location, is C) and the urgency
 * picked. Null until an urgency is picked.
 */
export function newPriorityOf(
  setting: PrioritySetting,
  criticality: CriticalityAnswers | null,
  urgency: WorkOrderDraft["urgency"],
  picked: Priority | null,
): { given: Priority; card: PriorityCard } | null {
  if (!urgency) return null;
  const level = priorityLevel(criticality);
  const given = priorityOf(setting.priority_table, level, urgency);
  return {
    given,
    card: cardOf(
      setting.targets,
      given,
      picked ?? given,
      given,
      priorityRuleText(level, urgency, given),
    ),
  };
}

/** The level Hum gave when the work order was made, even after an override. */
export function humGave(
  order: Pick<WorkOrderNode, "priority" | "priority_overridden">,
  events: readonly WorkOrderEvent[],
): Priority | null {
  const created = events.find((e) => e.kind === "created");
  return (
    created?.to_priority ?? (order.priority_overridden ? null : order.priority)
  );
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

export interface ChangePriorityText {
  title: string;
  card: PriorityCard;
  /** `Finish by Fri 4 Dec, 10:52 · 24 hours from when it was created.` */
  finish: string;
  /** `That’s already past.`, never in a signal colour. */
  past: string | null;
  keep: string;
}

/** Change priority on an existing work order (#156): Finish by counts from the same start. */
export function changePriorityOf(
  order: Pick<
    WorkOrderNode,
    "code" | "priority" | "priority_overridden" | "target_from"
  >,
  events: readonly WorkOrderEvent[],
  targets: TargetFinish,
  picked: Priority,
  now: Date,
  timeZone: string,
): ChangePriorityText {
  const due = finishBy(order.target_from, targets, picked);
  return {
    title: words.changePriorityTitle(codeOf(order)),
    card: cardOf(targets, order.priority, picked, humGave(order, events), null),
    finish: words.finishByLine(
      siteDayTime(due, timeZone),
      targetText(targets[picked]),
    ),
    past: new Date(due) < now ? words.alreadyPast : null,
    keep: words.keepPriority(order.priority),
  };
}

/** The site's shifts, crews and people as this phone last pulled them (#157). */
export interface PhoneSchedule {
  shifts: readonly SiteShift[];
  crews: readonly SiteCrew[];
  people: readonly SitePerson[];
}

export const emptySchedule: PhoneSchedule = {
  shifts: [],
  crews: [],
  people: [],
};

/** The Plan group's values (#144 Plan block, WO rules 7 and 8). */
export interface PlanView {
  dayShift: string;
  /** The day and the shift as separate values, for the screen reader (#502). */
  dayShiftParts: string[];
  /** One label for the whole fact: `Day, Thu 3 Dec. Shift, Day shift, 06:00 to 14:00, start time not set.` (#502). */
  daySpoken: string;
  /** Scheduled before WO rule 7 with no day and shift: shown amber. */
  needsDayAndShift: boolean;
  /** `06:00–14:00 · start time not set`; null when not scheduled. */
  hours: string | null;
  duration: string;
  crewSize: string;
  labour: string;
  lead: string;
  with: string;
  ownTime: string;
  /** `Only the planner changes it.` for anyone who isn't the Planner. */
  plannerNote: string | null;
}

export function planViewOf(
  order: WorkOrderPlan & LabourPlan & { status: string },
  schedule: PhoneSchedule,
  mayPlan: boolean,
): PlanView {
  const others = namesOf(order.assignee_ids, schedule.people);
  const crew = schedule.crews.find((c) => c.id === order.crew_id);
  const together = [...others, ...(crew ? [crew.name] : [])];
  const lead =
    order.lead_id === null
      ? null
      : (namesOf([order.lead_id], schedule.people)[0] ?? null);
  const dayShiftParts = needsDayAndShift(order)
    ? [NEEDS_DAY_AND_SHIFT]
    : (dayAndShiftParts(order, schedule.shifts) ?? [words.notScheduled]);
  return {
    dayShift: metaLine(dayShiftParts, false),
    dayShiftParts,
    daySpoken: needsDayAndShift(order)
      ? words.daySpokenUnset(NEEDS_DAY_AND_SHIFT)
      : (dayAndShiftSpoken(order, schedule.shifts) ??
        words.daySpokenUnset(words.notScheduled)),
    needsDayAndShift: needsDayAndShift(order),
    hours: shiftTimeLine(order, [...schedule.shifts]),
    duration:
      order.estimated_hours === null
        ? words.none
        : hoursText(order.estimated_hours),
    crewSize: String(order.planned_headcount ?? words.none),
    labour: labourEstimateText(order),
    lead: lead ?? words.noLead,
    with: together.length > 0 ? together.join(", ") : words.nobodyElse,
    ownTime: words.ownTime,
    plannerNote: mayPlan ? null : words.plannerOnly,
  };
}

export interface PlanMeta {
  needsDayAndShift: boolean;
  text: string | null;
}

/** At accessibility text sizes, the date, shift and lead each start a line. */
export function planMeta(
  order: WorkOrderPlan & { status: string },
  schedule: PhoneSchedule,
  large = false,
): PlanMeta | null {
  const needs = needsDayAndShift(order);
  const day = needs ? null : dayAndShiftParts(order, schedule.shifts);
  const lead =
    order.lead_id === null
      ? null
      : (namesOf([order.lead_id], schedule.people)[0] ?? null);
  const parts = [
    day ? metaLine(day, large) : null,
    lead ? words.leadMeta(lead) : null,
  ].filter((p): p is string => p !== null);
  if (!needs && parts.length === 0) return null;
  return {
    needsDayAndShift: needs,
    text: parts.length > 0 ? metaLine(parts, large) : null,
  };
}

/** What the Assign and schedule screen edits: typed day and start time stay as typed. */
export interface PlanForm {
  lead_id: string | null;
  assignee_ids: string[];
  crew_id: string | null;
  day: string;
  shift_id: string | null;
  start: string;
}

export function planFormOf(order: WorkOrderPlan): PlanForm {
  return {
    lead_id: order.lead_id,
    assignee_ids: [...order.assignee_ids],
    crew_id: order.crew_id,
    day: order.scheduled_day ?? "",
    shift_id: order.scheduled_shift_id,
    start: order.scheduled_start_time ?? "",
  };
}

/** The lead can't also be another technician: picking them as lead takes them off the others. */
export function withLead(form: PlanForm, lead: string | null): PlanForm {
  return {
    ...form,
    lead_id: lead,
    assignee_ids: form.assignee_ids.filter((id) => id !== lead),
  };
}

export function toggleOther(form: PlanForm, id: string): PlanForm {
  return {
    ...form,
    assignee_ids: form.assignee_ids.includes(id)
      ? form.assignee_ids.filter((x) => x !== id)
      : [...form.assignee_ids, id],
  };
}

/**
 * The plan the form leaves, as only the fields that changed, or the first
 * problem. Clearing the day clears its shift and start time too.
 */
export function planFormResult(
  form: PlanForm,
  order: WorkOrderPlan,
  /** The status the work order has once saved: Scheduled needs both (WO rule 7). */
  status?: string,
): { changes: PlanChanges } | { problem: PlanProblem } {
  const day = form.day.trim();
  const start = form.start.trim();
  if (day !== "" && !isDay(day)) return { problem: "not_day" };
  if (start !== "" && !isClock(start)) return { problem: "not_time" };
  const plan: WorkOrderPlan = {
    lead_id: form.lead_id,
    assignee_ids: form.assignee_ids,
    crew_id: form.crew_id,
    scheduled_day: day === "" ? null : day,
    scheduled_shift_id: day === "" ? null : form.shift_id,
    scheduled_start_time: day === "" || start === "" ? null : start,
  };
  const problem = planProblem(plan, status);
  return problem ? { problem } : { changes: planChanges(plan, order) };
}

const WEEKDAY_LONG = [
  t("mobile.work-orders.model.WEEKDAY_LONG"),
  t("mobile.work-orders.model.WEEKDAY_LONG.2"),
  t("mobile.work-orders.model.WEEKDAY_LONG.3"),
  t("mobile.work-orders.model.WEEKDAY_LONG.4"),
  t("mobile.work-orders.model.WEEKDAY_LONG.5"),
  t("mobile.work-orders.model.WEEKDAY_LONG.6"),
  t("mobile.work-orders.model.WEEKDAY_LONG.7"),
];
const MONTH_LONG = [
  t("mobile.work-orders.model.MONTH_LONG"),
  t("mobile.work-orders.model.MONTH_LONG.2"),
  t("mobile.work-orders.model.MONTH_LONG.3"),
  t("mobile.work-orders.model.MONTH_LONG.4"),
  t("mobile.work-orders.model.MONTH_LONG.5"),
  t("mobile.work-orders.model.MONTH_LONG.6"),
  t("mobile.work-orders.model.MONTH_LONG.7"),
  t("mobile.work-orders.model.MONTH_LONG.8"),
  t("mobile.work-orders.model.MONTH_LONG.9"),
  t("mobile.work-orders.model.MONTH_LONG.10"),
  t("mobile.work-orders.model.MONTH_LONG.11"),
  t("mobile.work-orders.model.MONTH_LONG.12"),
];

/** `Thursday`, the day's full weekday name. */
export function weekdayLong(day: string): string {
  return WEEKDAY_LONG[(new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7] ?? "";
}

/** `Thursday 3 December 2026`, the full day and date for a screen reader. */
export function dayFull(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  const weekday = (date.getUTCDay() + 6) % 7;
  return `${WEEKDAY_LONG[weekday]} ${date.getUTCDate()} ${MONTH_LONG[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** The next `count` days from the site's today, for the day chips. */
export function dayChoices(
  today: string,
  count = 7,
): { day: string; label: string; full: string }[] {
  return Array.from({ length: count }, (_, i) => {
    const day = addDays(today, i);
    return { day, label: dayLabel(day), full: dayFull(day) };
  });
}

export interface ShiftOption {
  id: string;
  label: string;
  /** `06:00–14:00`, or `Off shift · 18:00–06:00 next day`. */
  sub: string;
  works: boolean;
}

/**
 * The live shifts to pick for `day` (Sites rule 10): those that work that
 * day first. With no valid day picked, every live shift is offered as is.
 * A shift already on the plan stays listed even once archived.
 */
export function shiftOptionsFor(
  shifts: readonly SiteShift[],
  day: string,
  keep: string | null = null,
): ShiftOption[] {
  const valid = isDay(day.trim());
  const listed = [
    ...liveShifts(shifts),
    ...shifts.filter((s) => s.id === keep && s.archived_at !== null),
  ];
  return listed
    .map((s) => {
      const works = !valid || isShiftWorkingOn(s, day.trim());
      return {
        id: s.id,
        label: s.name,
        sub: works
          ? shiftHoursLabel(s)
          : `${words.offShift} · ${shiftHoursLabel(s)}`,
        works,
      };
    })
    .sort((a, b) => Number(b.works) - Number(a.works));
}

export function shiftDayNote(
  shifts: readonly SiteShift[],
  day: string,
  shiftId: string | null,
  options: {
    changedFrom?: Pick<WorkOrderPlan, "scheduled_day" | "scheduled_shift_id">;
  } = {},
): string | null {
  const d = day.trim();
  const baseline = options.changedFrom;
  if (
    baseline &&
    d === (baseline.scheduled_day ?? "") &&
    shiftId === baseline.scheduled_shift_id
  )
    return null;
  const picked = shifts.find((s) => s.id === shiftId);
  if (picked?.archived_at) return words.shiftArchived;
  if (!isDay(d)) return null;
  if (picked && !isShiftWorkingOn(picked, d))
    return words.shiftOffDay(
      picked.name,
      dayLabel(d),
      workingRunsAround(picked, d).join(
        t("mobile.work-orders.model.shiftDayNote"),
      ),
    );
  if (!picked && shiftsWorkingOn(shifts, d).length === 0)
    return words.noShiftThatDay(dayLabel(d));
  return null;
}

/**
 * What Save does with the plan form: the plan's changes, a problem, or a
 * block when the device's own shift and crew data already show Hum would
 * refuse it (an off-shift day, an archived shift or crew), as web does.
 * Nothing is queued then; queue-then-refuse (WO rule 21) stays for what the
 * device can't know (product lead, #157).
 */
export function planSaveResult(
  form: PlanForm,
  order: WorkOrderPlan,
  status: string | undefined,
  known: { shifts: readonly SiteShift[]; crews: readonly SiteCrew[] },
):
  | { changes: PlanChanges }
  | { problem: PlanProblem }
  | { blocked: { shift: string | null; crew: string | null } } {
  const result = planFormResult(form, order, status);
  if ("problem" in result) return result;
  const shift =
    form.day.trim() === ""
      ? null
      : shiftDayNote(known.shifts, form.day, form.shift_id, {
          changedFrom: order,
        });
  const crew = crewNote(known.crews, form.crew_id, {
    changedFrom: order.crew_id,
  });
  return shift || crew ? { blocked: { shift, crew } } : result;
}

export function crewNote(
  crews: readonly SiteCrew[],
  crewId: string | null,
  options: { changedFrom?: string | null } = {},
): string | null {
  if (options.changedFrom !== undefined && crewId === options.changedFrom)
    return null;
  return crews.find((c) => c.id === crewId)?.archived_at
    ? words.crewArchived
    : null;
}

export function workerChoices(
  people: readonly SitePerson[],
  keep: readonly string[],
): (SitePerson & { gone: boolean })[] {
  const workers = siteWorkers(people);
  const kept = [...new Set(keep)]
    .filter(
      (id) =>
        !workers.some((w) => w.id === id) &&
        // Guests are listed as contractors (#176).
        !people.some((p) => p.id === id && p.guest),
    )
    .map((id) => ({
      ...(people.find((p) => p.id === id) ?? {
        id,
        name: words.noLongerHere,
        roles: [],
        active: false,
      }),
      gone: true,
    }));
  return [...workers.map((p) => ({ ...p, gone: false })), ...kept];
}

/**
 * Contractor guests to tick as other people on the work (#176): those whose
 * access stands, and any already on it, those marked gone. Never a lead.
 */
export function contractorChoices(
  people: readonly SitePerson[],
  keep: readonly string[],
): (SitePerson & { gone: boolean })[] {
  return siteGuestsToAssign(people)
    .concat(people.filter((p) => p.guest && !p.active && keep.includes(p.id)))
    .map((p) => ({ ...p, gone: !p.active }));
}

export function crewChoices(
  crews: readonly SiteCrew[],
  keep: string | null,
): SiteCrew[] {
  return [
    ...liveCrews(crews),
    ...crews.filter((c) => c.id === keep && c.archived_at !== null),
  ];
}
