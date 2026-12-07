import { t } from "@hum/i18n/mobile";
import {
  capacityRatioText,
  type DraftRow,
  dayLabel,
  editDraftPlacement,
  formatHours,
  isoWeekNumber,
  type PlacementPreview,
  type Proposal,
  previewPlacement,
  readinessCheckLabels,
  type SitePerson,
  unmetChecks,
  type WeekDraftContext,
  type WorkOrder,
} from "@hum/session";
import type { ConfirmPlacement, DraftRowRefusal } from "./week-api.ts";

/**
 * Draft week on the phone (#175; WO rule 16, AI rules 1 and 11). Hum's
 * proposal lives here until the Planner confirms it: each edit goes through
 * `editDraftPlacement`, and a confirm the server refuses (409
 * `draft_invalid`) flags its rows and keeps the draft open.
 */

export type DraftState =
  | { kind: "idle" }
  | { kind: "preparing" }
  | { kind: "nothing" }
  | { kind: "failed" }
  | {
      kind: "open";
      proposal: Proposal;
      /** Work orders the Planner left in the backlog. */
      left: readonly string[];
      /** Why each row can't be scheduled now, from the last confirm. */
      flags: Readonly<Record<string, string>>;
      edited: boolean;
      editing: string | null;
      confirming: boolean;
      confirmFailed: boolean;
      askDiscard: boolean;
    };

export interface DraftTarget {
  day: string;
  shiftId: string;
  crewId: string | null;
  leadId?: string | null;
  startTime?: string | null;
}

export type DraftAction =
  | { type: "start" }
  | { type: "stop" }
  | { type: "dismiss" }
  | { type: "received"; proposal: Proposal }
  | { type: "nothing" }
  | { type: "failed" }
  | { type: "edit"; id: string | null }
  | { type: "update"; id: string; to: DraftTarget; ctx: WeekDraftContext }
  | { type: "leave"; id: string; ctx: WeekDraftContext }
  | { type: "confirming" }
  | { type: "refused"; rows: readonly DraftRowRefusal[] }
  | { type: "confirmFailed" }
  | { type: "confirmed" }
  | { type: "cancel" }
  | { type: "keepEditing" }
  | { type: "discard" };

export const idleDraft: DraftState = { kind: "idle" };

export function draftReducer(
  state: DraftState,
  action: DraftAction,
): DraftState {
  switch (action.type) {
    case "start":
      return { kind: "preparing" };
    case "stop":
    case "dismiss":
    case "confirmed":
    case "discard":
      return idleDraft;
    case "received":
      // An answer that arrives after Stop drafting is dropped.
      if (state.kind !== "preparing") return state;
      return {
        kind: "open",
        proposal: action.proposal,
        left: [],
        flags: {},
        edited: false,
        editing: null,
        confirming: false,
        confirmFailed: false,
        askDiscard: false,
      };
    case "nothing":
      return state.kind === "preparing" ? { kind: "nothing" } : state;
    case "failed":
      return state.kind === "preparing" ? { kind: "failed" } : state;
  }
  if (state.kind !== "open") return state;
  const without = (id: string) =>
    Object.fromEntries(Object.entries(state.flags).filter(([k]) => k !== id));
  switch (action.type) {
    case "edit":
      return { ...state, editing: action.id };
    case "update":
      return {
        ...state,
        proposal: editDraftPlacement(
          state.proposal,
          action.id,
          action.to,
          action.ctx,
        ),
        flags: without(action.id),
        edited: true,
        editing: null,
      };
    case "leave":
      return {
        ...state,
        proposal: editDraftPlacement(
          state.proposal,
          action.id,
          null,
          action.ctx,
        ),
        left: [...state.left, action.id],
        flags: without(action.id),
        edited: true,
        editing: null,
      };
    case "confirming":
      return { ...state, confirming: true, confirmFailed: false };
    case "refused": {
      const placed = new Set(state.proposal.rows.map((r) => r.order.id));
      return {
        ...state,
        confirming: false,
        flags: Object.fromEntries(
          action.rows
            .filter((r) => placed.has(r.work_order_id))
            .map((r) => [r.work_order_id, r.reason]),
        ),
      };
    }
    case "confirmFailed":
      return { ...state, confirming: false, confirmFailed: true };
    case "cancel":
      return state.edited ? { ...state, askDiscard: true } : idleDraft;
    case "keepEditing":
      return { ...state, askDiscard: false };
  }
  return state;
}

/**
 * What `Confirm Draft week` does: send every placement, or, when the
 * phone already knows some can't be scheduled, flag them without asking
 * the server.
 */
