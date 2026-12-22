import { t } from "@hum/i18n/session";
import type { CriticalityLevel } from "./asset-types.ts";
import { isObject } from "./parse.ts";
import {
  buildPlannerWeek,
  isBacklogOrder,
  type PlacementPreview,
  previewPlacement,
  weekDaysOf,
  weekStartOf,
} from "./planner-week.ts";
import type { PmRecoveryRow, PmRecoveryStatus } from "./pm-recovery.ts";
import {
  addDays,
  dayLabel,
  isDay,
  isOvernight,
  liveCrews,
  type SiteCrew,
  type SiteShift,
  siteToday,
} from "./schedule.ts";
import { type Stretch, shiftRun, wallInstant } from "./shift-instants.ts";
import { siteDayBoundary } from "./sites.ts";
import {
  type DraftPlacement,
  type HeldPm,
  placementProblem,
  type WeekDraftContext,
} from "./week-draft.ts";
import { heldPmsOf, weekPmHoldText } from "./week-pm-view.ts";
import {
  pmPlacementReading,
  type WeekPm,
  type WeekPmHold,
  weekPmGroups,
} from "./week-pms.ts";
import { criticalityLevels } from "./work-order-priority.ts";
import type { WorkOrder } from "./work-orders.ts";

export interface RecoveryPlanInput {
  weekStart: string;
  now: Date;
  /** The site's. */
  timeZone: string;
  recovery: readonly PmRecoveryRow[];
  orders: readonly WorkOrder[];
  pms: readonly WeekPm[];
  shifts: readonly SiteShift[];
  crews: readonly SiteCrew[];
  /** By asset id; an asset with no score is absent. */
  criticality: ReadonlyMap<string, CriticalityLevel>;
}

export type RecoveryPlacement = Pick<
  DraftPlacement,
  "work_order_id" | "day" | "shift_id" | "crew_id"
> & {
  /** `HH:MM`; absent keeps the work order's. */
  scheduled_start_time?: string | null;
};
type Slot = Pick<DraftPlacement, "day" | "shift_id" | "crew_id">;

export interface RecoveryPlanJob {
  work_order_id: string;
  code: string | null;
  title: string;
  status: PmRecoveryStatus | null;
  criticality: CriticalityLevel | null;
  /** The last on-time day, when one is known. */
  closes_on: string | null;
  outcome:
    | (Slot & { kind: "slot"; shift_name: string; crew_name: string | null })
    | { kind: "held"; reason: WeekPmHold };
}

/** `GET …/weeks/:weekStart/recovery-plan`, highest priority first. */
export interface PmRecoverySuggestion {
  week_start: string;
  today: string;
  can_apply: boolean;
  /** The Monday of each week locked at the site when the plan was read. */
  locked_weeks: string[];
  jobs: RecoveryPlanJob[];
}

export type RecoveryProblem =
  | { kind: "held"; reason: WeekPmHold }
  /** The slot no longer has the hours, or its shift or crew changed. */
  | { kind: "taken" }
  /** No longer open work waiting for a slot. */
  | { kind: "not_open" };

interface Standing {
  row: PmRecoveryRow;
  order: WorkOrder;
  pm: WeekPm | null;
  status: PmRecoveryStatus | null;
  hold: WeekPmHold | null;
  onTimeDays: string[];
  /** The last day of its window, or of its group's shared one. Null with no known end. */
  lastOnTimeDay: string | null;
}

const closesOn = (pm: WeekPm | null) =>
  pm?.window?.kind === "days" ? pm.window.through : null;

function isLate(row: PmRecoveryRow, pm: WeekPm | null, today: string) {
  const closes = closesOn(pm);
  return (
    row.status === "late" ||
    pm?.window?.kind === "ended" ||
    (closes !== null && closes < today)
  );
}

function meterForecastHold(pm: WeekPm): WeekPmHold | null {
  if (pm.no_forecast !== null)
    return { kind: "no_forecast", reason: pm.no_forecast };
  if (pm.forecast?.kind === "no_forecast")
    return { kind: "no_forecast", reason: pm.forecast.reason };
  return null;
}

