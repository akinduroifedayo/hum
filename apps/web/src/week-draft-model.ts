import { t } from "@hum/i18n/web";
import {
  capacityRatioText,
  checkList,
  type DraftPlacement,
  type DraftRow,
  editDraftPlacement,
  formatHours,
  liveCrews,
  liveShifts,
  type Proposal,
  placementProblem,
  previewPlacement,
  proposeWeekDraft,
  type SiteCrew,
  type SiteShift,
  unmetChecks,
  type WeekDraftContext,
  type WorkOrder,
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
  | {
      kind: "open";
      proposal: Proposal;
      /** The Planner changed a placement, so Cancel asks first. */
      edited: boolean;
      editor: DraftEditor | null;
      /** Rows Hum or the page refused on confirm, by work order, with why. */
      flags: Readonly<Record<string, string>>;
      confirming: boolean;
      problem: string | null;
      askingDiscard: boolean;
    };

export type DraftAction =
  | { type: "start" }
  | { type: "drafted"; placements: DraftPlacement[]; ctx: WeekDraftContext }
  | { type: "failed" }
  /** Stop drafting, dismiss a row, discard the draft, or finish after confirm. */
  | { type: "close" }
  | { type: "edit"; editor: DraftEditor | null }
  | { type: "update"; ctx: WeekDraftContext }
  | { type: "leave"; workOrderId: string; ctx: WeekDraftContext }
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
      if (
        proposal.rows.length === 0 &&
        !proposal.leftInBacklog.some((order) => order.status === "planned")
      )
        return { kind: "nothing" };
      return {
        kind: "open",
        proposal,
        edited: false,
        editor: null,
        flags: {},
        confirming: false,
        problem: null,
        askingDiscard: false,
      };
    }
    case "failed":
      return state.kind === "preparing" ? { kind: "failed" } : state;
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
      return state.edited ? { ...state, askingDiscard: true } : idleDraft;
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
}

export interface LeftView {
  order: WorkOrder;
  icon: "crew" | "warning";
  reason: string;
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
  ctx: { shifts: readonly SiteShift[]; crews: readonly SiteCrew[] },
  people: readonly { id: string; name: string }[],
): DraftSheetView {
  const { proposal, flags } = state;
  const rows = proposal.rows.map((row): DraftRowView => {
    const shift = ctx.shifts.find((s) => s.id === row.shift_id);
    const crew = ctx.crews.find((c) => c.id === row.crew_id);
    const lead = people.find((p) => p.id === row.lead_id);
    const unmet = unmetChecks(row.order.readiness);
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
      hours: `${formatHours(row.order.estimated_hours ?? 0)} h`,
      notReady:
        unmet.length > 0
          ? t("web.week-draft-model.draftSheetOf.rows.notReady", {
              checkList: checkList(unmet),
            })
          : null,
      flag: flags[row.order.id] ?? null,
      invalid: row.valid ? null : (row.invalidReason ?? null),
    };
  });
  const flagged = rows.filter((r) => r.flag !== null);
  const hours = proposal.rows.reduce(
    (sum, row) => sum + (row.order.estimated_hours ?? 0),
    0,
  );
  return {
    summary: words.draftSummary(proposal.rows.length, formatHours(hours)),
    rows: [...flagged, ...rows.filter((r) => r.flag === null)],
    left: proposal.leftInBacklog.map((order) => {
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
    }
  | { ok: false; message: string; availableShifts: SiteShift[] };

/** The editor's target previewed against every other valid row of the Proposal. */
export function editorPreview(
  proposal: Proposal,
  editor: DraftEditor,
  ctx: WeekDraftContext,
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
  };
}
