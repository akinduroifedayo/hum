import {
  type PmRecoveryChange,
  type PmRecoveryConfirm,
  type PmRecoveryRefusal,
  type PmRecoveryReview,
  type PmRecoveryReviewRequest,
  type PmRecoveryReviewRow,
  type PmRecoverySaved,
  pmRecoveryChanged,
} from "./pm-recovery-plan.ts";
import type { PmRecoveryNotice } from "./pm-recovery-plan-copy.ts";
import {
  isClock,
  isDay,
  type SiteCrew,
  type SiteShift,
  shiftsWorkingOn,
} from "./schedule.ts";
import { moveReasonProblem } from "./work-order-lifecycle.ts";

/** Undefined leaves the field as each work order has it; null clears it. */
export type PmRecoveryChoice = string | null | undefined;

export interface PmRecoveryForm {
  lead: PmRecoveryChoice;
  crew: PmRecoveryChoice;
  /** Empty leaves every work order's day, shift and start time. */
  day: string;
  shift: string;
  /** Empty sets no start time. */
  start: string;
}

export const emptyPmRecoveryForm: PmRecoveryForm = {
  lead: undefined,
  crew: undefined,
  day: "",
  shift: "",
  start: "",
};

interface Rota {
  shifts: readonly SiteShift[];
  crews: readonly SiteCrew[];
}

/** The shifts to pick from once a day is set. */
export function pmRecoveryShifts(
  form: Pick<PmRecoveryForm, "day">,
  shifts: readonly SiteShift[],
): SiteShift[] {
  return isDay(form.day) ? shiftsWorkingOn(shifts, form.day) : [];
}

function shiftFor(form: PmRecoveryForm, { shifts, crews }: Rota): string {
  const open = pmRecoveryShifts(form, shifts).map((shift) => shift.id);
  const own = crews.find((crew) => crew.id === form.crew)?.shift_id ?? "";
  return [form.shift, own].find((id) => open.includes(id)) ?? "";
}

export function withPmRecoveryDay(
  form: PmRecoveryForm,
  day: string,
  rota: Rota,
): PmRecoveryForm {
  const next = { ...form, day };
  return day === ""
    ? { ...next, shift: "", start: "" }
    : { ...next, shift: shiftFor(next, rota) };
}

/** A picked crew brings its own shift, once there is a day for it. */
export function withPmRecoveryCrew(
  form: PmRecoveryForm,
  crew: PmRecoveryChoice,
  rota: Rota,
): PmRecoveryForm {
  const own = shiftFor({ ...form, crew, shift: "" }, rota);
  return { ...form, crew, shift: own || form.shift };
}

export function pmRecoveryChangeOf(
  form: PmRecoveryForm,
): PmRecoveryChange | { notice: PmRecoveryNotice } {
  const { lead, crew, day, shift } = form;
  const start = form.start.trim();
  const placed = day !== "" || shift !== "" || start !== "";
  if (placed && (!isDay(day) || shift === ""))
    return { notice: "place_incomplete" };
  if (start !== "" && !isClock(start)) return { notice: "start_invalid" };
  if (lead === undefined && crew === undefined && !placed)
    return { notice: "nothing_set" };
  return {
    kind: "edit",
    ...(lead === undefined ? {} : { lead_id: lead }),
    ...(crew === undefined ? {} : { crew_id: crew }),
    ...(placed
      ? { place: { day, shift_id: shift, start_time: start || null } }
      : {}),
  };
}

export type PmRecoveryAnswered<T> =
  | { kind: "ok"; value: T }
  | { kind: "refused"; refusal: PmRecoveryRefusal }
  | { kind: "unreachable" };

export interface PmRecoveryPlanApi {
  review(
    request: PmRecoveryReviewRequest,
  ): Promise<PmRecoveryAnswered<PmRecoveryReview>>;
  confirm(
    request: PmRecoveryConfirm,
  ): Promise<PmRecoveryAnswered<PmRecoverySaved>>;
}

/** What Hum is doing, by the action that asked for it. */
type PmRecoveryBusy =
  | "review"
  | "review_again"
  | "back"
  | "leave_out"
  | "plan_first"
  | "save";

export interface PmRecoveryPlannerState {
  ids: readonly string[];
  form: PmRecoveryForm;
  step: "form" | "review";
  /** The change under review. */
  change: PmRecoveryChange | null;
  /** Null once an unanswered save leaves the last review in doubt. */
  review: PmRecoveryReview | null;
  reason: string;
  busy: PmRecoveryBusy | null;
  notice: PmRecoveryNotice | null;
  /** The work orders that changed after the Planner reviewed them. */
  stale: readonly string[];
}

export const pmRecoveryBlocked = (
  review: PmRecoveryReview | null,
): PmRecoveryReviewRow[] =>
  review?.rows.filter((row) => row.problem !== null) ?? [];

export const pmRecoveryChanging = (
  review: PmRecoveryReview | null,
): PmRecoveryReviewRow[] => review?.rows.filter(pmRecoveryChanged) ?? [];

/** Blocked rows that only wait for the move from Approved to Planned. */
export const pmRecoveryToPlan = ({
  review,
  change,
}: Pick<PmRecoveryPlannerState, "review" | "change">): PmRecoveryReviewRow[] =>
  change?.kind === "edit" && change.place
    ? pmRecoveryBlocked(review).filter(
        (row) => row.before?.status === "approved",
      )
    : [];

