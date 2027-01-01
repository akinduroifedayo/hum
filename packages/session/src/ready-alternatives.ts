import type { AssetState } from "./assets.ts";
import { byBacklogOrder, isBacklogOrder } from "./planner-week.ts";
import {
  isShiftWorkingOn,
  leadProblem,
  type SiteCrew,
  type SitePerson,
  type SiteShift,
  siteToday,
  siteWorkers,
} from "./schedule.ts";
import {
  type PlannedJob,
  plannedSpan,
  timeConflicts,
} from "./schedule-conflicts.ts";
import { siteClock } from "./sites.ts";
import { approvalStopsStart } from "./work-order-approval.ts";
import type { WorkOrderStatus } from "./work-order-lifecycle.ts";
import type { ReadinessCheckName } from "./work-order-readiness.ts";
import type { WorkOrder } from "./work-orders.ts";

/**
 * Which waiting jobs fit an opening in the week (#1705). Ready means every
 * check is known to pass; anything missing or unknown makes a job a near match
 * that says what. It only reports: the planner chooses, and confirming runs
 * this again on what is true then.
 */

/** Free time the planner wants to use, inside one shift. */
export interface ScheduleOpening {
  /** The day the shift begins. */
  day: string;
  shift_id: string;
  /** `HH:MM` at the site. */
  start_time: string;
  hours: number;
  /** Who it is for: a crew, a person, or a person with their crew. */
  crew_id: string | null;
  lead_id: string | null;
}

export type OpeningProblem =
  | "shift"
  | "crew"
  | "off_shift"
  | "outside_shift"
  | "over";

/** A planned job, and the crew it is given to. */
export type OtherWork = PlannedJob &
  Pick<WorkOrder, "crew_id" | "planned_headcount">;

/** A part a waiting job needs, as its reservation stands. */
export interface AlternativePart {
  work_order_id: string;
  reservation_id: string;
  part_id: string;
  code: string | null;
  name: string;
  requested: number;
  picked: number;
  reserved: number;
  shortage: number;
}

export interface AlternativesInput {
  opening: ScheduleOpening;
  /** Jobs to judge, each with its approval and its readiness from stock. */
  orders: readonly WorkOrder[];
  /** Unfinished work already planned around the opening, and all work under way. */
  others: readonly OtherWork[];
  shifts: readonly SiteShift[];
  crews: readonly SiteCrew[];
  people: readonly SitePerson[];
  parts: readonly AlternativePart[];
  assetStates: ReadonlyMap<string, AssetState>;
  timeZone: string;
  now: number;
}

/** `not_met` is known to be missing. `unknown` is what Hum can't tell. */
type GapState = "not_met" | "unknown";

/** Why one person isn't known to be free. */
export type PersonGap =
  | "busy"
  | "may_be_busy"
  | "not_on_shift"
  | "no_access"
  /** They can help on it, but only one of the site's workers can lead it. */
  | "cannot_lead";

export type AlternativeGap =
  | { check: "planned"; state: "not_met"; status: WorkOrderStatus }
  | {
      check: "duration";
      state: GapState;
      /** What it needs, and what is left of the opening. */
      hours: number | null;
      available_hours: number;
    }
  | {
      check: "crew_size";
      state: GapState;
      needed: number | null;
      available: number;
    }
  | {
      check: "crew_time";
      state: GapState;
      person_id: string;
      reason: PersonGap;
      /** The jobs that take, or may take, their time. */
      work_order_ids: string[];
    }
  /** It is given to another person, crew or day, which only a planner changes. */
  | {
      check: "assignment";
      state: "not_met";
      lead_id: string | null;
      crew_id: string | null;
      scheduled_day: string | null;
    }
  | { check: "approval"; state: GapState }
  | { check: "machine"; state: "not_met"; reason: "retired" | "pm_paused" }
  | {
      check: "parts_kitted";
      state: GapState;
      parts: Pick<
        AlternativePart,
        "part_id" | "code" | "name" | "shortage" | "reserved"
      >[];
    }
  | { check: Exclude<ReadinessCheckName, "parts_kitted">; state: "not_met" };

/** What a job was judged on, one entry for each thing that can change. */
export const alternativeFacts = [
  "planned",
  "duration",
  "crew_size",
  "crew_time",
  "assignment",
  "approval",
  "machine",
  "parts_kitted",
  "machine_available",
  "permit_or_lockout",
  "tools_or_contractor_booked",
  "reservation",
] as const;
export type AlternativeFact = (typeof alternativeFacts)[number];

