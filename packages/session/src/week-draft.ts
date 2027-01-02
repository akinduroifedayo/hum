import { t } from "@hum/i18n/session";
import { isObject } from "./parse.ts";
import {
  buildPlannerWeek,
  capacityRatioText,
  formatHours,
  overCapacityText,
  type PlacementPreview,
  previewPlacement,
  weekDaysOf,
} from "./planner-week.ts";
import {
  isDay,
  isoWeekday,
  type SiteCrew,
  type SiteShift,
} from "./schedule.ts";
import {
  pmPlacementReading,
  type WeekPm,
  type WeekPmHold,
  type WeekPmWindow,
  weekPmGroups,
} from "./week-pms.ts";
import { readinessLine, unmetChecks } from "./work-order-readiness.ts";
import { type WorkOrder, workTypeLabels } from "./work-orders.ts";

/**
 * Draft week (#175; WO rule 16, AI rules 1 and 11). Hum's AI proposes
 * placements for the week's backlog; the Planner edits them and confirms.
 * Nothing here schedules anything: a proposal lives on the client until the
 * server's confirm checks each placement against current state.
 */

export interface WeekDraftContext {
  weekStart: string;
  orders: readonly WorkOrder[];
  shifts: readonly SiteShift[];
  crews: readonly SiteCrew[];
}

/**
 * What the `week_drafts` feature sends: flat lines, no people, no descriptions.
 * `due_pms` is each unfinished PM work order due in the week; `open_work`
 * leaves out the PMs a draft can't place.
 */
export interface WeekDraftPayload {
  due_pms: string[];
  open_work: string[];
  crew_hours: string[];
}

export interface DraftPlacement {
  work_order_id: string;
  day: string;
  shift_id: string;
  crew_id: string | null;
  /** Why the AI placed it there; cleared once the Planner moves it. */
  reason: string | null;
  /**
   * The Planner's lead and start time; absent keeps the work order's. The
   * AI never sets them: it sees no people.
   */
  lead_id?: string | null;
  start_time?: string | null;
}

export interface DraftRow {
  order: WorkOrder;
  day: string;
  shift_id: string;
  crew_id: string | null;
  reason: string | null;
  /** The accountable Lead and optional `HH:MM` start the confirm saves. */
  lead_id: string | null;
  start_time: string | null;
  preview: PlacementPreview;
  warnings: string[];
  valid: boolean;
  invalidReason?: string;
}

export interface DraftCellTotal {
  day: string;
  shiftId: string | null;
  crewId: string | null;
  plannedHours: number;
  availableHours: number;
  overloaded: boolean;
}

export interface Proposal {
  rows: DraftRow[];
  /** Backlog work the draft doesn't place. */
  leftInBacklog: WorkOrder[];
  /** Every working cell of the week with the valid rows counted in. */
  totals: DraftCellTotal[];
}

/** The working shifts a draft would overload. Proposal totals already
 * include scheduled work and the locally valid placements exactly once. */
export function draftImpact(
  proposal: Proposal,
  ctx: Pick<WeekDraftContext, "crews" | "shifts">,
  flags: Readonly<Record<string, string>>,
) {
  const touched = new Set<string>();
  let missing = 0;
  let blocked = 0;
  let invalid = 0;
  for (const row of proposal.rows) {
    if (!row.order.estimated_hours) missing++;
    if (!row.valid) invalid++;
    if (!row.valid || flags[row.order.id]) blocked++;
    if (row.valid) touched.add(`${row.day}/${row.shift_id}/${row.crew_id}`);
  }
  const overloads = proposal.totals.flatMap((cell) => {
    const key = `${cell.day}/${cell.shiftId}/${cell.crewId}`;
    if (!cell.overloaded || !touched.has(key)) return [];
    const shift = ctx.shifts.find((s) => s.id === cell.shiftId);
    const crew =
      cell.crewId == null ? null : ctx.crews.find((c) => c.id === cell.crewId);
    return [
      {
        key,
        day: cell.day,
        name: [crew?.name, shift?.name].filter(Boolean).join(" · "),
        load: capacityRatioText(cell.plannedHours, cell.availableHours),
        excess: overCapacityText(cell.plannedHours - cell.availableHours),
      },
    ];
  });
  return {
    overloads,
    review: invalid ? t("session.week-draft.review", { count: invalid }) : null,
    blocked: blocked
      ? t("session.week-draft.blocked", { count: blocked })
      : null,
    unestimated: missing
      ? t("session.planner-week.unestimatedWork", { count: missing })
      : null,
  };
}

