import { perLanguage } from "@hum/i18n";
import { t } from "@hum/i18n/session";
import { containsRecordText } from "./labels.ts";
import {
  addDays,
  dayLabel,
  daysBetween,
  isDay,
  isoWeekday,
  isShiftWorkingOn,
  liveCrews,
  liveShifts,
  needsDayAndShift,
  type SiteCrew,
  type SitePerson,
  type SiteShift,
  shiftDurationHours,
  shiftHoursLabel,
  shiftsWorkingOn,
  WEEKDAY_SHORT,
  workingRunsAround,
} from "./schedule.ts";
import {
  type WeekPm,
  type WeekPmDaysWindow,
  weekPmGroups,
} from "./week-pms.ts";
import {
  type ReadinessCheckName,
  readinessCheckLabels,
  unmetChecks,
} from "./work-order-readiness.ts";
import type { WorkOrder } from "./work-orders.ts";

/**
 * Pure Planner's week model (#174; WO rules 2, 7, 16, 24).
 *
 * Groups a site's open unscheduled work into the Backlog, maps scheduled work
 * onto a 7-day Mon–Sun grid of crews within shifts, computes planned vs
 * available hours per cell, crew, day and week, groups PM work orders due
 * the same week on one asset (#533, PM rule 6) without merging their records,
 * and validates/previews placements before explicit confirmation.
 */

export type BacklogReadinessFilter = "all" | "ready" | "not_ready";

export interface PlannerPlaceRef {
  id: string;
  code: string | null;
  name: string;
}

export interface PlannerWeekFilters {
  crewId?: string | null;
  shiftId?: string | null;
  readiness?: BacklogReadinessFilter;
  query?: string;
}

export interface BacklogCard {
  order: WorkOrder;
  hours: number;
  ready: boolean;
  unmet: ReadinessCheckName[];
  unmetLabels: string[];
  /** True when status is `planned` (may confirm directly into `scheduled`). */
  canScheduleDirectly: boolean;
  /** True when status is `approved` (must save as `planned` before scheduling). */
  needsPlanFirst: boolean;
  placeLabel: string;
  /** The week's facts for a PM work order; null for other work, or with no answer. */
  pm: WeekPm | null;
}

/** PM work orders on one asset due the same week, waiting in the backlog (#533). */
export interface BacklogPmGroup {
  kind: "pm_group";
  id: string;
  key: string;
  assetId: string;
  assetCode: string | null;
  assetName: string;
  cards: BacklogCard[];
  pms: WeekPm[];
  /** The days inside every member's window. */
  shared: WeekPmDaysWindow | null;
  hours: number;
}

export type BacklogEntry =
  | { kind: "single"; card: BacklogCard }
  | BacklogPmGroup;

export interface WeekSingleTile {
  kind: "single";
  id: string;
  order: WorkOrder;
  hours: number;
  ready: boolean;
  unmet: ReadinessCheckName[];
  unmetLabels: string[];
  placeLabel: string;
  pm: WeekPm | null;
}

/** PM work orders on one asset due the same week, placed in one cell (#533). */
export interface WeekGroupedPmTile {
  kind: "pm_group";
  id: string;
  key: string;
  assetId: string;
  assetCode: string | null;
  assetName: string;
  orders: WorkOrder[];
  /** Each order's facts, in the order of `orders`. */
  pms: WeekPm[];
  shared: WeekPmDaysWindow | null;
  hours: number;
  ready: boolean;
  unmetLabels: string[];
}

export type WeekTile = WeekSingleTile | WeekGroupedPmTile;

export interface WeekCell {
  day: string;
  rowId: string;
  crewId: string | null;
  shiftId: string | null;
  working: boolean;
  availableHours: number;
  plannedHours: number;
  excessHours: number;
  overloaded: boolean;
  orders: WorkOrder[];
  tiles: WeekTile[];
}

export interface WeekRow {
  id: string;
  crew: SiteCrew | null;
  shift: SiteShift | null;
  name: string;
  shiftLabel: string;
  hoursLabel: string;
  cells: WeekCell[];
  plannedHours: number;
  availableHours: number;
  excessHours: number;
  overloaded: boolean;
}