export function confirmPlanOf(
  proposal: Proposal,
):
  | { kind: "send"; placements: ConfirmPlacement[] }
  | { kind: "flag"; rows: DraftRowRefusal[] } {
  const invalid = proposal.rows.filter((r) => !r.valid);
  if (invalid.length > 0)
    return {
      kind: "flag",
      rows: invalid.map((r) => ({
        work_order_id: r.order.id,
        reason:
          r.invalidReason ??
          t("mobile.work-orders.draft-week.confirmPlanOf.rows.reason"),
      })),
    };
  return {
    kind: "send",
    placements: proposal.rows.map((r) => ({
      work_order_id: r.order.id,
      version: r.order.version,
      day: r.day,
      shift_id: r.shift_id,
      crew_id: r.crew_id,
      ...(r.lead_id === r.order.lead_id ? {} : { lead_id: r.lead_id }),
      ...(r.start_time === r.order.scheduled_start_time
        ? {}
        : { scheduled_start_time: r.start_time }),
    })),
  };
}

const hoursOf = (row: DraftRow) =>
  row.preview.ok ? row.preview.hours : (row.order.estimated_hours ?? 0);

const s = (n: number) => (n === 1 ? "" : "s");

/** `Mon 7`. */
const shortDay = (day: string) =>
  dayLabel(day).split(" ").slice(0, 2).join(" ");

export interface DraftRowView {
  row: DraftRow;
  /** `Mon 7 · Day shift · Crew A · Lead Dana Reyes`. */
  line: string;
  hours: string;
  /** `Not ready · Permit or lockout`, only when a check is unmet. */
  notReady: string | null;
  /** Why it can't be scheduled now; flagged rows come first. */
  problem: string | null;
}

export interface LeftRowView {
  order: WorkOrder;
  icon: "crew" | "warning" | "history";
  reason: string;
}

export interface DraftView {
  title: string;
  summary: string;
  /** Shown at the top after a confirm flagged rows. */
  flagged: string | null;
  rows: DraftRowView[];
  left: LeftRowView[];
}

export const draftCopy = {
  title: t("mobile.work-orders.draft-week.draftCopy.title"),
  marker: t("mobile.work-orders.draft-week.draftCopy.marker"),
  intro: t("mobile.work-orders.draft-week.draftCopy.intro"),
  confirm: t("mobile.work-orders.draft-week.draftCopy.confirm"),
  confirming: t("mobile.work-orders.draft-week.draftCopy.confirming"),
  cancel: t("mobile.work-orders.draft-week.draftCopy.cancel"),
  editPlacement: t("mobile.work-orders.draft-week.draftCopy.editPlacement"),
  leave: t("mobile.work-orders.draft-week.draftCopy.leave"),
  update: t("mobile.work-orders.draft-week.draftCopy.update"),
  proposalOnly: t("mobile.work-orders.draft-week.draftCopy.proposalOnly"),
  drafting: t("mobile.work-orders.draft-week.draftCopy.drafting"),
  stop: t("mobile.work-orders.draft-week.draftCopy.stop"),
  keepPlanning: t("mobile.work-orders.draft-week.draftCopy.keepPlanning"),
  nothing: t("mobile.work-orders.draft-week.draftCopy.nothing"),
  dismiss: t("mobile.work-orders.draft-week.draftCopy.dismiss"),
  failedPill: t("mobile.work-orders.draft-week.draftCopy.failedPill"),
  failedBody: t("mobile.work-orders.draft-week.draftCopy.failedBody"),
  tryAgain: t("mobile.work-orders.draft-week.draftCopy.tryAgain"),
  confirmFailed: t("mobile.work-orders.draft-week.draftCopy.confirmFailed"),
  discardTitle: t("mobile.work-orders.draft-week.draftCopy.discardTitle"),
  keepEditing: t("mobile.work-orders.draft-week.draftCopy.keepEditing"),
  discard: t("mobile.work-orders.draft-week.draftCopy.discard"),
  openBacklog: t("mobile.work-orders.draft-week.draftCopy.openBacklog"),
  day: "Day",
  shiftAndCrew: t("mobile.work-orders.draft-week.draftCopy.shiftAndCrew"),
  lead: t("mobile.work-orders.draft-week.draftCopy.lead"),
  noLead: t("mobile.work-orders.draft-week.draftCopy.noLead"),
  startTime: t("mobile.work-orders.draft-week.draftCopy.startTime"),
  startTimeHelp: t("mobile.work-orders.draft-week.draftCopy.startTimeHelp"),
  invalidStartTime: t(
    "mobile.work-orders.draft-week.draftCopy.invalidStartTime",
  ),
  noCrew: t("mobile.work-orders.draft-week.draftCopy.noCrew"),
  leftByYou: t("mobile.work-orders.draft-week.draftCopy.leftByYou"),
} as const;

export function preparingLine(weekStart: string): string {
  return t("mobile.work-orders.draft-week.preparingLine", {
    marker: draftCopy.marker,
    isoWeekNumber: isoWeekNumber(weekStart),
  });
}