export const MAX_DRAFT_REASON_LENGTH = 500;

/** A Monday written `YYYY-MM-DD`. */
export function isWeekStart(value: unknown): value is string {
  return isDay(value) && isoWeekday(value) === 1;
}

/** Only Approved and Planned work can be drafted; Planned alone confirms. */
function draftable(order: WorkOrder): boolean {
  return order.status === "approved" || order.status === "planned";
}

function hoursText(hours: number | null): string {
  return hours === null ? "-" : `${formatHours(hours)} h`;
}

/** A PM the draft leaves in the backlog, and why. */
export interface HeldPm {
  work_order_id: string;
  reason: WeekPmHold;
}

interface DraftPmPlan {
  holds: Map<string, WeekPmHold>;
  /** The days of this week each other draftable PM is on time, a group's shared ones for its members. */
  onTime: Map<string, string[]>;
  groupOf: Map<string, readonly WeekPm[]>;
}

/**
 * Where the draft may put each draftable PM (Approved or Planned, in the
 * backlog): a group is its draftable members, placed on the days inside
 * every member's window.
 */
function draftPmPlan(
  weekStart: string,
  orders: readonly WorkOrder[],
  pms: readonly WeekPm[],
): DraftPmPlan {
  const days = weekDaysOf(weekStart);
  const open = new Set(orders.filter(draftable).map((order) => order.id));
  const mine = pms.filter((pm) => open.has(pm.work_order_id));
  const plan: DraftPmPlan = {
    holds: new Map(),
    onTime: new Map(),
    groupOf: new Map(),
  };
  const onTimeDays = (window: WeekPmWindow | null) =>
    days.filter((day) => pmPlacementReading({ window }, day) === "on_time");
  for (const { members, shared } of weekPmGroups(mine)) {
    const inWeek = onTimeDays(shared);
    for (const { work_order_id: id } of members) {
      if (!shared) plan.holds.set(id, { kind: "no_shared_window" });
      else if (inWeek.length === 0)
        plan.holds.set(id, { kind: "outside_window" });
      else {
        plan.onTime.set(id, inWeek);
        plan.groupOf.set(id, members);
      }
    }
  }
  for (const pm of mine) {
    const id = pm.work_order_id;
    if (plan.holds.has(id) || plan.onTime.has(id)) continue;
    const inWeek = onTimeDays(pm.window);
    if (pm.no_forecast !== null)
      plan.holds.set(id, { kind: "no_forecast", reason: pm.no_forecast });
    else if (inWeek.length === 0)
      plan.holds.set(id, { kind: "outside_window" });
    else plan.onTime.set(id, inWeek);
  }
  return plan;
}

function windowText(window: WeekPmWindow | null): string {
  if (!window) return "-";
  if (window.kind === "ended") return "ended";
  return window.through === null
    ? // i18n-ignore: the provider's payload, not words for a person
      `from ${window.from}`
    : // i18n-ignore: the provider's payload, not words for a person
      `${window.from} to ${window.through}`;
}

