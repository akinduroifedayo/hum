import { t } from "@hum/i18n/session";
import { isObject } from "./parse.ts";
import {
  buildPlannerWeek,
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

/** What the `week_drafts` feature sends: flat lines, no people, no descriptions. */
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

export function weekDraftPayload({
  weekStart,
  orders,
  shifts,
  crews,
}: WeekDraftContext): WeekDraftPayload {
  const week = buildPlannerWeek({ weekStart, orders, shifts, crews });
  return {
    due_pms: [],
    open_work: week.backlogAll
      .filter((card) => draftable(card.order))
      .map(({ order }) =>
        [
          order.id,
          order.code ?? "-",
          order.title,
          workTypeLabels[order.work_type],
          `P${order.priority}`,
          hoursText(order.estimated_hours),
          readinessLine(order.readiness),
        ].join(" | "),
      ),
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

function placementOf(row: unknown): DraftPlacement | null {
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

/** The provider's answer, `{ placements: [...] }`; malformed rows are dropped. */
export function weekDraftOf(body: unknown): DraftPlacement[] | null {
  if (!isObject(body) || !Array.isArray(body.placements)) return null;
  return body.placements.flatMap((row) => {
    const placement = placementOf(row);
    return placement ? [placement] : [];
  });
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
  if (placement.crew_id !== null) {
    const crew = crews.find(
      (c) => c.id === placement.crew_id && c.archived_at === null,
    );
    if (!crew) return t("session.week-draft.placementProblem");
    if (crew.shift_id !== preview.shift.id)
      return t("session.week-draft.placementProblem.2", {
        name: crew.name,
        name2: preview.shift.name,
      });
  }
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