export function draftViewOf(
  state: Extract<DraftState, { kind: "open" }>,
  ctx: Pick<WeekDraftContext, "shifts" | "crews"> & {
    people: readonly SitePerson[];
  },
): DraftView {
  const { proposal, flags } = state;
  const rows = proposal.rows.map((row): DraftRowView => {
    const lead = ctx.people.find((p) => p.id === row.lead_id);
    const unmet = row.preview.ok ? row.preview.unmetLabels : [];
    return {
      row,
      line: [
        shortDay(row.day),
        ctx.shifts.find((x) => x.id === row.shift_id)?.name,
        ctx.crews.find((c) => c.id === row.crew_id)?.name,
        lead
          ? t("mobile.work-orders.draft-week.draftViewOf.rows.line", {
              name: lead.name,
            })
          : null,
        row.start_time,
      ]
        .filter(Boolean)
        .join(" · "),
      hours: `${formatHours(hoursOf(row))} h`,
      notReady:
        unmet.length > 0
          ? t("mobile.work-orders.draft-week.draftViewOf.rows.notReady", {
              join: unmet.join(", "),
            })
          : null,
      problem: flags[row.order.id] ?? null,
    };
  });
  const flaggedCount = rows.filter((r) => r.problem).length;
  const hours = proposal.rows.reduce((sum, r) => sum + hoursOf(r), 0);
  return {
    title: draftCopy.title,
    summary: t("mobile.work-orders.draft-week.draftViewOf.summary", {
      length: proposal.rows.length,
      s: s(proposal.rows.length),
      formatHours: formatHours(hours),
    }),
    flagged:
      flaggedCount === 0
        ? null
        : t("mobile.work-orders.draft-week.draftViewOf.flagged", {
            flaggedCount,
            s: s(flaggedCount),
            value: flaggedCount === 1 ? "it" : "them",
            value2: flaggedCount === 1 ? "it" : "them",
          }),
    rows: [...rows.filter((r) => r.problem), ...rows.filter((r) => !r.problem)],
    left: proposal.leftInBacklog.map((order): LeftRowView => {
      const unmet = unmetChecks(order.readiness);
      if (state.left.includes(order.id))
        return { order, icon: "history", reason: draftCopy.leftByYou };
      if (unmet.length > 0)
        return {
          order,
          icon: "warning",
          reason: t("mobile.work-orders.draft-week.draftViewOf.left.reason", {
            join: unmet.map((c) => readinessCheckLabels[c]).join(", "),
          }),
        };
      return { order, icon: "crew", reason: draftCopy.noCrew };
    }),
  };
}

/**
 * The editor's preview for moving one row: the target cell with every
 * other placement of the proposal counted in, so it reads like the cell
 * will after confirming.
 */
export function editPreviewOf(
  proposal: Proposal,
  id: string,
  to: DraftTarget,
  ctx: WeekDraftContext,
): { preview: PlacementPreview | null; lines: string[] } {
  const others = new Map(
    proposal.rows
      .filter((r) => r.valid && r.order.id !== id)
      .map((r) => [r.order.id, r]),
  );
  const orders = ctx.orders.map((o): WorkOrder => {
    const r = others.get(o.id);
    return r
      ? {
          ...o,
          status: "scheduled",
          scheduled_day: r.day,
          scheduled_shift_id: r.shift_id,
          crew_id: r.crew_id,
        }
      : o;
  });
  const order =
    proposal.rows.find((r) => r.order.id === id)?.order ??
    ctx.orders.find((o) => o.id === id);
  if (!order) return { preview: null, lines: [] };
  const preview = previewPlacement({
    order,
    day: to.day,
    shiftId: to.shiftId,
    crewId: to.crewId,
    shifts: ctx.shifts,
    crews: ctx.crews,
    orders,
  });
  if (!preview.ok)
    return {
      preview,
      lines: [
        preview.message,
        ...(preview.availableShifts.length > 0
          ? [
              t("mobile.work-orders.draft-week.editPreviewOf.lines", {
                join: preview.availableShifts.map((x) => x.name).join(", "),
              }),
            ]
          : []),
      ],
    };
  return {
    preview,
    lines: [
      `${preview.crew?.name ?? preview.shift.name} · ${shortDay(preview.day)} · ${capacityRatioText(preview.beforePlanned, preview.availableHours)} → ${capacityRatioText(preview.afterPlanned, preview.availableHours)}`,
      ...(preview.ready
        ? []
        : [
            t("mobile.work-orders.draft-week.editPreviewOf.lines.2", {
              join: preview.unmetLabels.join(", "),
            }),
          ]),
    ],
  };
}

/** The toast after a confirm. */
export function confirmedText(scheduled: number, left: number): string {
  return t("mobile.work-orders.draft-week.confirmedText", {
    scheduled,
    s: s(scheduled),
    left,
    value: left === 1 ? "stays" : "stay",
  });
}

/** Nothing to draft: no Approved or Planned work waits in the backlog. */
export function hasDraftableWork(backlog: readonly WorkOrder[]): boolean {
  return backlog.some((o) => o.status === "approved" || o.status === "planned");
}
