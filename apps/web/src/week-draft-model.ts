import { t } from "@hum/i18n/web";
import {
  capacityRatioText,
  checkList,
  type DraftPlacement,
  type DraftRow,
  editDraftPlacement,
  estimateText,
  formatHours,
  type HeldPm,
  liveCrews,
  liveShifts,
  NONE_REJECTED,
  type Proposal,
  placementProblem,
  previewPlacement,
  proposeWeekDraft,
  type RejectedPlacements,
  rejectedLeftReason,
  type SiteCrew,
  type SiteShift,
  unmetChecks,
  type WeekDraftContext,
  type WeekPm,
  type WeekPmLines,
  type WorkOrder,
  weekPmHoldText,
  weekPmLines,
} from "@hum/session";
import type { ConfirmPlacement, DraftRowRefusal } from "./week-api.ts";
import { weekCopy as words } from "./week-copy.ts";
import { shortDay } from "./week-model.ts";

/**
 * Draft week on the web (#175): Hum's Proposal lives here until the Planner
 * confirms it. The page holds one `DraftState` and changes it only through
 * `draftReducer`; Hum's 409 `draft_invalid` rows become flags on the rows.
 */

export interface DraftEditor {
  workOrderId: string;
  day: string;
  shiftId: string;
  crewId: string | null;
  leadId: string | null;
  startTime: string | null;
}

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
      left: readonly string[];
      /** PMs Hum left in the backlog, and why (#533). */
      held: readonly HeldPm[];
      /** Rows of the draft Hum couldn't use, and why (#1799). */
      rejected: RejectedPlacements;
      /** The Planner changed a placement, so Cancel asks first. */
      edited: boolean;
      editor: DraftEditor | null;
      /** Rows Hum or the page refused on confirm, by work order, with why. */
      flags: Readonly<Record<string, string>>;
      confirming: boolean;
      problem: string | null;
      askingDiscard: boolean;
      /** Why a recovery plan changes a locked week, in the Planner's words (#1265). */
      reason: string;
      reasonMissing: boolean;
    };

export type DraftAction =
  | { type: "start" }
  | {
      type: "drafted";
      placements: DraftPlacement[];
      held: readonly HeldPm[];
      rejected?: RejectedPlacements;
      ctx: WeekDraftContext;
    }
  | { type: "allRejected"; rejected: RejectedPlacements }
  | { type: "failed" }
  /** Stop drafting, dismiss a row, discard the draft, or finish after confirm. */
  | { type: "close" }
  | { type: "edit"; editor: DraftEditor | null }
  | { type: "update"; ctx: WeekDraftContext }
  | { type: "leave"; workOrderId: string; ctx: WeekDraftContext }
  | { type: "reason"; text: string }
  | { type: "reasonMissing" }
  | { type: "confirming" }
  | { type: "refused"; rows: readonly DraftRowRefusal[] }
  | { type: "confirmFailed" }
  | { type: "cancel" }
  | { type: "keepEditing" };

export const idleDraft: DraftState = { kind: "idle" };

function without(
  flags: Readonly<Record<string, string>>,
  id: string,
): Record<string, string> {
  const { [id]: _, ...rest } = flags;
  return rest;
}

export function draftReducer(
  state: DraftState,
  action: DraftAction,
): DraftState {
  switch (action.type) {
    case "start":
      return state.kind === "open" ? state : { kind: "preparing" };
    case "drafted": {
      // A late answer after Stop drafting changes nothing.
      if (state.kind !== "preparing") return state;
      const proposal = proposeWeekDraft({
        ...action.ctx,
        placements: action.placements,
      });
      const rejected = action.rejected ?? NONE_REJECTED;
      if (
        rejected.total === 0 &&
        proposal.rows.length === 0 &&
        !proposal.leftInBacklog.some((order) => order.status === "planned")
      )
        return { kind: "nothing" };
      return {
        kind: "open",
        proposal,
        held: action.held,
        rejected,
        left: [],
        edited: false,
        editor: null,
        flags: {},
        confirming: false,
        problem: null,
        askingDiscard: false,
        reason: "",
        reasonMissing: false,
      };
    }
    case "failed":
      return state.kind === "preparing" ? { kind: "failed" } : state;
    case "allRejected":
      return state.kind === "preparing"
        ? { kind: "rejected", rejected: action.rejected }
        : state;
    case "close":
      return idleDraft;
  }
  if (state.kind !== "open") return state;
  switch (action.type) {
    case "edit":
      return { ...state, editor: action.editor };
    case "update": {
      const { editor } = state;
      if (!editor) return state;
      return {
        ...state,
        proposal: editDraftPlacement(
          state.proposal,
          editor.workOrderId,
          editor,
          action.ctx,
        ),
        edited: true,
        editor: null,
        flags: without(state.flags, editor.workOrderId),
        problem: null,
      };
    }
    case "leave":
      return {
        ...state,
        left: [...state.left, action.workOrderId],
        proposal: editDraftPlacement(
          state.proposal,
          action.workOrderId,
          null,
          action.ctx,
        ),
        edited: true,
        editor:
          state.editor?.workOrderId === action.workOrderId
            ? null
            : state.editor,
        flags: without(state.flags, action.workOrderId),
        problem: null,
      };
    case "reason":
      return {
        ...state,
        reason: action.text,
        reasonMissing: state.reasonMissing && action.text.trim() === "",
        edited: true,
      };
    case "reasonMissing":
      return { ...state, reasonMissing: true };
    case "confirming":
      return { ...state, confirming: true, problem: null };
    case "refused":
      return {
        ...state,
        confirming: false,
        flags: Object.fromEntries(
          action.rows.map((r) => [r.work_order_id, r.reason]),
        ),
      };
    case "confirmFailed":
      return { ...state, confirming: false, problem: words.confirmFailed };
    case "cancel":
      return state.edited || state.editor !== null
        ? { ...state, askingDiscard: true }
        : idleDraft;
    case "keepEditing":
      return { ...state, askingDiscard: false };
  }
}