export const pmRecoveryNeedsReason = (review: PmRecoveryReview | null) =>
  pmRecoveryChanging(review).some((row) => row.needs_reason);

export const pmRecoveryMaySave = ({
  review,
  busy,
}: Pick<PmRecoveryPlannerState, "review" | "busy">) =>
  busy === null &&
  pmRecoveryBlocked(review).length === 0 &&
  pmRecoveryChanging(review).length > 0;

const REFUSED_NOTICE: Partial<Record<string, PmRecoveryNotice>> = {
  recovery_changed: "changed",
  recovery_invalid: "invalid",
  reason_required: "reason_required",
};

interface WaitingChange {
  ids: readonly string[];
  change: PmRecoveryChange;
}

export type PmRecoveryPlanner = ReturnType<typeof createPmRecoveryPlanner>;

/**
 * Recovering PM work by hand, one step at a time: fill in the change, read
 * Hum's review of it, then save it whole. Nothing is saved without a review
 * on screen, and a refused save brings the fresh review instead.
 */
export function createPmRecoveryPlanner({
  ids,
  api,
  onSaved,
  onRefused,
}: {
  ids: readonly string[];
  api: PmRecoveryPlanApi;
  /** `finished` is false when the move to Planned was saved and the change it was for comes next. */
  onSaved: (saved: number, finished: boolean) => void;
  /** The site, the role or the session no longer allows this. */
  onRefused: (error: string) => void;
}) {
  let state: PmRecoveryPlannerState = {
    ids,
    form: emptyPmRecoveryForm,
    step: "form",
    change: null,
    review: null,
    reason: "",
    busy: null,
    notice: null,
    stale: [],
  };
  let after: WaitingChange | null = null;
  const listeners = new Set<() => void>();
  const set = (next: Partial<PmRecoveryPlannerState>) => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };

  function refused({ error, review, stale }: PmRecoveryRefusal) {
    if (review)
      set({
        review,
        stale,
        busy: null,
        notice: REFUSED_NOTICE[error] ?? "invalid",
      });
    else if (error === "bad_request")
      set({ busy: null, notice: "review_failed" });
    else {
      set({ busy: null });
      onRefused(error);
    }
  }

  async function check(
    of: readonly string[],
    change: PmRecoveryChange,
    busy: PmRecoveryBusy = "review",
  ) {
    if (state.busy) return;
    set({ busy, notice: null });
    const answer = await api.review({ work_order_ids: [...of], change });
    if (answer.kind === "unreachable")
      set({ busy: null, notice: "review_failed" });
    else if (answer.kind === "refused") refused(answer.refusal);
    else
      set({
        ids: of,
        change,
        review: answer.value,
        step: "review",
        busy: null,
        stale: [],
        notice:
          pmRecoveryBlocked(answer.value).length === 0 &&
          pmRecoveryChanging(answer.value).length === 0
            ? "nothing_changes"
            : null,
      });
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    read: () => state,

    edit(form: PmRecoveryForm) {
      if (!state.busy) set({ form, notice: null });
    },
    setReason: (reason: string) => set({ reason, notice: null }),

    async review() {
      const change = pmRecoveryChangeOf(state.form);
      if ("notice" in change) set({ notice: change.notice });
      else await check(state.ids, change);
    },

    /** Asks for the same change again, as things stand now. */
    async reviewAgain() {
      if (state.change) await check(state.ids, state.change, "review_again");
    },

    async back() {
      if (state.busy) return;
      if (after) {
        const { ids: all, change } = after;
        after = null;
        await check(all, change, "back");
      } else set({ step: "form", notice: null, stale: [] });
    },

    /** Drops the work that can't take the change and reviews the rest. */
    async leaveOut() {
      const blocked = pmRecoveryBlocked(state.review).map(
        (row) => row.work_order.id,
      );
      const rest = state.ids.filter((id) => !blocked.includes(id));
      if (rest.length > 0 && state.change)
        await check(rest, state.change, "leave_out");
    },

    /** Reviews the move to Planned for the Approved work, then comes back to this change. */
    async planFirst() {
      const { ids: all, change, busy } = state;
      const approved = pmRecoveryToPlan(state).map((row) => row.work_order.id);
      if (busy || !change || approved.length === 0) return;
      await check(approved, { kind: "plan" }, "plan_first");
      if (state.change?.kind === "plan") after = { ids: all, change };
    },

    async save() {
      const { review, change, reason } = state;
      if (!review || !change || !pmRecoveryMaySave(state)) return;
      const needed = pmRecoveryNeedsReason(review);
      const problem = needed ? moveReasonProblem(reason) : null;
      if (problem) return set({ notice: `reason_${problem}` });
      set({ busy: "save", notice: null, stale: [] });
      const answer = await api.confirm({
        orders: review.rows.map(({ work_order }) => ({
          work_order_id: work_order.id,
          version: work_order.version,
        })),
        change,
        reason: needed ? reason.trim() : null,
      });
      if (answer.kind === "unreachable")
        return set({ busy: null, review: null, notice: "save_unknown" });
      if (answer.kind === "refused") return refused(answer.refusal);
      const next = after;
      after = null;
      set({ busy: null });
      onSaved(answer.value.saved, next === null);
      if (next) await check(next.ids, next.change);
    },
  };
}
