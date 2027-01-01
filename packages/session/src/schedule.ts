import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import { isObject } from "./parse.ts";
import { isRole, type Role } from "./roles.ts";

/**
 * Crews, shifts, assignment and scheduling (#157; Sites rule 10, WO rules 7
 * and 8). A site's shifts work on weekdays or on a repeating on/off cycle
 * counted from the day they take effect; a work order is scheduled to the
 * day a shift begins. Days are calendar days (`YYYY-MM-DD`) at the site,
 * never instants, so they read the same in every time zone.
 */

export type RotationKind = "weekly" | "cycle";

export interface SiteShift {
  id: string;
  site_id: string;
  name: string;
  /** `HH:MM` at the site. */
  start_time: string;
  /** `HH:MM`; earlier than the start, it ends the next day. */
  end_time: string;
  rotation_kind: RotationKind;
  /** ISO weekdays, 1 Monday to 7 Sunday, sorted (weekly only). */
  days_of_week: number[] | null;
  /** One entry per day from `effective_on`, repeating (cycle only). */
  cycle_pattern: boolean[] | null;
  effective_on: string;
  archived_at: string | null;
  version: number;
}

export interface SiteCrew {
  id: string;
  site_id: string;
  name: string;
  shift_id: string | null;
  member_ids: string[];
  /**
   * Members designated to lead it (#1313), which alone grants nothing: see
   * `crewsLedBy`. Absent from a crew stored on a phone before Hum kept them.
   */
  lead_ids?: string[];
  archived_at: string | null;
  version: number;
}

/** Someone at the site, for picking a lead, others and crew members. */
export interface SitePerson {
  id: string;
  name: string;
  roles: Role[];
  /** False once their access ended. */
  active: boolean;
  /**
   * A contractor guest of the site (#176): no roles; assigned as another
   * person on the work, never as its lead or on a crew.
   */
  guest?: true;
}

export interface ScheduleSetup {
  time_zone: string;
  shifts: SiteShift[];
  crews: SiteCrew[];
  people: SitePerson[];
}

export const MAX_SCHEDULE_NAME_LENGTH = 80;
export const MIN_CYCLE_DAYS = 2;
export const MAX_CYCLE_DAYS = 28;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLOCK = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isClock(value: unknown): value is string {
  return typeof value === "string" && CLOCK.test(value);
}

/** A real calendar day written `YYYY-MM-DD`. */
export function isDay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = DAY.exec(value);
  if (!match) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

const dayTime = (day: string): number => Date.parse(`${day}T00:00:00Z`);

export function addDays(day: string, n: number): string {
  return new Date(dayTime(day) + n * 86_400_000).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((dayTime(to) - dayTime(from)) / 86_400_000);
}

/** 1 Monday to 7 Sunday. */
export function isoWeekday(day: string): number {
  const d = new Date(dayTime(day)).getUTCDay();
  return d === 0 ? 7 : d;
}

// One for each time zone. A phone takes milliseconds to build a formatter, and
// Home reads a day for every open work order.
const dayFormats = new Map<string, Intl.DateTimeFormat>();

/** The calendar day it is now at a site. */
export function siteToday(now: Date, timeZone: string): string {
  let format = dayFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    dayFormats.set(timeZone, format);
  }
  return format.format(now);
}

export const WEEKDAY_SHORT = perLanguage(() => [
  t("session.schedule.WEEKDAY_SHORT"),
  t("session.schedule.WEEKDAY_SHORT.2"),
  t("session.schedule.WEEKDAY_SHORT.3"),
  t("session.schedule.WEEKDAY_SHORT.4"),
  t("session.schedule.WEEKDAY_SHORT.5"),
  t("session.schedule.WEEKDAY_SHORT.6"),
  t("session.schedule.WEEKDAY_SHORT.7"),
]);
const MONTH_SHORT = perLanguage(() => [
  t("session.schedule.MONTH_SHORT"),
  t("session.schedule.MONTH_SHORT.2"),
  t("session.schedule.MONTH_SHORT.3"),
  t("session.schedule.MONTH_SHORT.4"),
  t("session.schedule.MONTH_SHORT.5"),
  t("session.schedule.MONTH_SHORT.6"),
  t("session.schedule.MONTH_SHORT.7"),
  t("session.schedule.MONTH_SHORT.8"),
  t("session.schedule.MONTH_SHORT.9"),
  t("session.schedule.MONTH_SHORT.10"),
  t("session.schedule.MONTH_SHORT.11"),
  t("session.schedule.MONTH_SHORT.12"),
]);