/**
 * What Confirm sends, or the rows to flag without asking Hum: a row the
 * page already knows is invalid would only come back refused.
 */
export function confirmRequest(
  proposal: Proposal,
): { placements: ConfirmPlacement[] } | { refused: DraftRowRefusal[] } {
  const refused = proposal.rows.flatMap((row) =>
    row.valid
      ? []
      : [{ work_order_id: row.order.id, reason: row.invalidReason ?? "" }],
  );
  if (refused.length > 0) return { refused };
  return {
    placements: proposal.rows.map((row) => ({
      work_order_id: row.order.id,
      version: row.order.version,
      day: row.day,
      shift_id: row.shift_id,
      crew_id: row.crew_id,
      lead_id: row.lead_id,
      scheduled_start_time: row.start_time,
    })),
  };
}

export interface DraftRowView {
  row: DraftRow;
  /** `Mon 7 · Day shift · Crew A · Lead Dana Reyes`. */
  place: string;
  hours: string;
  /** `Not ready · Permit or lockout`, only while a check is unmet. */
  notReady: string | null;
  /** Why Hum or the page refused it on the last confirm. */
  flag: string | null;
  /** Why it can't be scheduled as it stands, before any confirm. */
  invalid: string | null;
  /** A PM's reading on its drafted day (#533). */
  reading: WeekPmLines | null;
  /** On the first of PMs placed together: `Drive Motor M-304 · 2 PMs placed together`. */
  groupHead: { text: string; hours: string } | null;
}

export interface LeftView {
  order: WorkOrder;
  icon: "crew" | "history" | "warning" | "no-forecast" | "pm-schedule";
  reason: string;
}

/** The week's PM answer, for the Proposal's readings and groups (#533). */
export interface DraftPms {
  pms: readonly WeekPm[] | null;
  assetName: (assetId: string) => string;
}

export interface DraftSheetView {
  summary: string;
  /** Flagged rows first, the rest in Hum's order. */
  rows: DraftRowView[];
  left: LeftView[];
  flagged: number;
}

export function draftSheetOf(
  state: Extract<DraftState, { kind: "open" }>,
  ctx: {
    weekStart: string;
    shifts: readonly SiteShift[];
    crews: readonly SiteCrew[];
  },
  people: readonly { id: string; name: string }[],
  draftPms: DraftPms | null = null,
): DraftSheetView {
  const { proposal, flags } = state;
  const pmOf = new Map(
    (draftPms?.pms ?? []).map((pm) => [pm.work_order_id, pm]),
  );
  const at = { weekStart: ctx.weekStart };
  const rows = proposal.rows.map((row): DraftRowView => {
    const shift = ctx.shifts.find((s) => s.id === row.shift_id);
    const crew = ctx.crews.find((c) => c.id === row.crew_id);
    const lead = people.find((p) => p.id === row.lead_id);
    const unmet = unmetChecks(row.order.readiness);
    const pm = pmOf.get(row.order.id);
    return {
      row,
      place: [
        shortDay(row.day),
        shift?.name,
        crew?.name,
        row.start_time,
        lead ? words.lead(lead.name) : undefined,
      ]
        .filter((part): part is string => Boolean(part))
        .join(" · "),
      hours: estimateText(row.order.estimated_hours ?? 0),
      notReady:
        unmet.length > 0
          ? t("web.week-draft-model.draftSheetOf.rows.notReady", {
              checkList: checkList(unmet),
            })
          : null,
      flag: flags[row.order.id] ?? null,
      invalid: row.valid ? null : (row.invalidReason ?? null),
      reading: pm ? weekPmLines(pm, row.day, at) : null,
      groupHead: null,
    };
  });
  const flagged = rows.filter((r) => r.flag !== null);
  const hours = proposal.rows.reduce(
    (sum, row) => sum + (row.order.estimated_hours ?? 0),
    0,
  );
  const pmRows = rows.filter((r) => r.reading !== null);
  const inside = pmRows.filter((r) => r.reading?.reading === "on_time").length;
  const summary = words.draftSummary(proposal.rows.length, formatHours(hours));
  return {
    summary:
      pmRows.length === 0
        ? summary
        : `${summary} · ${t("web.week-pm.insideWindow", { count: inside })}`,
    rows: placedTogether(
      [...flagged, ...rows.filter((r) => r.flag === null)],
      pmOf,
      draftPms,
    ),
    left: proposal.leftInBacklog.map((order): LeftView => {
      if (state.left.includes(order.id))
        return { order, icon: "history", reason: words.leftByYou };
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
      const unmet = unmetChecks(order.readiness);
      return unmet.length > 0
        ? {
            order,
            icon: "warning",
            reason: t("web.week-draft-model.draftSheetOf.left.reason", {
              checkList: checkList(unmet),
            }),
          }
        : { order, icon: "crew", reason: words.noCrewHours };
    }),
    flagged: flagged.length,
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
    const hours = group.reduce(
      (sum, member) => sum + (member.row.order.estimated_hours ?? 0),
      0,
    );
    const head = {
      text: t("web.week-pm.placedTogether", {
        asset: pm?.asset_id && draftPms ? draftPms.assetName(pm.asset_id) : "",
        count: group.length,
      }),
      hours: `${formatHours(hours)} h`,
    };
    return group.map((member, i) =>
      i === 0 ? { ...member, groupHead: head } : member,
    );
  });
}