function initialRecoveryHold(
  order: WorkOrder,
  pm: WeekPm | null,
  late: boolean,
): WeekPmHold | null {
  if (late) return { kind: "late" };
  if (order.status !== "planned") return { kind: "needs_planning" };
  if (!pm) return { kind: "outside_window" };
  const missingForecast = meterForecastHold(pm);
  if (missingForecast) return missingForecast;
  if (!order.estimated_hours) return { kind: "no_estimate" };
  return null;
}

function standingsOf(input: RecoveryPlanInput): Standing[] {
  const today = siteToday(input.now, input.timeZone);
  const orderOf = new Map(input.orders.map((order) => [order.id, order]));
  const pmOf = new Map(input.pms.map((pm) => [pm.work_order_id, pm]));
  const standings = input.recovery.flatMap((row): Standing[] => {
    const order = orderOf.get(row.work_order.id);
    if (!order) return [];
    const pm = pmOf.get(order.id) ?? null;
    const late = isLate(row, pm, today);
    if (!isBacklogOrder(order) && !(late && order.status === "scheduled"))
      return [];
    return [
      {
        row,
        order,
        pm,
        status: late ? "late" : row.status,
        hold: initialRecoveryHold(order, pm, late),
        onTimeDays: [],
        lastOnTimeDay: null,
      },
    ];
  });
  const open = standings.filter((s) => s.hold === null);
  const groupOf = new Map(
    weekPmGroups(open.flatMap((s) => s.pm ?? [])).flatMap((group) =>
      group.members.map((pm) => [pm.work_order_id, group] as const),
    ),
  );
  const left = weekDaysOf(input.weekStart).filter((day) => day >= today);
  for (const standing of open) {
    const group = groupOf.get(standing.order.id);
    const window = group ? group.shared : (standing.pm?.window ?? null);
    if (group && !window) {
      standing.hold = { kind: "no_shared_window" };
      continue;
    }
    standing.onTimeDays = left.filter(
      (day) => pmPlacementReading({ window }, day) === "on_time",
    );
    standing.lastOnTimeDay = window?.kind === "days" ? window.through : null;
    if (standing.onTimeDays.length === 0)
      standing.hold = { kind: "outside_window" };
  }
  return standings;
}

const STATUS_RANK = { late: 0, at_risk: 1, upcoming: 3 };
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function rankedByRecoveryPriority(
  standings: readonly Standing[],
  criticality: RecoveryPlanInput["criticality"],
): Standing[] {
  const levelOf = ({ order }: Standing) =>
    criticalityLevels.indexOf(
      (order.asset_id && criticality.get(order.asset_id)) || "C",
    );
  const statusOf = ({ status }: Standing) => (status ? STATUS_RANK[status] : 2);
  return [...standings].sort(
    (a, b) =>
      statusOf(a) - statusOf(b) ||
      levelOf(a) - levelOf(b) ||
      compareText(closesOn(a.pm) ?? "9999", closesOn(b.pm) ?? "9999") ||
      a.order.priority - b.order.priority ||
      compareText(a.order.code ?? "", b.order.code ?? "") ||
      compareText(a.order.id, b.order.id),
  );
}

const FINISHED: readonly string[] = ["complete", "closed", "cancelled"];

type OpenSlot = Extract<PlacementPreview, { ok: true }> & { run: Stretch };

/** The slot with `members` in it, or null when its shift has begun or its crew can't take them. */
function openSlot(
  input: RecoveryPlanInput,
  orders: readonly WorkOrder[],
  members: readonly [WorkOrder, ...WorkOrder[]],
  { day, shift_id, crew_id }: Slot,
): OpenSlot | null {
  const { shifts, crews, now, timeZone } = input;
  const preview = previewPlacement({
    order: members,
    day,
    shiftId: shift_id,
    crewId: crew_id,
    shifts,
    crews,
    orders,
  });
  if (
    !preview.ok ||
    preview.overloadedAfter ||
    placementProblem({ order: members[0], crew_id }, preview, crews) !== null
  )
    return null;
  const run = shiftRun(preview.shift, day, timeZone);
  if (!run || run.from <= now) return null;
  const staffed = crew_id
    ? (preview.crew?.member_ids.length ?? 0) > 0
    : !liveCrews(crews).some((crew) => crew.shift_id === shift_id);
  if (!staffed) return null;
  const placing = new Set(members.map((order) => order.id));
  const unknownLoad = orders.some(
    (order) =>
      !placing.has(order.id) &&
      !order.estimated_hours &&
      !FINISHED.includes(order.status) &&
      order.scheduled_day === day &&
      (crew_id
        ? order.crew_id === crew_id
        : order.crew_id === null && order.scheduled_shift_id === shift_id),
  );
  return unknownLoad ? null : { ...preview, run };
}