/** Where confirming would put the job. */
export interface AlternativePlacement {
  day: string;
  shift_id: string;
  scheduled_start_time: string;
  crew_id: string | null;
  lead_id: string | null;
}

export interface Alternative {
  order: WorkOrder;
  placement: AlternativePlacement;
  /** Empty when the job is ready. */
  missing: AlternativeGap[];
  facts: Record<AlternativeFact, unknown>;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const asJob = (opening: ScheduleOpening, lead_id: string): PlannedJob => ({
  id: "opening",
  status: "scheduled",
  lead_id,
  assignee_ids: [],
  scheduled_day: opening.day,
  scheduled_shift_id: opening.shift_id,
  scheduled_start_time: opening.start_time,
  estimated_hours: opening.hours,
});

export interface OpeningWindow {
  starts_at: string;
  ends_at: string;
  /** When work could start: the opening's start, or the next whole minute. */
  available_from: string;
  /** That start as the plan writes it, `HH:MM`. */
  start_time: string;
  /** From then to the end. */
  available_hours: number;
}

/** When the opening is and what is left of it, or why it isn't one. */
export function openingWindow({
  opening,
  shifts,
  crews,
  timeZone,
  now,
}: Pick<
  AlternativesInput,
  "opening" | "shifts" | "crews" | "timeZone" | "now"
>): OpeningWindow | { error: "opening_invalid"; reason: OpeningProblem } {
  const no = (reason: OpeningProblem) => ({
    error: "opening_invalid" as const,
    reason,
  });
  const shift = shifts.find(
    (s) => s.id === opening.shift_id && s.archived_at === null,
  );
  if (!shift) return no("shift");
  if (
    opening.crew_id &&
    !crews.some(
      (c) =>
        c.id === opening.crew_id &&
        c.archived_at === null &&
        c.shift_id === shift.id,
    )
  )
    return no("crew");
  if (!isShiftWorkingOn(shift, opening.day)) return no("off_shift");
  const job = asJob(opening, "");
  const span = plannedSpan(job, shifts, timeZone);
  const whole = plannedSpan(
    { ...job, scheduled_start_time: null },
    shifts,
    timeZone,
  );
  if (!span || !whole || span.from < whole.from || span.to > whole.to)
    return no("outside_shift");
  let from = span.from;
  let { start_time } = opening;
  if (now > from) {
    // A plan's start is a whole minute on the site's clock. One the clock
    // repeats means its first time round, so the second can't be a start.
    const readsBack = (time: string) =>
      plannedSpan({ ...job, scheduled_start_time: time }, shifts, timeZone)
        ?.from === from;
    from = Math.ceil(now / MINUTE) * MINUTE;
    start_time = siteClock(new Date(from), timeZone);
    while (from < span.to && !readsBack(start_time)) {
      from += MINUTE;
      start_time = siteClock(new Date(from), timeZone);
    }
  }
  if (from >= span.to) return no("over");
  return {
    starts_at: new Date(span.from).toISOString(),
    ends_at: new Date(span.to).toISOString(),
    available_from: new Date(from).toISOString(),
    start_time,
    available_hours: (span.to - from) / HOUR,
  };
}

interface Clash {
  id: string;
  certain: boolean;
}

/** Each person's other work that meets what is left of the opening, or may. */
function clashesByPerson(
  input: AlternativesInput,
  window: OpeningWindow,
): (person: string) => readonly Clash[] {
  const { opening, others, shifts, crews, timeZone, now } = input;
  const WHO = "someone";
  const wanted = asJob(
    {
      ...opening,
      start_time: window.start_time,
      hours: window.available_hours,
    },
    WHO,
  );
  const today = opening.day <= siteToday(new Date(now), timeZone);
  const members = new Map(crews.map((c) => [c.id, c.member_ids]));
  const clashes = new Map<string, Clash[]>();
  const add = (person: string, id: string, certain: boolean) => {
    const own = clashes.get(person);
    if (own) own.push({ id, certain });
    else clashes.set(person, [{ id, certain }]);
  };
  for (const job of others) {
    const named = [job.lead_id, ...job.assignee_ids].filter(
      (id) => id !== null,
    );
    // Work given to a crew takes members it doesn't name.
    const unnamed =
      job.crew_id &&
      (!named.length || (job.planned_headcount ?? 0) > named.length)
        ? (members.get(job.crew_id) ?? []).filter((id) => !named.includes(id))
        : [];
    if (!named.length && !unnamed.length) continue;
    const [clash] = timeConflicts(
      [wanted, { ...job, lead_id: WHO, assignee_ids: [] }],
      shifts,
      timeZone,
    );
    let certain = clash?.kind === "overlap";
    if (!clash) {
      // Work under way that isn't where its plan says may still be going.
      if (job.status !== "in_progress" || !today) continue;
      const plan = plannedSpan(job, shifts, timeZone);
      if (plan && plan.from <= now && plan.to > now) continue;
      certain = false;
    }
    for (const person of new Set(named)) add(person, job.id, certain);
    for (const person of unnamed) add(person, job.id, false);
  }
  return (person) => clashes.get(person) ?? [];
}

function approvalGap(order: WorkOrder): AlternativeGap | null {
  const { approval = null, status } = order;
  const waiting = approval?.state === "waiting";
  if (status === "requested" || approvalStopsStart(approval))
    return { check: "approval", state: "not_met" };
  // An emergency may start while it waits, but nobody has said yes to it.
  return waiting ? { check: "approval", state: "unknown" } : null;
}

/** Ready jobs and near matches for one opening, each in the order to show. */
export function readyAlternatives(
  input: AlternativesInput,
):
  | (OpeningWindow & { ready: Alternative[]; near: Alternative[] })
  | { error: "opening_invalid"; reason: OpeningProblem } {
  const window = openingWindow(input);
  if ("error" in window) return window;
  const { available_from, ends_at, start_time, available_hours } = window;
  const { opening, crews, people, assetStates } = input;
  const clashesOf = clashesByPerson(input, window);
  const workers = new Set(siteWorkers(people).map((p) => p.id));
  const guests = new Set(
    people.filter((p) => p.guest && p.active).map((p) => p.id),
  );
  const onShift = new Set(
    crews
      .filter((c) => c.archived_at === null && c.shift_id === opening.shift_id)
      .flatMap((c) => c.member_ids),
  );
  const crewMembers =
    crews.find((c) => c.id === opening.crew_id)?.member_ids ?? [];
  const partsOf = new Map<string, AlternativePart[]>();
  for (const part of input.parts) {
    const own = partsOf.get(part.work_order_id);
    if (own) own.push(part);
    else partsOf.set(part.work_order_id, [part]);
  }

  function timeGap(
    person_id: string,
    order: WorkOrder,
  ): (AlternativeGap & { check: "crew_time" }) | null {
    const gap = (state: GapState, reason: PersonGap, ids: string[] = []) => ({
      check: "crew_time" as const,
      state,
      person_id,
      reason,
      work_order_ids: ids,
    });
    const guest = guests.has(person_id);
    if (!guest && !workers.has(person_id)) return gap("not_met", "no_access");
    if (
      person_id === opening.lead_id &&
      leadProblem(person_id, order, workers) === "notWorker"
    )
      return gap("not_met", "cannot_lead");
    const clashes = clashesOf(person_id).filter((c) => c.id !== order.id);
    const certain = clashes.filter((c) => c.certain);
    if (certain.length)
      return gap(
        "not_met",
        "busy",
        certain.map((c) => c.id),
      );
    if (clashes.length)
      return gap(
        "unknown",
        "may_be_busy",
        clashes.map((c) => c.id),
      );
    // A contractor's hours are known to Hum only through their booking.
    const known = guest
      ? order.readiness.some(
          (c) => c.check === "tools_or_contractor_booked" && c.met,
        )
      : onShift.has(person_id);
    return known ? null : gap("unknown", "not_on_shift");
  }

  function judge(order: WorkOrder): Alternative {
    const missing: AlternativeGap[] = [];
    const placement: AlternativePlacement = {
      day: opening.day,
      shift_id: opening.shift_id,
      scheduled_start_time: start_time,
      crew_id: opening.crew_id,
      lead_id: opening.lead_id ?? order.lead_id,
    };
    if (order.status !== "planned")
      missing.push({
        check: "planned",
        state: "not_met",
        status: order.status,
      });

    const hours = order.estimated_hours || null;
    if (hours === null || hours > available_hours)
      missing.push({
        check: "duration",
        state: hours === null ? "unknown" : "not_met",
        hours,
        available_hours,
      });

    const named = [
      ...new Set([placement.lead_id, ...order.assignee_ids]),
    ].filter((id) => id !== null);
    const needed = order.planned_headcount || null;
    const spare =
      (needed ?? 1) > named.length
        ? crewMembers.filter((id) => !named.includes(id))
        : [];
    const time = new Map(
      [...named, ...spare].map((id) => [id, timeGap(id, order)]),
    );
    const gapsOf = (ids: readonly string[]) =>
      ids.flatMap((id) => time.get(id) ?? []);
    const free = spare.filter((id) => time.get(id) === null).length;
    const short = (needed ?? 1) - named.length - free;
    if (needed === null)
      missing.push({
        check: "crew_size",
        state: "unknown",
        needed,
        available: named.length + free,
      });
    else if (short > 0) {
      const maybe = gapsOf(spare).filter((g) => g.state === "unknown").length;
      missing.push({
        check: "crew_size",
        state: maybe >= short ? "unknown" : "not_met",
        needed,
        available: named.length + free,
      });
    }
    missing.push(...gapsOf(named), ...(short > 0 ? gapsOf(spare) : []));

    const { lead_id, crew_id, scheduled_day, scheduled_shift_id } = order;
    if (
      (lead_id && lead_id !== placement.lead_id) ||
      (crew_id && crew_id !== placement.crew_id) ||
      leadProblem(placement.lead_id, order, workers) === "twice" ||
      (scheduled_day &&
        (scheduled_day !== opening.day ||
          scheduled_shift_id !== opening.shift_id))
    )
      missing.push({
        check: "assignment",
        state: "not_met",
        lead_id,
        crew_id,
        scheduled_day,
      });

    const approval = approvalGap(order);
    if (approval) missing.push(approval);

    const asset = order.asset_id ? assetStates.get(order.asset_id) : undefined;
    const paused = (order.pm ?? order.pm_meter)?.asset_paused === true;
    if (asset === "retired" || paused)
      missing.push({
        check: "machine",
        state: "not_met",
        reason: asset === "retired" ? "retired" : "pm_paused",
      });

    const parts = partsOf.get(order.id) ?? [];
    for (const { check, met } of order.readiness) {
      if (met) continue;
      if (check !== "parts_kitted") {
        missing.push({ check, state: "not_met" });
        continue;
      }
      missing.push({
        check,
        // Nothing is short, but nobody confirmed the kit either.
        state: parts.some((p) => p.shortage > 0) ? "not_met" : "unknown",
        parts: parts
          .filter((p) => p.shortage > 0 || p.reserved > 0)
          .map(({ part_id, code, name, shortage, reserved }) => ({
            part_id,
            code,
            name,
            shortage,
            reserved,
          })),
      });
    }

    const readiness = (name: ReadinessCheckName) => {
      const check = order.readiness.find((c) => c.check === name);
      return check && [check.met, check.marked_by, check.marked_at];
    };
    return {
      order,
      placement,
      missing,
      facts: {
        planned: order.status,
        duration: order.estimated_hours,
        crew_size: needed,
        crew_time: [available_from, ends_at, [...time]],
        assignment: [
          lead_id,
          order.assignee_ids,
          crew_id,
          scheduled_day,
          scheduled_shift_id,
          order.scheduled_start_time,
        ],
        approval: order.approval?.state ?? null,
        machine: [asset ?? null, paused],
        parts_kitted: [readiness("parts_kitted"), order.parts_kit ?? null],
        machine_available: readiness("machine_available"),
        permit_or_lockout: readiness("permit_or_lockout"),
        tools_or_contractor_booked: [
          readiness("tools_or_contractor_booked"),
          order.purchase_services_booked ?? null,
        ],
        reservation: parts.map((p) => [
          p.reservation_id,
          p.requested,
          p.picked,
          p.reserved,
          p.shortage,
        ]),
      },
    };
  }

  const judged = input.orders
    .filter((o) => o.status === "requested" || isBacklogOrder(o))
    .map(judge)
    .sort(
      (a, b) =>
        a.missing.length - b.missing.length ||
        a.order.priority - b.order.priority ||
        Date.parse(a.order.finish_by) - Date.parse(b.order.finish_by) ||
        byBacklogOrder(a.order, b.order) ||
        (a.order.id < b.order.id ? -1 : 1),
    );
  return {
    ...window,
    ready: judged.filter((a) => a.missing.length === 0),
    near: judged.filter((a) => a.missing.length > 0),
  };
}