export interface WeekDaySummary {
  day: string;
  shortWeekday: string;
  dayNumber: number;
  label: string;
  plannedHours: number;
  availableHours: number;
  excessHours: number;
  overloaded: boolean;
}

export interface PlannerWeekModel {
  weekStart: string;
  weekEnd: string;
  weekNumber: number;
  rangeLabel: string;
  days: WeekDaySummary[];
  rows: WeekRow[];
  backlogAll: BacklogCard[];
  backlog: BacklogCard[];
  /** `backlog` with its same-week PM groups as one entry each (#533). */
  backlogEntries: BacklogEntry[];
  backlogHours: number;
  plannedHours: number;
  availableHours: number;
  excessHours: number;
  crewCount: number;
  /** Work is placed this week, also when a filter hides its row. */
  hasPlacedWork: boolean;
  overloadedDays: WeekDaySummary[];
}

export interface DayAgendaCrew {
  rowId: string;
  crew: SiteCrew | null;
  shift: SiteShift | null;
  name: string;
  shiftLabel: string;
  hoursLabel: string;
  plannedHours: number;
  availableHours: number;
  excessHours: number;
  overloaded: boolean;
  tiles: WeekTile[];
}

export interface DayAgendaModel {
  day: WeekDaySummary;
  workingCrews: DayAgendaCrew[];
  offShiftCrews: { id: string; name: string }[];
  offShiftLine: string | null;
}

export type PlacementPreview =
  | {
      ok: false;
      reason: "off_shift" | "no_shift" | "invalid_day";
      message: string;
      workingRuns: string[];
      availableShifts: SiteShift[];
    }
  | {
      ok: true;
      order: WorkOrder;
      /** Every order placed together; `order` is the first. */
      members: WorkOrder[];
      day: string;
      dayLabel: string;
      shift: SiteShift;
      crew: SiteCrew | null;
      hours: number;
      beforePlanned: number;
      afterPlanned: number;
      availableHours: number;
      excessAfter: number;
      overloadedAfter: boolean;
      ready: boolean;
      unmet: ReadinessCheckName[];
      unmetLabels: string[];
      needsPlanFirst: boolean;
      alreadyScheduled: boolean;
    };

const MONTH_SHORT = perLanguage(() => [
  t("session.planner-week.MONTH_SHORT"),
  t("session.planner-week.MONTH_SHORT.2"),
  t("session.planner-week.MONTH_SHORT.3"),
  t("session.planner-week.MONTH_SHORT.4"),
  t("session.planner-week.MONTH_SHORT.5"),
  t("session.planner-week.MONTH_SHORT.6"),
  t("session.planner-week.MONTH_SHORT.7"),
  t("session.planner-week.MONTH_SHORT.8"),
  t("session.planner-week.MONTH_SHORT.9"),
  t("session.planner-week.MONTH_SHORT.10"),
  t("session.planner-week.MONTH_SHORT.11"),
  t("session.planner-week.MONTH_SHORT.12"),
]);

/** Monday (`YYYY-MM-DD`) of the ISO week containing `day`. */
export function weekStartOf(day: string): string {
  return addDays(day, -(isoWeekday(day) - 1));
}