const HOUR = 3_600_000;

/**
 * Whether the work ends within both its shift and its window, in elapsed
 * hours, so a night when the clocks change has the hours it really has. The
 * crew's other work in the shift counts as done first. A window ends when its
 * last day does at the site.
 */
function finishesOnTime(
  { day, shift, run, members, afterPlanned }: OpenSlot,
  lastOnTimeDay: string | null,
  timeZone: string,
): boolean {
  const opens = run.from.getTime();
  const windowEnd =
    lastOnTimeDay === null
      ? Number.POSITIVE_INFINITY
      : Date.parse(siteDayBoundary(addDays(lastOnTimeDay, 1), timeZone));
  const closes = Math.min(run.to.getTime(), windowEnd);
  const fits = (from: number, hours: number) =>
    from + Math.round(hours * HOUR) <= closes;
  return (
    fits(opens, afterPlanned) &&
    members.every(({ scheduled_start_time: start, estimated_hours }) => {
      if (!start) return true;
      const nextDay = isOvernight(shift) && start < shift.start_time;
      const startDay = nextDay ? addDays(day, 1) : day;
      const from = wallInstant(`${startDay} ${start}`, timeZone).getTime();
      return from >= opens && fits(from, estimated_hours ?? 0);
    })
  );
}

function bestSlot(
  input: RecoveryPlanInput,
  orders: readonly WorkOrder[],
  members: readonly [WorkOrder, ...WorkOrder[]],
  { onTimeDays, lastOnTimeDay }: Standing,
): Slot | null {
  const { weekStart, shifts, crews } = input;
  const week = buildPlannerWeek({ weekStart, orders, shifts, crews });
  const slots = week.rows
    .flatMap((row) => row.cells)
    .flatMap((cell) => {
      if (!cell.shiftId || !onTimeDays.includes(cell.day)) return [];
      const slot: Slot = {
        day: cell.day,
        shift_id: cell.shiftId,
        crew_id: cell.crewId,
      };
      const open = openSlot(input, orders, members, slot);
      return open && finishesOnTime(open, lastOnTimeDay, input.timeZone)
        ? [{ slot, spare: open.availableHours - open.afterPlanned }]
        : [];
    })
    .sort((a, b) => compareText(a.slot.day, b.slot.day) || b.spare - a.spare);
  const own = slots.find(({ slot }) =>
    members.every((order) => order.crew_id && order.crew_id === slot.crew_id),
  );
  return (own ?? slots[0])?.slot ?? null;
}

const withPlaced = (
  orders: readonly WorkOrder[],
  ids: ReadonlySet<string>,
  slot: Slot,
) =>
  orders.map(
    (order): WorkOrder =>
      ids.has(order.id)
        ? {
            ...order,
            status: "scheduled",
            scheduled_day: slot.day,
            scheduled_shift_id: slot.shift_id,
            crew_id: slot.crew_id,
          }
        : order,
  );