function dueLine(
  pm: WeekPm,
  order: WorkOrder,
  groups: ReadonlySet<string>,
): string {
  const reading = pm.due_reading && {
    ...pm.due_reading,
    unit: pm.due_reading.unit ? ` ${pm.due_reading.unit}` : "",
  };
  const points = [
    pm.due_on,
    reading && `${reading.value}${reading.unit}`,
  ].filter((point): point is string => !!point);
  return [
    order.id,
    order.code ?? "-",
    order.title,
    // i18n-ignore: the provider's payload, not words for a person
    points.join(" or ") || "-",
    pm.forecast?.kind === "date" ? pm.forecast.on : "-",
    windowText(pm.window),
    pm.group_key && groups.has(pm.group_key) ? pm.group_key : "-",
    order.scheduled_day ?? "-",
  ].join(" | ");
}

export function weekDraftPayload(
  { weekStart, orders, shifts, crews }: WeekDraftContext,
  pms: readonly WeekPm[],
): WeekDraftPayload {
  const week = buildPlannerWeek({ weekStart, orders, shifts, crews });
  const plan = draftPmPlan(weekStart, orders, pms);
  const byId = new Map(orders.map((order) => [order.id, order]));
  const groups = new Set(weekPmGroups(pms).map((group) => group.key));
  return {
    due_pms: pms.flatMap((pm) => {
      const order = byId.get(pm.work_order_id);
      if (!order || !pm.due_this_week) return [];
      if (order.status === "complete" || order.status === "closed") return [];
      return [dueLine(pm, order, groups)];
    }),
    open_work: week.backlogAll
      .filter((card) => draftable(card.order) && !plan.holds.has(card.order.id))
      .map(({ order }) => {
        const onTime = plan.onTime.get(order.id);
        return [
          order.id,
          order.code ?? "-",
          order.title,
          workTypeLabels[order.work_type],
          `P${order.priority}`,
          hoursText(order.estimated_hours),
          readinessLine(order.readiness),
          ...(onTime
            ? [
                // i18n-ignore: the provider's payload, not words for a person
                `on time ${onTime[0]}${onTime.length > 1 ? ` to ${onTime.at(-1)}` : ""}`,
              ]
            : []),
        ].join(" | ");
      }),
    crew_hours: week.days.flatMap((_, i) =>
      week.rows.flatMap((row) => {
        const cell = row.cells[i];
        if (!cell?.working || !row.shift) return [];
        return [
          [
            cell.day,
            row.shift.id,
            row.shift.name,
            row.crew?.id ?? "-",
            row.crew?.name ?? "-",
            hoursText(cell.availableHours),
            hoursText(cell.plannedHours),
          ].join(" | "),
        ];
      }),
    ),
  };
}

const text = (v: unknown): v is string =>
  typeof v === "string" && v.trim() !== "";

/** One placement as the provider or Hum's own draft answer writes it, or null. */
export function draftPlacementOf(row: unknown): DraftPlacement | null {
  if (!isObject(row)) return null;
  const { work_order_id, day, shift_id, crew_id, reason } = row;
  if (!text(work_order_id) || !isDay(day) || !text(shift_id)) return null;
  if (crew_id !== undefined && crew_id !== null && !text(crew_id)) return null;
  if (reason !== undefined && reason !== null && typeof reason !== "string")
    return null;
  const why = reason?.trim().slice(0, MAX_DRAFT_REASON_LENGTH) || null;
  return {
    work_order_id,
    day,
    shift_id,
    crew_id: crew_id ?? null,
    reason: why,
  };
}

/** Why a row of the provider's answer isn't in the draft. */
const REJECTED_REASONS = [
  /** Not a placement: a field is missing or has the wrong shape. */
  "unreadable",
  /** Its ID is no work order at this site. */
  "unknown_work",
  /** The work order is here, but isn't Approved or Planned. */
  "not_waiting",
  "outside_week",
  /** Its shift or crew ID is none at this site. */
  "unknown_shift",
  /** Another row already places the same work order. */
  "repeated",
] as const;

export type RejectedReason = (typeof REJECTED_REASONS)[number];