/** Seven chronological calendar days from Monday `weekStart`. */
export function weekDaysOf(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

/** ISO-8601 week number (1–53) for calendar day `day`. */
export function isoWeekNumber(day: string): number {
  const d = new Date(`${day}T00:00:00Z`);
  const weekday = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - weekday);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

/** `Wk 50 · Dec 7–13` or `Wk 53 · Dec 28–Jan 3`. */
export function weekRangeLabel(weekStart: string): string {
  const weekEnd = addDays(weekStart, 6);
  const startMonth = MONTH_SHORT[Number(weekStart.slice(5, 7)) - 1];
  const endMonth = MONTH_SHORT[Number(weekEnd.slice(5, 7)) - 1];
  const startDay = Number(weekStart.slice(8, 10));
  const endDay = Number(weekEnd.slice(8, 10));
  const span =
    startMonth === endMonth
      ? `${startMonth} ${startDay}–${endDay}`
      : `${startMonth} ${startDay}–${endMonth} ${endDay}`;
  return t("session.planner-week.weekRangeLabel", {
    isoWeekNumber: isoWeekNumber(weekStart),
    span,
  });
}

/** Format hours compactly: `12` or `2.5` (never trailing `.0`). */
export function formatHours(hours: number): string {
  const rounded = Math.round(hours * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** An order with no estimate contributes zero to load, but has no duration to display. */
export function estimateText(hours: number, spoken = false): string {
  if (hours <= 0) return t("session.planner-week.noEstimate");
  const count = hours < 0.1 ? hours : Number(formatHours(hours));
  return spoken
    ? t("session.planner-week.spokenEstimate", { count })
    : t("session.planner-week.estimate", { count });
}

/** `14 / 12 h` */
export function capacityRatioText(planned: number, available: number): string {
  return `${formatHours(planned)} / ${formatHours(available)} h`;
}

/** `+2 h` */
export function excessDeltaText(excess: number): string {
  return `+${formatHours(excess)} h`;
}

/** `3 h over` */
export function overCapacityText(excess: number): string {
  return t("session.planner-week.overCapacityText", {
    formatHours: formatHours(excess),
  });
}

/** Combine off-shift crew names into one compact line (`Crews C and D`). */
export function formatOffShiftCrews(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  if (names.length === 1) return names[0] ?? null;
  if (names.length === 2)
    return t("session.planner-week.formatOffShiftCrews", {
      names: String(names[0]),
      names2: String(names[1]),
    });
  return t("session.planner-week.formatOffShiftCrews.2", {
    join: names.slice(0, -1).join(", "),
    at: String(names.at(-1)),
  });
}

function orderHours(order: Pick<WorkOrder, "estimated_hours">): number {
  return typeof order.estimated_hours === "number" &&
    Number.isFinite(order.estimated_hours) &&
    order.estimated_hours > 0
    ? order.estimated_hours
    : 0;
}

/** Count individual orders even when the board combines several PMs in one tile. */
export function cellWorkload(cell: Pick<WeekCell, "orders">) {
  let notReady = 0;
  let unestimated = 0;
  for (const order of cell.orders) {
    if (unmetChecks(order.readiness).length) notReady++;
    if (!orderHours(order)) unestimated++;
  }
  return { notReady, unestimated };
}

/** Only the orders behind the displayed load, including each member of a PM group. */
export function unestimatedWork(
  week: Pick<PlannerWeekModel, "rows">,
  day?: string,
): string | null {
  let count = 0;
  for (const row of week.rows) {
    for (const cell of row.cells) {
      if (day && day !== cell.day) continue;
      for (const order of cell.orders) {
        if (!orderHours(order)) count++;
      }
    }
  }
  return count ? t("session.planner-week.unestimatedWork", { count }) : null;
}

function placeLabelFor(
  order: Pick<WorkOrder, "asset_id" | "location_id">,
  assets: ReadonlyMap<string, PlannerPlaceRef>,
  places: ReadonlyMap<string, PlannerPlaceRef>,
): string {
  if (order.asset_id) {
    const a = assets.get(order.asset_id);
    if (a) return a.code ? `${a.code} · ${a.name}` : a.name;
  }
  const p = places.get(order.location_id);
  if (p) return p.code ? `${p.code} · ${p.name}` : p.name;
  return "";
}

export function isBacklogOrder(
  order: Pick<WorkOrder, "status" | "scheduled_day" | "scheduled_shift_id">,
): boolean {
  if (order.status === "approved" || order.status === "planned") return true;
  if (order.status === "scheduled" && needsDayAndShift(order)) return true;
  return false;
}

export function byBacklogOrder(
  a: Pick<WorkOrder, "id" | "code" | "priority">,
  b: Pick<WorkOrder, "id" | "code" | "priority">,
): number {
  return (
    a.priority - b.priority || (a.code ?? a.id).localeCompare(b.code ?? b.id)
  );
}

export function byStartTime(
  a: Pick<WorkOrder, "id" | "code" | "priority" | "scheduled_start_time">,
  b: Pick<WorkOrder, "id" | "code" | "priority" | "scheduled_start_time">,
): number {
  return (
    (a.scheduled_start_time ?? "99:99").localeCompare(
      b.scheduled_start_time ?? "99:99",
    ) || byBacklogOrder(a, b)
  );
}

function isScheduledOnWeek(
  order: WorkOrder,
  daySet: ReadonlySet<string>,
): boolean {
  if (order.status === "cancelled") return false;
  if (!order.scheduled_day || !order.scheduled_shift_id) return false;
  return daySet.has(order.scheduled_day);
}

function assetName(
  assetId: string,
  assets: ReadonlyMap<string, PlannerPlaceRef>,
): { assetCode: string | null; assetName: string } {
  const asset = assets.get(assetId);
  return {
    assetCode: asset?.code ?? null,
    assetName: asset?.name ?? t("session.planner-week.buildTiles.assetName"),
  };
}

/**
 * Each item alone, or with the others of its same-week PM group (#533) as
 * one entry at the first member's place. Groups come from the PM answer
 * only: with none, every order stands alone.
 */
type Grouped<T> =
  | { kind: "single"; item: T }
  | {
      kind: "group";
      key: string;
      assetId: string;
      items: T[];
      pms: WeekPm[];
      shared: WeekPmDaysWindow | null;
    };

function grouped<T extends { order: WorkOrder }>(
  items: readonly T[],
  pmOf: ReadonlyMap<string, WeekPm>,
): Grouped<T>[] {
  const pms = items.flatMap(({ order }) => pmOf.get(order.id) ?? []);
  const groupOf = new Map<string, ReturnType<typeof weekPmGroups>[number]>();
  for (const group of weekPmGroups(pms))
    for (const member of group.members)
      groupOf.set(member.work_order_id, group);
  const emitted = new Set<string>();
  return items.flatMap((item): Grouped<T>[] => {
    const group = groupOf.get(item.order.id);
    if (!group) return [{ kind: "single" as const, item }];
    if (emitted.has(group.key)) return [];
    emitted.add(group.key);
    const members = items.filter((i) => groupOf.get(i.order.id) === group);
    return [
      {
        kind: "group" as const,
        key: group.key,
        assetId: group.asset_id,
        items: members,
        pms: members.flatMap((m) => pmOf.get(m.order.id) ?? []),
        shared: group.shared,
      },
    ];
  });
}

function buildTiles(
  orders: readonly WorkOrder[],
  assets: ReadonlyMap<string, PlannerPlaceRef>,
  places: ReadonlyMap<string, PlannerPlaceRef>,
  pmOf: ReadonlyMap<string, WeekPm>,
): WeekTile[] {
  return grouped(
    orders.map((order) => ({ order })),
    pmOf,
  ).map((entry): WeekTile => {
    if (entry.kind === "group") {
      const members = entry.items.map((i) => i.order);
      const unmetLabels = [
        ...new Set(
          members.flatMap((m) =>
            unmetChecks(m.readiness).map((c) => readinessCheckLabels[c]),
          ),
        ),
      ];
      return {
        kind: "pm_group",
        id: `pm-group:${entry.key}:${members.map((m) => m.id).join(",")}`,
        key: entry.key,
        assetId: entry.assetId,
        ...assetName(entry.assetId, assets),
        orders: members,
        pms: entry.pms,
        shared: entry.shared,
        hours: members.reduce((sum, m) => sum + orderHours(m), 0),
        ready: unmetLabels.length === 0,
        unmetLabels,
      };
    }
    const o = entry.item.order;
    const unmet = unmetChecks(o.readiness);
    return {
      kind: "single",
      id: o.id,
      order: o,
      hours: orderHours(o),
      ready: unmet.length === 0,
      unmet,
      unmetLabels: unmet.map((c) => readinessCheckLabels[c]),
      placeLabel: placeLabelFor(o, assets, places),
      pm: pmOf.get(o.id) ?? null,
    };
  });
}

export interface BuildPlannerWeekInput {
  weekStart: string;
  orders: readonly WorkOrder[];
  shifts: readonly SiteShift[];
  crews: readonly SiteCrew[];
  people?: readonly SitePerson[];
  assets?: readonly PlannerPlaceRef[];
  places?: readonly PlannerPlaceRef[];
  filters?: PlannerWeekFilters;
  /**
   * The week's PM answer (#533). It alone forms groups and readings; null
   * or absent shows every PM work order as an ordinary tile.
   */
  pms?: readonly WeekPm[] | null;
}

/** Build the complete 7-day planner week grid, totals and backlog. */
export function buildPlannerWeek({
  weekStart,
  orders,
  shifts,
  crews,
  assets = [],
  places = [],
  filters = {},
  pms = null,
}: BuildPlannerWeekInput): PlannerWeekModel {
  const monday = weekStartOf(weekStart);
  const days = weekDaysOf(monday);
  const daySet = new Set(days);
  const weekEnd = days[6] ?? monday;

  const shiftById = new Map(shifts.map((s) => [s.id, s]));
  const assetById = new Map(assets.map((a) => [a.id, a]));
  const placeById = new Map(places.map((p) => [p.id, p]));
  const pmOf = new Map((pms ?? []).map((pm) => [pm.work_order_id, pm]));

  const activeShifts = liveShifts(shifts);
  const activeCrews = liveCrews(crews);

  // Order crews by their shift start_time, then crew name (consistent grid order).
  const orderedCrews = [...activeCrews].sort((a, b) => {
    const sa = a.shift_id ? shiftById.get(a.shift_id) : undefined;
    const sb = b.shift_id ? shiftById.get(b.shift_id) : undefined;
    const ta = sa?.start_time ?? "99:99";
    const tb = sb?.start_time ?? "99:99";
    return ta.localeCompare(tb) || a.name.localeCompare(b.name);
  });

  const weekOrders = orders.filter((o) => isScheduledOnWeek(o, daySet));

  // Build rows: one per active crew, plus shift-only rows if a site has active
  // shifts without crews or scheduled orders targeting a shift with no crew.
  interface RowSpec {
    id: string;
    crew: SiteCrew | null;
    shift: SiteShift | null;
    name: string;
  }
  const rowSpecs: RowSpec[] = [];
  const shiftsWithCrews = new Set<string>();

  for (const crew of orderedCrews) {
    const shift = crew.shift_id ? (shiftById.get(crew.shift_id) ?? null) : null;
    if (shift) shiftsWithCrews.add(shift.id);
    rowSpecs.push({
      id: `crew:${crew.id}`,
      crew,
      shift,
      name: crew.name,
    });
  }

  // Shifts with no crew, or shifts that hold crewless scheduled work orders.
  const crewlessShifts = new Set<string>();
  for (const o of weekOrders) {
    if (!o.crew_id && o.scheduled_shift_id) {
      crewlessShifts.add(o.scheduled_shift_id);
    }
  }
  for (const shift of activeShifts) {
    if (!shiftsWithCrews.has(shift.id) || crewlessShifts.has(shift.id)) {
      rowSpecs.push({
        id: `shift:${shift.id}`,
        crew: null,
        shift,
        name: shiftsWithCrews.has(shift.id)
          ? t("session.planner-week.buildPlannerWeek.name", {
              name: shift.name,
            })
          : shift.name,
      });
    }
  }

  // Apply crew/shift filters.
  const filteredSpecs = rowSpecs.filter((spec) => {
    if (filters.crewId && spec.crew?.id !== filters.crewId) return false;
    if (filters.shiftId && spec.shift?.id !== filters.shiftId) return false;
    return true;
  });

  // Match scheduled orders to rows.
  const rowOrders = new Map<string, WorkOrder[]>();
  for (const spec of rowSpecs) rowOrders.set(spec.id, []);

  for (const order of weekOrders) {
    let placed = false;
    if (order.crew_id) {
      const crewRow = rowOrders.get(`crew:${order.crew_id}`);
      if (crewRow) {
        crewRow.push(order);
        placed = true;
      }
    }
    if (!placed && order.scheduled_shift_id) {
      const shiftRow = rowOrders.get(`shift:${order.scheduled_shift_id}`);
      if (shiftRow) {
        shiftRow.push(order);
        placed = true;
      } else {
        // Fallback: first crew on that shift if no shift-only row exists.
        const fallback = rowSpecs.find(
          (r) => r.shift?.id === order.scheduled_shift_id,
        );
        if (fallback) {
          rowOrders.get(fallback.id)?.push(order);
        }
      }
    }
  }

  const hasPlacedWork = [...rowOrders.values()].some((l) => l.length > 0);

  const dayPlanned = new Array<number>(7).fill(0);
  const dayAvailable = new Array<number>(7).fill(0);

  const rows: WeekRow[] = filteredSpecs.map((spec) => {
    const matched = rowOrders.get(spec.id) ?? [];
    let plannedHours = 0;
    let availableHours = 0;

    const cells: WeekCell[] = days.map((day, idx) => {
      const working = spec.shift ? isShiftWorkingOn(spec.shift, day) : false;
      const cellAvailable =
        working && spec.shift ? shiftDurationHours(spec.shift) : 0;
      const cellOrders = matched
        .filter((o) => o.scheduled_day === day)
        .sort(byStartTime);
      const cellPlanned = cellOrders.reduce((sum, o) => sum + orderHours(o), 0);
      const cellExcess = working
        ? Math.max(0, cellPlanned - cellAvailable)
        : cellPlanned;

      plannedHours += cellPlanned;
      availableHours += cellAvailable;
      dayPlanned[idx] = (dayPlanned[idx] ?? 0) + cellPlanned;
      dayAvailable[idx] = (dayAvailable[idx] ?? 0) + cellAvailable;

      return {
        day,
        rowId: spec.id,
        crewId: spec.crew?.id ?? null,
        shiftId: spec.shift?.id ?? null,
        working,
        availableHours: cellAvailable,
        plannedHours: cellPlanned,
        excessHours: cellExcess,
        overloaded: working && cellPlanned > cellAvailable,
        orders: cellOrders,
        tiles: buildTiles(cellOrders, assetById, placeById, pmOf),
      };
    });

    const excessHours = Math.max(0, plannedHours - availableHours);
    return {
      id: spec.id,
      crew: spec.crew,
      shift: spec.shift,
      name: spec.name,
      shiftLabel:
        spec.shift?.name ??
        t("session.planner-week.buildPlannerWeek.rows.shiftLabel"),
      hoursLabel: spec.shift ? shiftHoursLabel(spec.shift) : "",
      cells,
      plannedHours,
      availableHours,
      excessHours,
      overloaded: plannedHours > availableHours,
    };
  });

  const daySummaries: WeekDaySummary[] = days.map((day, idx) => {
    const planned = dayPlanned[idx] ?? 0;
    const available = dayAvailable[idx] ?? 0;
    const excess = Math.max(0, planned - available);
    return {
      day,
      shortWeekday:
        WEEKDAY_SHORT[isoWeekday(day) - 1] ??
        t("session.planner-week.buildPlannerWeek.daySummaries.shortWeekday"),
      dayNumber: Number(day.slice(8, 10)),
      label: dayLabel(day),
      plannedHours: planned,
      availableHours: available,
      excessHours: excess,
      overloaded: available > 0 && planned > available,
    };
  });

  // Build backlog cards.
  const backlogAll: BacklogCard[] = orders
    .filter(isBacklogOrder)
    .sort(byBacklogOrder)
    .map((order) => {
      const unmet = unmetChecks(order.readiness);
      return {
        order,
        hours: orderHours(order),
        ready: unmet.length === 0,
        unmet,
        unmetLabels: unmet.map((c) => readinessCheckLabels[c]),
        canScheduleDirectly: order.status === "planned",
        needsPlanFirst: order.status === "approved",
        placeLabel: placeLabelFor(order, assetById, placeById),
        pm: pmOf.get(order.id) ?? null,
      };
    });

  const readinessFilter = filters.readiness ?? "all";
  const needle = (filters.query ?? "").trim().toLowerCase();
  const backlog = backlogAll.filter((card) => {
    if (readinessFilter === "ready" && !card.ready) return false;
    if (readinessFilter === "not_ready" && card.ready) return false;
    if (needle) {
      const haystack = [
        card.order.code ?? "",
        card.order.title,
        card.placeLabel,
        ...card.unmetLabels,
      ].join(" ");
      if (!containsRecordText(haystack, needle)) return false;
    }
    return true;
  });

  const totalPlanned = rows.reduce((sum, r) => sum + r.plannedHours, 0);
  const totalAvailable = rows.reduce((sum, r) => sum + r.availableHours, 0);

  return {
    weekStart: monday,
    weekEnd,
    weekNumber: isoWeekNumber(monday),
    rangeLabel: weekRangeLabel(monday),
    days: daySummaries,
    rows,
    backlogAll,
    backlog,
    backlogEntries: grouped(backlog, pmOf).map((entry): BacklogEntry => {
      if (entry.kind === "single") return { kind: "single", card: entry.item };
      return {
        kind: "pm_group",
        id: `pm-group:${entry.key}:${entry.items.map((c) => c.order.id).join(",")}`,
        key: entry.key,
        assetId: entry.assetId,
        ...assetName(entry.assetId, assetById),
        cards: entry.items,
        pms: entry.pms,
        shared: entry.shared,
        hours: entry.items.reduce((sum, c) => sum + c.hours, 0),
      };
    }),
    backlogHours: backlogAll.reduce((sum, c) => sum + c.hours, 0),
    plannedHours: totalPlanned,
    availableHours: totalAvailable,
    excessHours: Math.max(0, totalPlanned - totalAvailable),
    crewCount: rows.length,
    hasPlacedWork,
    overloadedDays: daySummaries.filter((d) => d.overloaded),
  };
}

/** Build the single-day agenda view (used on phones and narrow web). */
export function dayAgendaOf(
  week: PlannerWeekModel,
  selectedDay: string,
): DayAgendaModel {
  const dayIndex = Math.max(
    0,
    week.days.findIndex((d) => d.day === selectedDay),
  );
  const day: WeekDaySummary = week.days[dayIndex] ??
    week.days[0] ?? {
      day: selectedDay,
      shortWeekday:
        WEEKDAY_SHORT[isoWeekday(selectedDay) - 1] ??
        t("session.planner-week.dayAgendaOf.day.shortWeekday"),
      dayNumber: Number(selectedDay.slice(8, 10)),
      label: dayLabel(selectedDay),
      plannedHours: 0,
      availableHours: 0,
      excessHours: 0,
      overloaded: false,
    };
  const workingCrews: DayAgendaCrew[] = [];
  const offShiftCrews: { id: string; name: string }[] = [];

  for (const row of week.rows) {
    const cell = row.cells[dayIndex];
    if (!cell) continue;
    if (cell.working || cell.orders.length > 0) {
      workingCrews.push({
        rowId: row.id,
        crew: row.crew,
        shift: row.shift,
        name: row.name,
        shiftLabel: row.shiftLabel,
        hoursLabel: row.hoursLabel,
        plannedHours: cell.plannedHours,
        availableHours: cell.availableHours,
        excessHours: cell.excessHours,
        overloaded: cell.overloaded,
        tiles: cell.tiles,
      });
    } else {
      offShiftCrews.push({ id: row.id, name: row.name });
    }
  }

  return {
    day,
    workingCrews,
    offShiftCrews,
    offShiftLine: formatOffShiftCrews(offShiftCrews.map((c) => c.name)),
  };
}

/** Pick the best initial day for the agenda: first overloaded day, else today if in week, else Monday. */
export function defaultAgendaDay(
  week: PlannerWeekModel,
  today: string,
): string {
  const overloaded = week.overloadedDays[0];
  if (overloaded) return overloaded.day;
  if (week.days.some((d) => d.day === today)) return today;
  return week.weekStart;
}

export interface PreviewPlacementInput {
  /** One work order, or several placed together (a #533 group). */
  order: WorkOrder | readonly [WorkOrder, ...WorkOrder[]];
  day: string;
  shiftId: string | null;
  crewId: string | null;
  shifts: readonly SiteShift[];
  crews: readonly SiteCrew[];
  orders: readonly WorkOrder[];
}

/**
 * Validate and preview placing or moving a work order, or several together,
 * onto a (day, shift, crew). Several count their estimates summed.
 */
export function previewPlacement({
  order: placing,
  day,
  shiftId,
  crewId,
  shifts,
  crews,
  orders,
}: PreviewPlacementInput): PlacementPreview {
  const members: WorkOrder[] = Array.isArray(placing)
    ? [...placing]
    : [placing as WorkOrder];
  const order = members[0] as WorkOrder;
  const ids = new Set(members.map((m) => m.id));
  if (!isDay(day)) {
    return {
      ok: false,
      reason: "invalid_day",
      message: t("session.planner-week.previewPlacement.message"),
      workingRuns: [],
      availableShifts: [],
    };
  }
  const availableShifts = shiftsWorkingOn(shifts, day);
  const crew = crewId ? (crews.find((c) => c.id === crewId) ?? null) : null;
  const resolvedShiftId = shiftId ?? crew?.shift_id ?? null;
  const shift = resolvedShiftId
    ? (shifts.find((s) => s.id === resolvedShiftId && s.archived_at === null) ??
      null)
    : null;

  if (!shift) {
    return {
      ok: false,
      reason: "no_shift",
      message: t("session.planner-week.previewPlacement.message.2"),
      workingRuns: [],
      availableShifts,
    };
  }

  if (!isShiftWorkingOn(shift, day)) {
    const workingRuns = workingRunsAround(shift, day);
    const runsText =
      workingRuns.length > 0
        ? t("session.planner-week.previewPlacement.runsText.2", {
            join: workingRuns.join(
              t("session.planner-week.previewPlacement.runsText"),
            ),
          })
        : "";
    return {
      ok: false,
      reason: "off_shift",
      message: t("session.planner-week.previewPlacement.message.3", {
        name: shift.name,
        dayLabel: dayLabel(day),
        runsText,
      }),
      workingRuns,
      availableShifts,
    };
  }

  // Compute target cell's current planned hours excluding these orders (if moving within same cell).
  const cellOrders = orders.filter((o) => {
    if (ids.has(o.id)) return false;
    if (o.status === "cancelled") return false;
    if (o.scheduled_day !== day) return false;
    if (crew) return o.crew_id === crew.id;
    return o.crew_id === null && o.scheduled_shift_id === shift.id;
  });

  const existingWithoutOrder = cellOrders.reduce(
    (sum, o) => sum + orderHours(o),
    0,
  );
  const alreadyInCell = (m: WorkOrder) =>
    m.scheduled_day === day &&
    (crew
      ? m.crew_id === crew.id
      : m.crew_id === null && m.scheduled_shift_id === shift.id);
  const hours = members.reduce((sum, m) => sum + orderHours(m), 0);
  const beforePlanned =
    existingWithoutOrder +
    members.reduce((sum, m) => sum + (alreadyInCell(m) ? orderHours(m) : 0), 0);
  const afterPlanned = existingWithoutOrder + hours;
  const availableHours = shiftDurationHours(shift);
  const excessAfter = Math.max(0, afterPlanned - availableHours);
  const unmet = [...new Set(members.flatMap((m) => unmetChecks(m.readiness)))];

  return {
    ok: true,
    order,
    members,
    day,
    dayLabel: dayLabel(day),
    shift,
    crew,
    hours,
    beforePlanned,
    afterPlanned,
    availableHours,
    excessAfter,
    overloadedAfter: afterPlanned > availableHours,
    ready: unmet.length === 0,
    unmet,
    unmetLabels: unmet.map((c) => readinessCheckLabels[c]),
    needsPlanFirst: members.some((m) => m.status === "approved"),
    alreadyScheduled: members.every((m) => m.status === "scheduled"),
  };
}

/** Step a week forward (+1) or backward (-1). */
export function shiftWeek(weekStart: string, deltaWeeks: number): string {
  return addDays(weekStartOf(weekStart), deltaWeeks * 7);
}

/** Days offset from `weekStart` (0–6) or null if outside the week. */
export function dayIndexInWeek(weekStart: string, day: string): number | null {
  const diff = daysBetween(weekStartOf(weekStart), day);
  return diff >= 0 && diff < 7 ? diff : null;
}