/** `Dec`. */
export function monthShort(day: string): string {
  const [, , m] = DAY.exec(day) ?? [];
  return MONTH_SHORT[Number(m) - 1] ?? "";
}

/** `3 Dec`. */
export function dayMonth(day: string): string {
  const [, , , d] = DAY.exec(day) ?? [];
  return `${Number(d)} ${monthShort(day)}`;
}

/** `Thu 3 Dec`. */
export const dayLabel = (day: string): string =>
  `${WEEKDAY_SHORT[isoWeekday(day) - 1]} ${dayMonth(day)}`;

/** `Thu 3 Dec 2026`, for the audit trail and setup, where the year matters. */
export function dayWithYear(day: string): string {
  return `${dayLabel(day)} ${day.slice(0, 4)}`;
}

export function isOvernight(
  shift: Pick<SiteShift, "start_time" | "end_time">,
): boolean {
  return shift.end_time < shift.start_time;
}

/** `06:00–14:00`, or `18:00–06:00 next day` for a night shift. */
export function shiftHoursLabel(
  shift: Pick<SiteShift, "start_time" | "end_time">,
): string {
  return `${shift.start_time}–${shift.end_time}${isOvernight(shift) ? t("session.schedule.shiftHoursLabel") : ""}`;
}

const minutes = (clock: string) =>
  Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

export function shiftDurationHours(
  shift: Pick<SiteShift, "start_time" | "end_time">,
): number {
  const span = minutes(shift.end_time) - minutes(shift.start_time);
  return (span > 0 ? span : span + 24 * 60) / 60;
}

type Rotation = Pick<
  SiteShift,
  "rotation_kind" | "days_of_week" | "cycle_pattern" | "effective_on"
>;

/** Whether the shift begins on `day` (WO rule 7: the day it begins is its column). */
export function isShiftWorkingOn(shift: Rotation, day: string): boolean {
  if (!isDay(day) || day < shift.effective_on) return false;
  if (shift.rotation_kind === "weekly")
    return (shift.days_of_week ?? []).includes(isoWeekday(day));
  const pattern = shift.cycle_pattern ?? [];
  if (pattern.length === 0) return false;
  return (
    pattern[daysBetween(shift.effective_on, day) % pattern.length] === true
  );
}

export interface PreviewDay {
  day: string;
  works: boolean;
  /** The first day of a new repeat of the cycle or week. */
  repeats: boolean;
}

/** `count` days from `from`, marking where the pattern starts over. */
export function shiftPreviewDays(
  shift: Rotation,
  from: string,
  count: number,
): PreviewDay[] {
  return Array.from({ length: count }, (_, i) => {
    const day = addDays(from, i);
    const repeats =
      shift.rotation_kind === "weekly"
        ? isoWeekday(day) === 1
        : day >= shift.effective_on &&
          daysBetween(shift.effective_on, day) %
            Math.max(1, shift.cycle_pattern?.length ?? 1) ===
            0;
    return { day, works: isShiftWorkingOn(shift, day), repeats };
  });
}

const RUN_SEARCH_DAYS = 28;

function dayNear(of: string, day: string): string {
  const label = dayLabel(of);
  return of.slice(0, 7) === day.slice(0, 7)
    ? label.split(" ").slice(0, 2).join(" ")
    : label;
}

/**
 * The run of days the shift works just before `day` and just after it, each
 * whole: `Wed 9 – Sat 12`, `Thu 17 – Sun 20`. A side with no working day
 * within four weeks is left out.
 */