/**
 * A row Hum couldn't use. It carries nothing the provider wrote: only where
 * the row stood, and the work order when the ID is exactly one at this site.
 */
export interface RejectedPlacement {
  /** Its position in the provider's answer, from 1. */
  row: number;
  work_order_id: string | null;
  reason: RejectedReason;
}

export interface RejectedPlacements {
  /** Every rejected row, listed or not. */
  total: number;
  /**
   * The first `MAX_REJECTED_ROWS`, and past those the first for each work
   * order the draft leaves waiting, so the backlog can say why.
   */
  rows: RejectedPlacement[];
}

export const MAX_REJECTED_ROWS = 10;

export const NONE_REJECTED: RejectedPlacements = { total: 0, rows: [] };

/**
 * The provider's answer, `{ placements: [...] }`, sorted into the placements
 * to draft, in its order, and the rows Hum can't use; null when it isn't an
 * answer at all. Of several rows for one work order the best is kept: a PM's
 * on-time one, then one that can be scheduled, then the first. A PM's day is
 * left to `draftPmPlacements`, which holds the PM with its own reason.
 */
export function readWeekDraft({
  body,
  pms,
  ...ctx
}: WeekDraftContext & { body: unknown; pms: readonly WeekPm[] }): {
  placements: DraftPlacement[];
  rejected: RejectedPlacements;
} | null {
  if (!isObject(body) || !Array.isArray(body.placements)) return null;
  const { weekStart, orders, shifts, crews } = ctx;
  const days = new Set(weekDaysOf(weekStart));
  const byId = new Map(orders.map((order) => [order.id, order]));
  const shiftIds = new Set(shifts.map((shift) => shift.id));
  const crewIds = new Set(crews.map((crew) => crew.id));
  const plan = draftPmPlan(weekStart, orders, pms);

  const rankOf = (order: WorkOrder, p: DraftPlacement) => {
    const preview = previewPlacement({
      order,
      day: p.day,
      shiftId: p.shift_id,
      crewId: p.crew_id,
      shifts,
      crews,
      orders: [],
    });
    const onTime = plan.onTime.get(order.id)?.includes(p.day) ?? true;
    const fits = placementProblem(
      { order, crew_id: p.crew_id },
      preview,
      crews,
    );
    return (onTime ? 2 : 0) + (fits === null ? 1 : 0);
  };

  const problemOf = (
    placement: DraftPlacement | null,
    order: WorkOrder | undefined,
  ): RejectedReason | null => {
    if (!placement) return "unreadable";
    if (!order) return "unknown_work";
    if (!draftable(order)) return "not_waiting";
    const isPm = plan.onTime.has(order.id) || plan.holds.has(order.id);
    if (!isPm && !days.has(placement.day)) return "outside_week";
    const { shift_id, crew_id } = placement;
    const known =
      shiftIds.has(shift_id) && (crew_id === null || crewIds.has(crew_id));
    return known ? null : "unknown_shift";
  };

  const rejected: RejectedPlacement[] = [];
  const best = new Map<
    string,
    { row: number; rank: number; placement: DraftPlacement }
  >();
  for (const [i, raw] of (body.placements as unknown[]).entries()) {
    const row = i + 1;
    const id = isObject(raw) ? raw.work_order_id : null;
    const order = typeof id === "string" ? byId.get(id) : undefined;
    const placement = draftPlacementOf(raw);
    const reason = problemOf(placement, order);
    if (reason || !placement || !order) {
      rejected.push({
        row,
        work_order_id: order?.id ?? null,
        reason: reason ?? "unreadable",
      });
      continue;
    }
    const rank = rankOf(order, placement);
    const kept = best.get(order.id);
    const wins = !kept || rank > kept.rank;
    if (kept)
      rejected.push({
        row: wins ? kept.row : row,
        work_order_id: order.id,
        reason: "repeated",
      });
    if (wins) best.set(order.id, { row, rank, placement });
  }
  rejected.sort((a, b) => a.row - b.row);

  const explained = new Set<string>();
  const rows = rejected.filter(({ work_order_id: id }, i) => {
    const order = id === null ? undefined : byId.get(id);
    const waits =
      order !== undefined &&
      draftable(order) &&
      !best.has(order.id) &&
      !explained.has(order.id);
    if (waits) explained.add(order.id);
    return waits || i < MAX_REJECTED_ROWS;
  });
  return {
    placements: [...best.values()]
      .sort((a, b) => a.row - b.row)
      .map((kept) => kept.placement),
    rejected: { total: rejected.length, rows },
  };
}

