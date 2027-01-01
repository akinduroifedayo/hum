import { t } from "@hum/i18n/mobile";
import {
  type DraftRow,
  dayLabel,
  editDraftPlacement,
  type HeldPm,
  isoWeekNumber,
  NONE_REJECTED,
  type PlacementPreview,
  type Proposal,
  previewPlacement,
  type RejectedPlacements,
  readinessCheckLabels,
  rejectedLeftReason,
  type SitePerson,
  unmetChecks,
  type WeekDraftContext,
  type WeekPm,
  type WeekPmLines,
  type WorkOrder,
  weekPmHoldText,
  weekPmLines,
} from "@hum/session";
import type { ConfirmPlacement, DraftRowRefusal } from "./week-api.ts";
import {
  capacityText,
  estimateText,
  exactHours,
  overText,
} from "./week-hours.ts";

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
  /** Hum answered, but no placement in it could be used (#1799). */
  | { kind: "rejected"; rejected: RejectedPlacements }
  | {
      kind: "open";
      proposal: Proposal;
      /** Work orders the Planner left in the backlog. */
      left: readonly string[];
      /** PMs Hum left in the backlog, and why (#533). */
      held: readonly HeldPm[];
      /** Rows of the draft Hum couldn't use, and why (#1799). */
      rejected: RejectedPlacements;
      /** Why each row can't be scheduled now, from the last confirm. */
      flags: Readonly<Record<string, string>>;
      edited: boolean;
      editing: string | null;
      confirming: boolean;
      confirmFailed: boolean;
      askDiscard: boolean;
      /** Why a recovery plan changes a locked week, in the Planner's words (#1265). */
      reason: string;
      /** What is wrong with that reason, from the last confirm. */
      reasonProblem: string | null;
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
  | {
      type: "received";
      proposal: Proposal;
      held?: readonly HeldPm[];
      rejected?: RejectedPlacements;
    }
  | { type: "allRejected"; rejected: RejectedPlacements }
  | { type: "nothing" }
  | { type: "failed" }
  | { type: "edit"; id: string | null }
  | { type: "update"; id: string; to: DraftTarget; ctx: WeekDraftContext }
  | { type: "leave"; id: string; ctx: WeekDraftContext }
  | { type: "reason"; text: string }
  | { type: "reasonRefused"; problem: string }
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
        held: action.held ?? [],
        rejected: action.rejected ?? NONE_REJECTED,
        flags: {},
        edited: false,
        editing: null,
        confirming: false,
        confirmFailed: false,
        askDiscard: false,
        reason: "",
        reasonProblem: null,
      };
    case "allRejected":
      return state.kind === "preparing"
        ? { kind: "rejected", rejected: action.rejected }
        : state;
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
    case "reason":
      return {
        ...state,
        reason: action.text,
        reasonProblem: null,
        edited: true,
      };
    case "reasonRefused":
      return { ...state, reasonProblem: action.problem };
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
  /** A PM's reading on its drafted day (#533). */
  reading: WeekPmLines | null;
  /** On the first of PMs placed together: `Drive Motor M-304 · 2 PMs placed together`. */
  groupHead: { text: string; hours: string } | null;
}