export function workingRunsAround(shift: Rotation, day: string): string[] {
  const runs: string[] = [];
  for (const step of [-1, 1]) {
    let near = addDays(day, step);
    let tries = 1;
    while (!isShiftWorkingOn(shift, near) && tries < RUN_SEARCH_DAYS) {
      near = addDays(near, step);
      tries++;
    }
    if (!isShiftWorkingOn(shift, near)) continue;
    let far = near;
    for (let n = 1; n < RUN_SEARCH_DAYS; n++) {
      const next = addDays(far, step);
      if (!isShiftWorkingOn(shift, next)) break;
      far = next;
    }
    const [from, to] = step < 0 ? [far, near] : [near, far];
    runs.push(
      from === to
        ? dayNear(from, day)
        : `${dayNear(from, day)} – ${dayNear(to, day)}`,
    );
  }
  return runs;
}

function weekdayRuns(days: readonly number[]): string {
  if (days.length === 7) return t("session.schedule.weekdayRuns");
  const runs: number[][] = [];
  for (const d of days) {
    const last = runs.at(-1);
    if (last && last.at(-1) === d - 1) last.push(d);
    else runs.push([d]);
  }
  return runs
    .map((run) => {
      const first = WEEKDAY_SHORT[(run[0] ?? 1) - 1];
      const end = WEEKDAY_SHORT[(run.at(-1) ?? 1) - 1];
      if (run.length === 1) return first;
      if (run.length === 2) return `${first}, ${end}`;
      return `${first}–${end}`;
    })
    .join(", ");
}

/** `4 on / 4 off`: the runs of a cycle, starting from its first day. */
export function cycleSummary(pattern: readonly boolean[]): string {
  const runs: { on: boolean; n: number }[] = [];
  for (const on of pattern) {
    const last = runs.at(-1);
    if (last && last.on === on) last.n++;
    else runs.push({ on, n: 1 });
  }
  return runs
    .map(({ on, n }) =>
      t(
        on
          ? "session.schedule.cycleSummary.on"
          : "session.schedule.cycleSummary.off",
        { n },
      ),
    )
    .join(" / ");
}

/** `Mon–Fri`, `4 on / 4 off`. */
export function rotationSummary(shift: Rotation): string {
  return shift.rotation_kind === "weekly"
    ? weekdayRuns(shift.days_of_week ?? [])
    : cycleSummary(shift.cycle_pattern ?? []);
}

export function liveShifts<S extends SiteShift>(shifts: readonly S[]): S[] {
  return shifts
    .filter((s) => s.archived_at === null)
    .sort(
      (a, b) =>
        a.start_time.localeCompare(b.start_time) ||
        a.name.localeCompare(b.name),
    );
}