/** The week's open PM work in priority order, each with an on-time slot or why it has none. */
export function pmRecoveryPlan(input: RecoveryPlanInput): RecoveryPlanJob[] {
  const standings = rankedByRecoveryPriority(
    standingsOf(input),
    input.criticality,
  );
  const slots = new Map<string, Slot>();
  const tried = new Set<string>();
  let orders = input.orders;
  const place = (members: readonly Standing[]) => {
    const [first, ...rest] = members;
    if (!first) return false;
    const slot = bestSlot(
      input,
      orders,
      [first.order, ...rest.map((s) => s.order)],
      first,
    );
    if (!slot) return false;
    const ids = new Set(members.map((s) => s.order.id));
    for (const id of ids) slots.set(id, slot);
    orders = withPlaced(orders, ids, slot);
    return true;
  };
  for (const standing of standings) {
    if (standing.hold || tried.has(standing.order.id)) continue;
    const key = standing.pm?.group_key;
    const members = key
      ? standings.filter((s) => !s.hold && s.pm?.group_key === key)
      : [standing];
    for (const { order } of members) tried.add(order.id);
    if (!place(members) && members.length > 1)
      for (const member of members) place([member]);
  }
  return standings.map(({ order, pm, status, hold }): RecoveryPlanJob => {
    const slot = slots.get(order.id);
    return {
      work_order_id: order.id,
      code: order.code,
      title: order.title,
      status,
      criticality:
        (order.asset_id && input.criticality.get(order.asset_id)) || null,
      closes_on: closesOn(pm),
      outcome: slot
        ? {
            kind: "slot",
            ...slot,
            shift_name:
              input.shifts.find((s) => s.id === slot.shift_id)?.name ?? "",
            crew_name:
              input.crews.find((c) => c.id === slot.crew_id)?.name ?? null,
          }
        : { kind: "held", reason: hold ?? { kind: "no_open_slot" } },
    };
  });
}

/** Why each placement can't be confirmed now, counting the rows before it. */
export function recoveryPlacementProblems(
  input: RecoveryPlanInput,
  placements: readonly RecoveryPlacement[],
): { work_order_id: string; problem: RecoveryProblem }[] {
  const standings = new Map(standingsOf(input).map((s) => [s.order.id, s]));
  let orders = input.orders;
  return placements.flatMap((placement) => {
    const { work_order_id } = placement;
    const refuse = (problem: RecoveryProblem) => [{ work_order_id, problem }];
    const standing = standings.get(work_order_id);
    if (!standing) return refuse({ kind: "not_open" });
    if (standing.hold) return refuse({ kind: "held", reason: standing.hold });
    if (!standing.onTimeDays.includes(placement.day))
      return refuse({ kind: "held", reason: { kind: "outside_window" } });
    const { scheduled_start_time = standing.order.scheduled_start_time } =
      placement;
    const order = { ...standing.order, scheduled_start_time };
    const open = openSlot(input, orders, [order], placement);
    if (!open) return refuse({ kind: "taken" });
    if (!finishesOnTime(open, standing.lastOnTimeDay, input.timeZone))
      return refuse({ kind: "held", reason: { kind: "no_open_slot" } });
    orders = withPlaced(orders, new Set([work_order_id]), placement);
    return [];
  });
}

/** Whether a placement changes a locked week's plan, the old week's or the new one's, so it needs a reason. */
export function recoveryNeedsReason(
  lockedWeeks: readonly string[],
  order: Pick<
    WorkOrder,
    "scheduled_day" | "scheduled_shift_id" | "crew_id" | "lead_id"
  >,
  to: Omit<RecoveryPlacement, "work_order_id"> & { lead_id?: string | null },
): boolean {
  const unchanged =
    order.scheduled_day === to.day &&
    order.scheduled_shift_id === to.shift_id &&
    order.crew_id === to.crew_id &&
    (to.lead_id === undefined || order.lead_id === to.lead_id);
  return (
    !unchanged &&
    [order.scheduled_day, to.day].some(
      (day) => day !== null && lockedWeeks.includes(weekStartOf(day)),
    )
  );
}

/** The plan as the ordinary Draft week takes it, with the locked weeks it was read against. */
export function recoveryDraftOf(plan: PmRecoverySuggestion): {
  placements: DraftPlacement[];
  held: HeldPm[];
  locked_weeks: string[];
} {
  return {
    locked_weeks: plan.locked_weeks,
    placements: plan.jobs.flatMap(({ work_order_id, outcome }) =>
      outcome.kind === "slot"
        ? [
            {
              work_order_id,
              day: outcome.day,
              shift_id: outcome.shift_id,
              crew_id: outcome.crew_id,
              reason: null,
            },
          ]
        : [],
    ),
    held: plan.jobs.flatMap(({ work_order_id, outcome }) =>
      outcome.kind === "held"
        ? [{ work_order_id, reason: outcome.reason }]
        : [],
    ),
  };
}