/**
 * `rejected_placements` from Hum's draft answer, or null when it isn't that.
 * A server from before #1799 sends none.
 */
export function rejectedPlacementsOf(v: unknown): RejectedPlacements | null {
  if (v === undefined) return NONE_REJECTED;
  if (!isObject(v) || !Array.isArray(v.rows)) return null;
  const count = (n: unknown): n is number => Number.isInteger(n);
  const rows = v.rows.map((row): RejectedPlacement | null => {
    if (!isObject(row) || !count(row.row)) return null;
    const { work_order_id: id } = row;
    const reason = REJECTED_REASONS.find((known) => known === row.reason);
    if (!reason || (id !== null && !text(id))) return null;
    return { row: row.row, work_order_id: id, reason };
  });
  return count(v.total) && rows.every((row) => row !== null)
    ? { total: v.total, rows }
    : null;
}

const REJECTED_WORDS: Record<RejectedReason, () => string> = {
  unreadable: () => t("session.week-draft.rejected.unreadable"),
  unknown_work: () => t("session.week-draft.rejected.unknownWork"),
  not_waiting: () => t("session.week-draft.rejected.notWaiting"),
  outside_week: () => t("session.week-draft.rejected.outsideWeek"),
  unknown_shift: () => t("session.week-draft.rejected.unknownShift"),
  repeated: () => t("session.week-draft.rejected.repeated"),
};

export interface RejectedRowView {
  row: number;
  /** The work order, when the reader has it. */
  order: WorkOrder | null;
  /** Its title, or `Row 3 of Hum’s draft`. */
  title: string;
  reason: string;
}

/** The rejected rows to list before the plan, and how many more there are. */
export function rejectedRowsView(
  rejected: RejectedPlacements,
  orders: readonly WorkOrder[],
): { title: string; rows: RejectedRowView[]; more: string | null } | null {
  if (rejected.total === 0) return null;
  const rows = rejected.rows.slice(0, MAX_REJECTED_ROWS).map((r) => {
    const order = orders.find((o) => o.id === r.work_order_id) ?? null;
    return {
      row: r.row,
      order,
      title:
        order?.title ?? t("session.week-draft.rejected.row", { row: r.row }),
      reason: REJECTED_WORDS[r.reason](),
    };
  });
  const more = rejected.total - rows.length;
  return {
    title: t("session.week-draft.rejected.title", { count: rejected.total }),
    rows,
    more:
      more > 0 ? t("session.week-draft.rejected.more", { count: more }) : null,
  };
}

/** Why a work order is still in the backlog when its placement was rejected. */
export function rejectedLeftReason(
  rejected: RejectedPlacements,
  workOrderId: string,
): string | null {
  const row = rejected.rows.find((r) => r.work_order_id === workOrderId);
  return row
    ? t("session.week-draft.rejected.left", {
        reason: REJECTED_WORDS[row.reason](),
      })
    : null;
}

/** When no row could be used: how many, and that the week is as it was. */
export function allRejectedText(rejected: RejectedPlacements): string {
  return t("session.week-draft.rejected.all", { count: rejected.total });
}