/** Every live shift with each of its crews, then the shift with no crew. */
export function shiftCrewChoices(
  shifts: readonly SiteShift[],
  crews: readonly SiteCrew[],
): { shiftId: string; crewId: string | null; label: string }[] {
  const live = liveCrews(crews);
  return liveShifts(shifts).flatMap((shift) => [
    ...live
      .filter((c) => c.shift_id === shift.id)
      .map((c) => ({
        shiftId: shift.id,
        crewId: c.id,
        label: `${c.name} · ${shift.name}`,
      })),
    {
      shiftId: shift.id,
      crewId: null,
      label: `${shift.name} · ${words.noCrew}`,
    },
  ]);
}

export type EditorPreview =
  | {
      ok: true;
      /** `Crew B · Thu 10 · 6 / 12 h → 12 / 12 h`. */
      text: string;
      overloaded: boolean;
      notReady: string | null;
      problem: string | null;
      /** A PM's reading on the edited day: early or late shows, never blocks (#533). */
      reading: WeekPmLines | null;
    }
  | { ok: false; message: string; availableShifts: SiteShift[] };

/** The editor's target previewed against every other valid row of the Proposal. */
export function editorPreview(
  proposal: Proposal,
  editor: DraftEditor,
  ctx: WeekDraftContext,
  pm: WeekPm | null = null,
): EditorPreview | null {
  const order =
    proposal.rows.find((r) => r.order.id === editor.workOrderId)?.order ??
    proposal.leftInBacklog.find((o) => o.id === editor.workOrderId);
  if (!order) return null;
  const others = editDraftPlacement(proposal, order.id, null, ctx);
  const placed = new Map(
    others.rows.filter((r) => r.valid).map((r) => [r.order.id, r]),
  );
  const orders = ctx.orders.map((o) => {
    const row = placed.get(o.id);
    return row
      ? {
          ...o,
          status: "scheduled" as const,
          scheduled_day: row.day,
          scheduled_shift_id: row.shift_id,
          crew_id: row.crew_id,
        }
      : o;
  });
  const preview = previewPlacement({
    order,
    day: editor.day,
    shiftId: editor.shiftId,
    crewId: editor.crewId,
    shifts: ctx.shifts,
    crews: ctx.crews,
    orders,
  });
  if (!preview.ok)
    return {
      ok: false,
      message: preview.message,
      availableShifts: preview.availableShifts,
    };
  const unmet = unmetChecks(order.readiness);
  return {
    ok: true,
    text: [
      preview.crew?.name ?? preview.shift.name,
      shortDay(editor.day),
      `${capacityRatioText(preview.beforePlanned, preview.availableHours)} → ${capacityRatioText(preview.afterPlanned, preview.availableHours)}`,
    ].join(" · "),
    overloaded: preview.overloadedAfter,
    notReady:
      unmet.length > 0
        ? t("web.week-draft-model.editorPreview.notReady", {
            checkList: checkList(unmet),
          })
        : null,
    problem: placementProblem(
      { order, crew_id: editor.crewId },
      preview,
      ctx.crews,
    ),
    reading: pm
      ? weekPmLines(pm, editor.day, { weekStart: ctx.weekStart })
      : null,
  };
}