export interface LeftRowView {
  order: WorkOrder;
  icon: "crew" | "warning" | "history" | "no-forecast" | "pm-schedule";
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
  intro: t("mobile.work-orders.draft-week.draftCopy.intro.summary"),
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
  rejectedPill: t("mobile.work-orders.draft-week.draftCopy.rejectedPill"),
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

/** The week's PM answer, for the Proposal's readings and groups (#533). */
export interface DraftPms {
  pms: readonly WeekPm[] | null;
  weekStart: string;
  assetName: (assetId: string) => string;
}

export function draftViewOf(
  state: Extract<DraftState, { kind: "open" }>,
  ctx: Pick<WeekDraftContext, "shifts" | "crews"> & {
    people: readonly SitePerson[];
  },
  draftPms: DraftPms | null = null,
): DraftView {
  const { proposal, flags } = state;
  const pmOf = new Map(
    (draftPms?.pms ?? []).map((pm) => [pm.work_order_id, pm]),
  );
  const rows = proposal.rows.map((row): DraftRowView => {
    const lead = ctx.people.find((p) => p.id === row.lead_id);
    const unmet = row.preview.ok ? row.preview.unmetLabels : [];
    const pm = pmOf.get(row.order.id);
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
      hours: estimateText(hoursOf(row)),
      notReady:
        unmet.length > 0
          ? t("mobile.work-orders.draft-week.draftViewOf.rows.notReady", {
              join: unmet.join(", "),
            })
          : null,
      problem: flags[row.order.id] ?? row.invalidReason ?? null,
      reading:
        pm && draftPms
          ? weekPmLines(pm, row.day, { weekStart: draftPms.weekStart })
          : null,
      groupHead: null,
    };
  });
  const flaggedCount = rows.filter((r) => flags[r.row.order.id]).length;
  const hours = proposal.rows.reduce((sum, r) => sum + hoursOf(r), 0);
  const summary = t("mobile.work-orders.draft-week.draftViewOf.summary", {
    length: proposal.rows.length,
    s: s(proposal.rows.length),
    formatHours: exactHours(hours),
  });
  // An edit that moves a PM outside its window recounts this.
  const pmRows = rows.filter((r) => r.reading !== null);
  const inside = pmRows.filter((r) => r.reading?.reading === "on_time").length;
  return {
    title: draftCopy.title,
    summary:
      pmRows.length === 0
        ? summary
        : `${summary} · ${t("mobile.week-pm.insideWindow", { count: inside })}`,
    flagged:
      flaggedCount === 0
        ? null
        : rows.some(
              ({ row }) =>
                !row.valid && flags[row.order.id] === row.invalidReason,
            )
          ? t("mobile.work-orders.draft-week.draftViewOf.needsReview", {
              count: flaggedCount,
            })
          : t("mobile.work-orders.draft-week.draftViewOf.flagged", {
              flaggedCount,
              s: s(flaggedCount),
              value: flaggedCount === 1 ? "it" : "them",
              value2: flaggedCount === 1 ? "it" : "them",
            }),
    rows: placedTogether(
      [
        ...rows.filter((r) => flags[r.row.order.id]),
        ...rows.filter((r) => !flags[r.row.order.id]),
      ],
      pmOf,
      draftPms,
    ),
    left: proposal.leftInBacklog.map((order): LeftRowView => {
      const unmet = unmetChecks(order.readiness);
      if (state.left.includes(order.id))
        return { order, icon: "history", reason: draftCopy.leftByYou };
      const held = state.held.find((h) => h.work_order_id === order.id);
      if (held)
        return {
          order,
          icon:
            held.reason.kind === "no_forecast" ? "no-forecast" : "pm-schedule",
          reason: weekPmHoldText(held.reason),
        };
      const rejected = rejectedLeftReason(state.rejected, order.id);
      if (rejected) return { order, icon: "warning", reason: rejected };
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
 * PMs on one asset drafted onto the same day, shift and crew sit together
 * under one head (PM rule 6), at the first member's place in the list. A
 * route PM carries no group key, so it never joins.
 */
function placedTogether(
  rows: readonly DraftRowView[],
  pmOf: ReadonlyMap<string, WeekPm>,
  draftPms: DraftPms | null,
): DraftRowView[] {
  const keyOf = (view: DraftRowView) => {
    const pm = pmOf.get(view.row.order.id);
    if (!pm?.group_key) return null;
    const { day, shift_id, crew_id } = view.row;
    return `${pm.group_key}|${day}|${shift_id}|${crew_id ?? ""}`;
  };
  const members = new Map<string, DraftRowView[]>();
  for (const view of rows) {
    const key = keyOf(view);
    if (key) members.set(key, [...(members.get(key) ?? []), view]);
  }
  const done = new Set<string>();
  return rows.flatMap((view) => {
    const key = keyOf(view);
    const group = key ? members.get(key) : undefined;
    if (!key || !group || group.length < 2) return [view];
    if (done.has(key)) return [];
    done.add(key);
    const pm = pmOf.get(view.row.order.id);
    const hours = group.reduce((sum, member) => sum + hoursOf(member.row), 0);
    const head = {
      text: t("mobile.week-pm.placedTogether", {
        asset: pm?.asset_id && draftPms ? draftPms.assetName(pm.asset_id) : "",
        count: group.length,
      }),
      hours: `${exactHours(hours)} h`,
    };
    return group.map((member, i) =>
      i === 0 ? { ...member, groupHead: head } : member,
    );
  });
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
  pm: WeekPm | null = null,
): {
  preview: PlacementPreview | null;
  lines: string[];
  /** A PM's reading on the edited day: early or late shows, never blocks (#533). */
  reading: WeekPmLines | null;
} {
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
  if (!order) return { preview: null, lines: [], reading: null };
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
      reading: null,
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
  const capacity = (planned: number) =>
    capacityText(planned, preview.availableHours).replace(" h", "\u00a0h");
  return {
    preview,
    reading: pm ? weekPmLines(pm, to.day, { weekStart: ctx.weekStart }) : null,
    lines: [
      `${preview.crew?.name ?? preview.shift.name} · ${shortDay(preview.day)} · ${capacity(preview.beforePlanned)} → ${capacity(preview.afterPlanned)}`,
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

/** Nothing to draft: no To plan or Planned work waits in the backlog. */
export function hasDraftableWork(backlog: readonly WorkOrder[]): boolean {
  return backlog.some((o) => o.status === "approved" || o.status === "planned");
}

/** The crews a proposal puts over their hours, as exact as the hours are. */
export function overloadsOf(
  overloads: readonly { key: string; day: string; name: string }[],
  proposal: Proposal,
): { key: string; day: string; name: string; hours: string }[] {
  return overloads.map(({ key, day, name }) => {
    const cell = proposal.totals.find(
      (c) => `${c.day}/${c.shiftId}/${c.crewId}` === key,
    );
    const planned = cell?.plannedHours ?? 0;
    const available = cell?.availableHours ?? 0;
    return {
      key,
      day,
      name,
      hours: `${capacityText(planned, available)} · ${overText(planned - available)}`,
    };
  });
}