/**
 * The provider's placements with every PM kept inside its window (AI rule 1),
 * before the proposal is made. A PM with no day, no shared window or no
 * on-time day this week is held; so is one proposed outside its window. A
 * group goes together on the first of its members' placements inside the
 * shared window. Work that isn't a PM passes through unchanged. Placing by
 * hand is not filtered: a person may place a PM outside its window.
 */
export function draftPmPlacements({
  weekStart,
  orders,
  pms,
  placements,
}: {
  weekStart: string;
  orders: readonly WorkOrder[];
  pms: readonly WeekPm[];
  placements: readonly DraftPlacement[];
}): { placements: DraftPlacement[]; held: HeldPm[] } {
  const plan = draftPmPlan(weekStart, orders, pms);
  const held = new Map(plan.holds);
  const onTime = (p: DraftPlacement) =>
    plan.onTime.get(p.work_order_id)?.includes(p.day) === true;
  const picked = new Map<readonly WeekPm[], DraftPlacement>();
  for (const p of placements) {
    const members = plan.groupOf.get(p.work_order_id);
    if (members && onTime(p) && !picked.has(members)) picked.set(members, p);
  }
  const seen = new Set<string>();
  const kept = placements.flatMap((p): DraftPlacement[] => {
    const id = p.work_order_id;
    if (plan.holds.has(id)) return [];
    if (!plan.onTime.has(id)) return [p];
    if (seen.has(id)) return [];
    const members = plan.groupOf.get(id);
    if (!members) {
      seen.add(id);
      if (onTime(p)) return [p];
      held.set(id, { kind: "outside_window" });
      return [];
    }
    for (const member of members) seen.add(member.work_order_id);
    const pick = picked.get(members);
    if (!pick) {
      for (const member of members)
        held.set(member.work_order_id, { kind: "outside_window" });
      return [];
    }
    return members.map((member) => ({
      ...pick,
      work_order_id: member.work_order_id,
    }));
  });
  return {
    placements: kept,
    held: pms.flatMap((pm) => {
      const reason = held.get(pm.work_order_id);
      return reason ? [{ work_order_id: pm.work_order_id, reason }] : [];
    }),
  };
}

/** Why the crew can't take work on `shift`, or on no shift yet when null. */
export function shiftCrewProblem(
  crewId: string | null,
  shift: Pick<SiteShift, "id" | "name"> | null,
  crews: readonly SiteCrew[],
): string | null {
  if (crewId === null) return null;
  const crew = crews.find((c) => c.id === crewId && c.archived_at === null);
  if (!crew) return t("session.week-draft.placementProblem");
  return shift && crew.shift_id !== shift.id
    ? t("session.week-draft.placementProblem.2", {
        name: crew.name,
        name2: shift.name,
      })
    : null;
}

/**
 * Why a placement can't enter the schedule now, or null. The preview judges
 * the day and shift; the crew must be a live crew on that shift; only
 * Planned work is scheduled. Readiness and capacity only warn.
 */
export function placementProblem(
  placement: { order: WorkOrder; crew_id: string | null },
  preview: PlacementPreview,
  crews: readonly SiteCrew[],
): string | null {
  if (!preview.ok) return preview.message;
  const crew = shiftCrewProblem(placement.crew_id, preview.shift, crews);
  if (crew) return crew;
  if (placement.order.status === "approved")
    return t("session.week-draft.placementProblem.3");
  if (placement.order.status !== "planned")
    return t("session.week-draft.placementProblem.4");
  return null;
}

function warningsOf(preview: PlacementPreview): string[] {
  if (!preview.ok) return [];
  const warnings: string[] = [];
  if (unmetChecks(preview.order.readiness).length > 0)
    warnings.push(readinessLine(preview.order.readiness));
  if (preview.overloadedAfter)
    warnings.push(overCapacityText(preview.excessAfter));
  return warnings;
}