/** The week with only the plan's own work in its backlog; scheduled work still counts. */
export function recoveryDraftContext<C extends WeekDraftContext>(
  ctx: C,
  draft: {
    placements: readonly { work_order_id: string }[];
    held: readonly HeldPm[];
  },
): C {
  const mine = new Set(
    [...draft.placements, ...draft.held].map((row) => row.work_order_id),
  );
  return {
    ...ctx,
    orders: ctx.orders.filter(
      (order) => mine.has(order.id) || !isBacklogOrder(order),
    ),
  };
}

/** A job's facts and its suggestion or hold, in the words both apps show. */
export function recoveryPlanLines(
  job: RecoveryPlanJob,
  rank: number,
): { meta: string[]; outcome: string } {
  const { outcome, closes_on, criticality } = job;
  const closes = closes_on && { day: dayLabel(closes_on) };
  return {
    meta: [
      t("session.pm-recovery-plan.priority", { rank }),
      criticality
        ? t("session.pm-recovery-plan.criticality", { level: criticality })
        : t("session.pm-recovery-plan.notScored"),
      ...(closes
        ? [
            job.status === "late"
              ? t("session.pm-recovery-plan.closed", closes)
              : t("session.pm-recovery-plan.closes", closes),
          ]
        : []),
    ],
    outcome:
      outcome.kind === "held"
        ? weekPmHoldText(outcome.reason)
        : t("session.pm-recovery-plan.slot", {
            place: [
              dayLabel(outcome.day),
              outcome.shift_name,
              ...(outcome.crew_name ? [outcome.crew_name] : []),
            ].join(" · "),
          }),
  };
}

function bad(what: string): never {
  throw new Error(`pm recovery plan: ${what}`);
}

const str = (value: unknown, what: string) =>
  typeof value === "string" ? value : bad(what);
const optStr = (value: unknown, what: string) =>
  value === null ? null : str(value, what);
const day = (value: unknown, what: string) =>
  isDay(value) ? value : bad(what);

function readStatus(value: unknown): PmRecoveryStatus | null {
  return value === null ||
    value === "late" ||
    value === "at_risk" ||
    value === "upcoming"
    ? value
    : bad("status");
}

function readLevel(value: unknown): CriticalityLevel | null {
  if (value === null) return null;
  return criticalityLevels.find((level) => level === value) ?? bad("level");
}

function readOutcome(value: unknown, id: string): RecoveryPlanJob["outcome"] {
  if (!isObject(value)) return bad("outcome");
  if (value.kind === "slot")
    return {
      kind: "slot",
      day: day(value.day, "day"),
      shift_id: str(value.shift_id, "shift_id"),
      crew_id: optStr(value.crew_id, "crew_id"),
      shift_name: str(value.shift_name, "shift_name"),
      crew_name: optStr(value.crew_name, "crew_name"),
    };
  const held = heldPmsOf([{ work_order_id: id, reason: value.reason }])?.[0];
  return value.kind === "held" && held
    ? { kind: "held", reason: held.reason }
    : bad("outcome");
}

function readJob(value: unknown): RecoveryPlanJob {
  if (!isObject(value)) return bad("job");
  const id = str(value.work_order_id, "work_order_id");
  return {
    work_order_id: id,
    code: optStr(value.code, "code"),
    title: str(value.title, "title"),
    status: readStatus(value.status),
    criticality: readLevel(value.criticality),
    closes_on:
      value.closes_on === null ? null : day(value.closes_on, "closes_on"),
    outcome: readOutcome(value.outcome, id),
  };
}

/** The plan, checked once where it arrives. Throws on any other shape. */
export function parsePmRecoverySuggestion(body: unknown): PmRecoverySuggestion {
  if (!isObject(body)) return bad("answer");
  return {
    week_start: day(body.week_start, "week_start"),
    today: day(body.today, "today"),
    can_apply:
      typeof body.can_apply === "boolean" ? body.can_apply : bad("can_apply"),
    locked_weeks: Array.isArray(body.locked_weeks)
      ? body.locked_weeks.map((week) => day(week, "locked_weeks"))
      : bad("locked_weeks"),
    jobs: Array.isArray(body.jobs) ? body.jobs.map(readJob) : bad("jobs"),
  };
}