export function liveCrews<C extends SiteCrew>(crews: readonly C[]): C[] {
  return crews
    .filter((c) => c.archived_at === null)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The site's live shifts that begin on `day`. */
export function shiftsWorkingOn<S extends SiteShift>(
  shifts: readonly S[],
  day: string,
): S[] {
  return liveShifts(shifts).filter((s) => isShiftWorkingOn(s, day));
}

/** People who can be given work: active, with a role that starts work. */
export const WORKER_ROLES: readonly Role[] = [
  "Technician",
  "Team lead",
  "Planner",
  "Supervisor",
];

export function siteWorkers<P extends SitePerson>(people: readonly P[]): P[] {
  return people
    .filter((p) => p.active && p.roles.some((r) => WORKER_ROLES.includes(r)))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Why a new lead can't take a work order, by the plan trigger's rules
 * (`hum_work_order_plan_rules`): not one of the others, and a worker at the
 * site. A lead kept as it was is fine.
 */
export function leadProblem(
  lead: string | null | undefined,
  order: { lead_id: string | null; assignee_ids: readonly string[] },
  workers: ReadonlySet<string>,
): "twice" | "notWorker" | null {
  if (!lead || lead === order.lead_id) return null;
  if (order.assignee_ids.includes(lead)) return "twice";
  return workers.has(lead) ? null : "notWorker";
}

export interface ShiftInput {
  name: string;
  start_time: string;
  end_time: string;
  rotation_kind: RotationKind;
  days_of_week: number[] | null;
  cycle_pattern: boolean[] | null;
  effective_on: string;
}

export interface CrewInput {
  name: string;
  shift_id: string | null;
  member_ids: string[];
  /** The whole list; left out, the crew keeps the leads it has. */
  lead_ids?: string[];
}

export type ScheduleField =
  | "name"
  | "start_time"
  | "end_time"
  | "days_of_week"
  | "cycle_pattern"
  | "effective_on"
  | "member_ids"
  | "lead_ids";

export type ScheduleProblem =
  | "blank"
  | "too_long"
  | "not_time"
  | "same_time"
  | "no_days"
  | "cycle_length"
  | "no_on_day"
  | "not_day"
  | "duplicate";

export type ScheduleError =
  | { error: "not_found" }
  | { error: "role_refused" }
  | { error: "bad_request" }
  | { error: "name_taken" }
  | { error: "version_changed" }
  | { error: "invalid"; field: ScheduleField; problem: ScheduleProblem }
  | { error: ScheduleRefusal };

export const SCHEDULE_REFUSALS = [
  "site_shift_kept",
  "site_shift_days_invalid",
  "site_shift_cycle_invalid",
  "site_crew_kept",
  "site_crew_shift_invalid",
  "site_crew_member_invalid",
  "site_crew_lead_invalid",
] as const;
export type ScheduleRefusal = (typeof SCHEDULE_REFUSALS)[number];

export function isScheduleRefusal(value: unknown): value is ScheduleRefusal {
  return (SCHEDULE_REFUSALS as readonly unknown[]).includes(value);
}

export function scheduleNameProblem(name: string): ScheduleProblem | null {
  const trimmed = name.trim();
  if (trimmed === "") return "blank";
  return [...trimmed].length > MAX_SCHEDULE_NAME_LENGTH ? "too_long" : null;
}

export function shiftProblem(
  input: Partial<ShiftInput>,
): { field: ScheduleField; problem: ScheduleProblem } | null {
  if (input.name !== undefined) {
    const problem = scheduleNameProblem(input.name);
    if (problem) return { field: "name", problem };
  }
  if (input.start_time !== undefined && !isClock(input.start_time))
    return { field: "start_time", problem: "not_time" };
  if (input.end_time !== undefined && !isClock(input.end_time))
    return { field: "end_time", problem: "not_time" };
  if (
    input.start_time !== undefined &&
    input.end_time !== undefined &&
    input.start_time === input.end_time
  )
    return { field: "end_time", problem: "same_time" };
  if (input.effective_on !== undefined && !isDay(input.effective_on))
    return { field: "effective_on", problem: "not_day" };
  if (input.rotation_kind === "weekly") {
    const days = input.days_of_week ?? [];
    if (days.length === 0) return { field: "days_of_week", problem: "no_days" };
  }
  if (input.rotation_kind === "cycle") {
    const pattern = input.cycle_pattern ?? [];
    if (pattern.length < MIN_CYCLE_DAYS || pattern.length > MAX_CYCLE_DAYS)
      return { field: "cycle_pattern", problem: "cycle_length" };
    if (!pattern.includes(true))
      return { field: "cycle_pattern", problem: "no_on_day" };
  }
  return null;
}

export function crewProblem(
  input: Partial<CrewInput>,
): { field: ScheduleField; problem: ScheduleProblem } | null {
  if (input.name !== undefined) {
    const problem = scheduleNameProblem(input.name);
    if (problem) return { field: "name", problem };
  }
  for (const field of ["member_ids", "lead_ids"] as const) {
    const list = input[field];
    if (list && new Set(list).size !== list.length)
      return { field, problem: "duplicate" };
  }
  return null;
}

/** A rotation as stored: the field for the other kind is null, days sorted. */
export function normaliseShift<T extends Partial<ShiftInput>>(input: T): T {
  const out = { ...input };
  if (out.name !== undefined) out.name = out.name.trim();
  if (out.rotation_kind === "weekly") {
    out.days_of_week = [...new Set(out.days_of_week ?? [])].sort(
      (a, b) => a - b,
    );
    out.cycle_pattern = null;
  } else if (out.rotation_kind === "cycle") {
    out.days_of_week = null;
  }
  return out;
}

const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
const id = (v: unknown): string | null =>
  typeof v === "string" && UUID.test(v) ? v.toLowerCase() : null;
const time = (v: unknown): string | null => {
  if (v instanceof Date) return v.toISOString();
  return typeof v === "string" && !Number.isNaN(Date.parse(v))
    ? new Date(v).toISOString()
    : null;
};
const ids = (v: unknown): string[] | null => {
  if (!Array.isArray(v)) return null;
  const out = v.map(id);
  return out.every((x) => x !== null) ? (out as string[]) : null;
};
const version = (v: unknown) => (typeof v === "number" ? v : 0);

export function siteShiftOf(row: unknown): SiteShift | null {
  if (!isObject(row) || row.deleted_at) return null;
  const shiftId = id(row.id);
  const site = id(row.site_id);
  const name = text(row.name);
  const kind = row.rotation_kind;
  if (
    !shiftId ||
    !site ||
    name === null ||
    !isClock(row.start_time) ||
    !isClock(row.end_time) ||
    !isDay(row.effective_on) ||
    (kind !== "weekly" && kind !== "cycle")
  )
    return null;
  const days =
    Array.isArray(row.days_of_week) &&
    row.days_of_week.every((d) => Number.isInteger(d) && d >= 1 && d <= 7)
      ? (row.days_of_week as number[])
      : null;
  const pattern =
    Array.isArray(row.cycle_pattern) &&
    row.cycle_pattern.every((d) => typeof d === "boolean")
      ? (row.cycle_pattern as boolean[])
      : null;
  if (kind === "weekly" ? days === null : pattern === null) return null;
  return {
    id: shiftId,
    site_id: site,
    name,
    start_time: row.start_time,
    end_time: row.end_time,
    rotation_kind: kind,
    days_of_week: kind === "weekly" ? days : null,
    cycle_pattern: kind === "cycle" ? pattern : null,
    effective_on: row.effective_on,
    archived_at: time(row.archived_at),
    version: version(row.version),
  };
}

export function siteCrewOf(row: unknown): SiteCrew | null {
  if (!isObject(row) || row.deleted_at) return null;
  const crewId = id(row.id);
  const site = id(row.site_id);
  const name = text(row.name);
  const members = ids(row.member_ids ?? []);
  const leads = row.lead_ids === undefined ? undefined : ids(row.lead_ids);
  if (!crewId || !site || name === null || !members || leads === null)
    return null;
  return {
    id: crewId,
    site_id: site,
    name,
    shift_id: id(row.shift_id),
    member_ids: members,
    ...(leads && { lead_ids: leads }),
    archived_at: time(row.archived_at),
    version: version(row.version),
  };
}

/** From the API (`id`, `name`) or a pulled `site_member` row (`person_id`, `person_name`). */
export function sitePersonOf(row: unknown): SitePerson | null {
  if (!isObject(row) || row.deleted_at) return null;
  const personId = id(row.person_id ?? row.id);
  const name = text(row.person_name ?? row.name);
  if (!personId || name === null || !Array.isArray(row.roles)) return null;
  return {
    id: personId,
    name,
    roles: row.roles.filter(
      (r): r is Role => typeof r === "string" && isRole(r),
    ),
    active: row.active !== false,
    ...(row.guest === true && { guest: true as const }),
  };
}

/** A pulled `site_guest` row as a person of the site (#176). */
export function siteGuestPersonOf(row: unknown): SitePerson | null {
  if (!isObject(row)) return null;
  return sitePersonOf({ ...row, roles: [], guest: true });
}

/** The site's contractor guests whose access stands, by name, to assign (#176). */
export function siteGuestsToAssign<P extends SitePerson>(
  people: readonly P[],
): P[] {
  return people
    .filter((p) => p.guest && p.active)
    .sort((a, b) => a.name.localeCompare(b.name));
}

function listOf<T>(
  value: unknown,
  read: (row: unknown) => T | null,
): T[] | null {
  if (!Array.isArray(value)) return null;
  const items = value.map(read);
  return items.every((x) => x !== null) ? (items as T[]) : null;
}

export function parseScheduleSetup(body: unknown): ScheduleSetup | null {
  if (!isObject(body) || typeof body.time_zone !== "string") return null;
  const shifts = listOf(body.shifts, siteShiftOf);
  const crews = listOf(body.crews, siteCrewOf);
  const people = listOf(body.people, sitePersonOf);
  return shifts && crews && people
    ? { time_zone: body.time_zone, shifts, crews, people }
    : null;
}

export function parseScheduleError(body: unknown): ScheduleError | null {
  if (!isObject(body) || typeof body.error !== "string") return null;
  const simple = [
    "not_found",
    "role_refused",
    "bad_request",
    "name_taken",
    "version_changed",
  ];
  if (simple.includes(body.error))
    return { error: body.error } as ScheduleError;
  if (isScheduleRefusal(body.error)) return { error: body.error };
  if (
    body.error === "invalid" &&
    typeof body.field === "string" &&
    typeof body.problem === "string"
  )
    return {
      error: "invalid",
      field: body.field as ScheduleField,
      problem: body.problem as ScheduleProblem,
    };
  return null;
}

export const planFields = [
  "lead_id",
  "assignee_ids",
  "crew_id",
  "scheduled_day",
  "scheduled_shift_id",
  "scheduled_start_time",
] as const;
export type PlanField = (typeof planFields)[number];

export interface WorkOrderPlan {
  /** The technician accountable for the work (not the Team lead role). */
  lead_id: string | null;
  /** Other technicians; each logs their own time. */
  assignee_ids: string[];
  crew_id: string | null;
  scheduled_day: string | null;
  scheduled_shift_id: string | null;
  /** Optional exact start, `HH:MM` at the site. */
  scheduled_start_time: string | null;
}

export type PlanChanges = Partial<WorkOrderPlan>;

export const emptyPlan: WorkOrderPlan = {
  lead_id: null,
  assignee_ids: [],
  crew_id: null,
  scheduled_day: null,
  scheduled_shift_id: null,
  scheduled_start_time: null,
};

/** What moving back from Scheduled to Planned takes off (#144). */
export const unscheduled: Pick<
  WorkOrderPlan,
  "scheduled_day" | "scheduled_shift_id" | "scheduled_start_time"
> = {
  scheduled_day: null,
  scheduled_shift_id: null,
  scheduled_start_time: null,
};

export type PlanProblem =
  | "needs_schedule"
  | "schedule_incomplete"
  | "lead_twice"
  | "duplicate_person"
  | "not_time"
  | "not_day";

/**
 * What's wrong with a whole plan before it's sent, in the order a person
 * fixes it. `status` is the work order's status once the plan is saved:
 * Scheduled work needs a day and a shift (WO rule 7).
 */
export function planProblem(
  plan: WorkOrderPlan,
  status?: string,
): PlanProblem | null {
  if (plan.scheduled_day !== null && !isDay(plan.scheduled_day))
    return "not_day";
  if (plan.scheduled_start_time !== null && !isClock(plan.scheduled_start_time))
    return "not_time";
  if (
    (plan.scheduled_day === null) !== (plan.scheduled_shift_id === null) ||
    (plan.scheduled_start_time !== null && plan.scheduled_day === null)
  )
    return "schedule_incomplete";
  if (status === "scheduled" && !hasDayAndShift(plan)) return "needs_schedule";
  if (new Set(plan.assignee_ids).size !== plan.assignee_ids.length)
    return "duplicate_person";
  if (plan.lead_id !== null && plan.assignee_ids.includes(plan.lead_id))
    return "lead_twice";
  return null;
}

export function hasDayAndShift(
  plan: Pick<WorkOrderPlan, "scheduled_day" | "scheduled_shift_id">,
): boolean {
  return plan.scheduled_day !== null && plan.scheduled_shift_id !== null;
}

/**
 * Scheduled with no day and shift: work Scheduled before WO rule 7 needed
 * them. It reads "Needs a day and shift" until a Planner sets both.
 */
export function needsDayAndShift(
  order: Pick<WorkOrderPlan, "scheduled_day" | "scheduled_shift_id"> & {
    status: string;
  },
): boolean {
  return order.status === "scheduled" && !hasDayAndShift(order);
}

/** Moving to Scheduled asks for a day and shift first when it has none (WO rule 7). */
export function moveNeedsDayAndShift(
  order: Pick<WorkOrderPlan, "scheduled_day" | "scheduled_shift_id">,
  to: string,
): boolean {
  return to === "scheduled" && !hasDayAndShift(order);
}

export const NEEDS_DAY_AND_SHIFT = t("session.schedule.NEEDS_DAY_AND_SHIFT");

export function planOf(order: WorkOrderPlan): WorkOrderPlan {
  return {
    lead_id: order.lead_id,
    assignee_ids: [...order.assignee_ids],
    crew_id: order.crew_id,
    scheduled_day: order.scheduled_day,
    scheduled_shift_id: order.scheduled_shift_id,
    scheduled_start_time: order.scheduled_start_time,
  };
}

const same = (a: unknown, b: unknown) =>
  Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((x, i) => x === b[i])
    : a === b;

/** Only the plan fields that differ from the work order. */
export function planChanges(
  next: WorkOrderPlan,
  order: WorkOrderPlan,
): PlanChanges {
  return Object.fromEntries(
    planFields.filter((f) => !same(next[f], order[f])).map((f) => [f, next[f]]),
  ) as PlanChanges;
}

/** Reads a plan from a request body or a row: every key optional, each checked. */
export function readPlanChanges(
  body: Record<string, unknown>,
): PlanChanges | null {
  const out: PlanChanges = {};
  for (const field of planFields) {
    if (!(field in body)) continue;
    const v = body[field];
    if (field === "assignee_ids") {
      const list = ids(v);
      if (!list) return null;
      out.assignee_ids = list;
    } else if (field === "scheduled_day") {
      if (v !== null && !isDay(v)) return null;
      out.scheduled_day = v as string | null;
    } else if (field === "scheduled_start_time") {
      if (v !== null && !isClock(v)) return null;
      out.scheduled_start_time = v as string | null;
    } else {
      if (v !== null && !id(v)) return null;
      out[field] = v === null ? null : id(v);
    }
  }
  return out;
}

export function workOrderPlanOf(row: Record<string, unknown>): WorkOrderPlan {
  return {
    lead_id: id(row.lead_id),
    assignee_ids: ids(row.assignee_ids ?? []) ?? [],
    crew_id: id(row.crew_id),
    scheduled_day: isDay(row.scheduled_day) ? row.scheduled_day : null,
    scheduled_shift_id: id(row.scheduled_shift_id),
    scheduled_start_time: isClock(row.scheduled_start_time)
      ? row.scheduled_start_time
      : null,
  };
}

export function hasAssignment(
  plan: Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id">,
): boolean {
  return (
    plan.lead_id !== null ||
    plan.assignee_ids.length > 0 ||
    plan.crew_id !== null
  );
}

/** The lead, one of the others, or a member of the work order's crew. */
export function isAssignedTo(
  plan: Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id">,
  personId: string,
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
): boolean {
  if (plan.lead_id === personId || plan.assignee_ids.includes(personId))
    return true;
  const crew = crews.find((c) => c.id === plan.crew_id);
  return crew?.member_ids.includes(personId) ?? false;
}

/**
 * WO rule 8 narrows Start and Complete once work is assigned: to its lead,
 * others and crew, and a Supervisor at the site. Unassigned work stays open
 * to every role that may start work. Checked as well as the role row.
 */
export function mayWorkOn(
  plan: Pick<WorkOrderPlan, "lead_id" | "assignee_ids" | "crew_id">,
  personId: string,
  crews: readonly Pick<SiteCrew, "id" | "member_ids">[],
  roles: readonly Role[],
): boolean {
  return (
    !hasAssignment(plan) ||
    roles.includes("Supervisor") ||
    isAssignedTo(plan, personId, crews)
  );
}

/** `Thu 3 Dec · Day shift`; null when not scheduled. */
export function dayAndShift(
  plan: Pick<WorkOrderPlan, "scheduled_day" | "scheduled_shift_id">,
  shifts: readonly Pick<SiteShift, "id" | "name">[],
): string | null {
  return dayAndShiftParts(plan, shifts)?.join(" · ") ?? null;
}

/** `["Thu 3 Dec", "Day shift"]`, or the day alone; null when not scheduled. */
export function dayAndShiftParts(
  plan: Pick<WorkOrderPlan, "scheduled_day" | "scheduled_shift_id">,
  shifts: readonly Pick<SiteShift, "id" | "name">[],
): string[] | null {
  if (plan.scheduled_day === null) return null;
  const shift = shifts.find((s) => s.id === plan.scheduled_shift_id);
  const day = dayLabel(plan.scheduled_day);
  return shift ? [day, shift.name] : [day];
}

/** `06:00–14:00 · start time not set`, or `06:00–14:00 · starts 07:30`. */
export function shiftTimeLine(
  plan: Pick<WorkOrderPlan, "scheduled_shift_id" | "scheduled_start_time">,
  shifts: readonly SiteShift[],
): string | null {
  const shift = shifts.find((s) => s.id === plan.scheduled_shift_id);
  if (!shift) return null;
  return `${shiftHoursLabel(shift)} · ${startTimeWords(plan)}`;
}

function startTimeWords(
  plan: Pick<WorkOrderPlan, "scheduled_start_time">,
): string {
  return plan.scheduled_start_time === null
    ? t("session.schedule.shiftTimeLine")
    : t("session.schedule.shiftTimeLine.2", {
        scheduled_start_time: plan.scheduled_start_time,
      });
}

/**
 * Screen-reader text for Day and shift (DESIGN.md, #502): two values, no `·`
 * and no en dash. `Day, Thu 3 Dec. Shift, Day shift, 06:00 to 14:00, start
 * time not set.`; the day alone without a shift; null when not scheduled.
 */
export function dayAndShiftSpoken(
  plan: Pick<
    WorkOrderPlan,
    "scheduled_day" | "scheduled_shift_id" | "scheduled_start_time"
  >,
  shifts: readonly Pick<SiteShift, "id" | "name" | "start_time" | "end_time">[],
): string | null {
  if (plan.scheduled_day === null) return null;
  const day = t("session.schedule.dayAndShiftSpoken.day", {
    day: dayLabel(plan.scheduled_day),
  });
  const shift = shifts.find((s) => s.id === plan.scheduled_shift_id);
  if (!shift) return day;
  const hours = `${t("session.schedule.dayAndShiftSpoken.hours", {
    start: shift.start_time,
    end: shift.end_time,
  })}${isOvernight(shift) ? t("session.schedule.shiftHoursLabel") : ""}`;
  return `${day} ${t("session.schedule.dayAndShiftSpoken.shift", {
    shift: shift.name,
    hours,
    start: startTimeWords(plan),
  })}`;
}

/** Names for ids, in the order given, skipping anyone the list doesn't hold. */
export function namesOf(
  personIds: readonly string[],
  people: readonly Pick<SitePerson, "id" | "name">[],
): string[] {
  return personIds.flatMap((pid) => {
    const p = people.find((x) => x.id === pid);
    return p ? [p.name] : [];
  });
}

/** Scheduled work first by day, then work not yet scheduled. */
export function byScheduledDay(
  a: Pick<WorkOrderPlan, "scheduled_day">,
  b: Pick<WorkOrderPlan, "scheduled_day">,
): number {
  if (a.scheduled_day === b.scheduled_day) return 0;
  if (a.scheduled_day === null) return 1;
  if (b.scheduled_day === null) return -1;
  return a.scheduled_day.localeCompare(b.scheduled_day);
}