/**
 * The proposal for `placements`, each row previewed with the rows before it
 * already counted. Placements for work outside the backlog, on a day outside
 * the week, or repeating a work order are dropped.
 */
export function proposeWeekDraft({
  placements,
  ...ctx
}: WeekDraftContext & { placements: readonly DraftPlacement[] }): Proposal {
  const { weekStart, shifts, crews } = ctx;
  const days = new Set(weekDaysOf(weekStart));
  const backlog = new Map(
    ctx.orders.filter(draftable).map((order) => [order.id, order]),
  );
  const placed = new Set<string>();
  let running = [...ctx.orders];

  const rows: DraftRow[] = placements.flatMap((p) => {
    const order = backlog.get(p.work_order_id);
    if (!order || !days.has(p.day) || placed.has(order.id)) return [];
    placed.add(order.id);
    const preview = previewPlacement({
      order,
      day: p.day,
      shiftId: p.shift_id,
      crewId: p.crew_id,
      shifts,
      crews,
      orders: running,
    });
    const problem = placementProblem(
      { order, crew_id: p.crew_id },
      preview,
      crews,
    );
    if (problem === null)
      running = running.map((o) =>
        o.id === order.id
          ? {
              ...o,
              status: "scheduled",
              scheduled_day: p.day,
              scheduled_shift_id: p.shift_id,
              crew_id: p.crew_id,
            }
          : o,
      );
    return [
      {
        order,
        day: p.day,
        shift_id: p.shift_id,
        crew_id: p.crew_id,
        reason: p.reason,
        lead_id: p.lead_id === undefined ? order.lead_id : p.lead_id,
        start_time:
          p.start_time === undefined
            ? order.scheduled_start_time
            : p.start_time,
        preview,
        warnings: warningsOf(preview),
        valid: problem === null,
        ...(problem === null ? {} : { invalidReason: problem }),
      },
    ];
  });

  const week = buildPlannerWeek({
    weekStart,
    orders: running,
    shifts,
    crews,
  });
  return {
    rows,
    leftInBacklog: week.backlogAll
      .map((card) => card.order)
      .filter((order) => !placed.has(order.id)),
    totals: week.rows.flatMap((row) =>
      row.cells
        .filter((cell) => cell.working)
        .map((cell) => ({
          day: cell.day,
          shiftId: cell.shiftId,
          crewId: cell.crewId,
          plannedHours: cell.plannedHours,
          availableHours: cell.availableHours,
          overloaded: cell.overloaded,
        })),
    ),
  };
}

/**
 * The proposal with one work order moved to `to` (or added from the
 * backlog), or taken out with `to` null, every preview worked out again.
 * A lead or start time `to` leaves out stays as the row had it.
 */
export function editDraftPlacement(
  proposal: Proposal,
  workOrderId: string,
  to: {
    day: string;
    shiftId: string;
    crewId: string | null;
    leadId?: string | null;
    startTime?: string | null;
  } | null,
  ctx: WeekDraftContext,
): Proposal {
  const was = proposal.rows.find((row) => row.order.id === workOrderId);
  const moved: DraftPlacement | null = to && {
    work_order_id: workOrderId,
    day: to.day,
    shift_id: to.shiftId,
    crew_id: to.crewId,
    reason: null,
    lead_id: to.leadId === undefined ? was?.lead_id : to.leadId,
    start_time: to.startTime === undefined ? was?.start_time : to.startTime,
  };
  const placements = proposal.rows.flatMap((row): DraftPlacement[] => {
    if (row.order.id === workOrderId) return moved ? [moved] : [];
    return [
      {
        work_order_id: row.order.id,
        day: row.day,
        shift_id: row.shift_id,
        crew_id: row.crew_id,
        reason: row.reason,
        lead_id: row.lead_id,
        start_time: row.start_time,
      },
    ];
  });
  return proposeWeekDraft({
    ...ctx,
    placements: moved && !was ? [...placements, moved] : placements,
  });
}
