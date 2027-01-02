import { t } from "@hum/i18n/mobile";
import {
  proposeWeekDraft,
  recoveryDraftContext,
  recoveryDraftOf,
  recoveryNeedsReason,
  type WorkOrder,
} from "@hum/session";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { AccessibilityInfo, Platform } from "react-native";
import type { Answer } from "../auth/api.ts";
import { useShellStatus } from "../shell/ui";
import {
  confirmedText,
  confirmPlanOf,
  draftCopy,
  draftReducer,
  hasDraftableWork,
  idleDraft,
} from "./draft-week.ts";
import type { WeekOption } from "./WeekParts";
import type { PhoneWorkOrders } from "./WorkOrdersScreen";
import type { WeekError } from "./week-api.ts";
import {
  moveReasonMessage,
  type WeekAnswer,
  weekActionsOf,
  weekBandOf,
  weekCopy,
} from "./week-lock.ts";

/**
 * The Planner's week controls for locked weeks and Draft week (#175): the
 * lock state and band from the synced rows, the lock and unlock dialogs,
 * the draft and its confirm, the week options a role sees, and the toast.
 */
export function useWeekControls({
  data,
  weekStart,
  backlog,
}: {
  data: PhoneWorkOrders;
  weekStart: string;
  backlog: readonly WorkOrder[];
}) {
  const canSchedule = data.may("planWorkOrders");
  const { connection, syncError } = useShellStatus();
  const api = data.week?.api ?? null;
  const online = connection === "online" && api !== null;
  const [answer, setAnswer] = useState<WeekAnswer | null>(null);
  const weekSource = data.week;
  // data.week is rebuilt each render; revision marks a change in what it reads.
  const lock = useMemo(() => {
    void data.revision;
    return weekSource?.read(weekStart, answer) ?? null;
  }, [data.revision, weekStart, answer]);
  const band = lock ? weekBandOf(lock.view, data.timeZone) : null;
  const lockKind = lock?.view.state.kind ?? "never";
  const [dialog, setDialog] = useState<"lock" | "unlock" | null>(null);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogFailed, setDialogFailed] = useState(false);
  const [changesOpen, setChangesOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [draft, dispatch] = useReducer(draftReducer, idleDraft);
  const draftRequest = useRef<Promise<unknown> | null>(null);
  const stopDraft = () => {
    draftRequest.current = null;
    dispatch({ type: "stop" });
  };
  const [recovery, setRecovery] = useState<ReturnType<
    typeof recoveryDraftOf
  > | null>(null);
  const recovering = useRef(false);
  const [draftAvailable, setDraftAvailable] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // A draft belongs to its week; another week starts with none.
  useEffect(() => {
    void weekStart;
    draftRequest.current = null;
    dispatch({ type: "stop" });
  }, [weekStart]);

  useEffect(() => {
    setDraftAvailable(false);
    if (!api || !canSchedule) return;
    let live = true;
    void api.draftAvailable(weekStart).then((a) => {
      if (live && a.kind === "ok") setDraftAvailable(a.value);
    });
    return () => {
      live = false;
    };
  }, [api, canSchedule, weekStart]);

  useEffect(() => {
    if (!toast) return;
    if (Platform.OS === "ios")
      AccessibilityInfo.announceForAccessibility(toast);
    const timer = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(timer);
  }, [toast]);

  const weekCtx = {
    weekStart,
    orders: data.orders,
    shifts: data.schedule.shifts,
    crews: data.schedule.crews,
  };
  const draftCtx = recovery ? recoveryDraftContext(weekCtx, recovery) : weekCtx;

  const weekCall = async (
    call: () => Promise<Answer<WeekAnswer, WeekError>>,
  ) => {
    setDialogBusy(true);
    setDialogFailed(false);
    const res = await call();
    setDialogBusy(false);
    if (res.kind !== "ok") {
      setDialogFailed(true);
      return;
    }
    setAnswer(res.value);
    setDialog(null);
    data.week?.refresh();
  };

  const startDraft = async () => {
    if (!api) return;
    recovering.current = false;
    dispatch({ type: "start" });
    if (!hasDraftableWork(backlog)) {
      dispatch({ type: "nothing" });
      return;
    }
    const request = api.draft(weekStart);
    draftRequest.current = request;
    const res = await request;
    if (request !== draftRequest.current) return;
    draftRequest.current = null;
    if (res.kind !== "ok" || res.value.kind === "unavailable") {
      dispatch({ type: "failed" });
      return;
    }
    if (res.value.kind === "ai_off") {
      setDraftAvailable(false);
      dispatch({ type: "stop" });
      return;
    }
    if (res.value.kind === "all_rejected") {
      dispatch({ type: "allRejected", rejected: res.value.rejected });
      return;
    }
    setRecovery(null);
    dispatch({
      type: "received",
      proposal: proposeWeekDraft({
        ...weekCtx,
        placements: res.value.placements,
      }),
      held: res.value.held,
      rejected: res.value.rejected,
    });
  };

  const startRecovery = async () => {
    if (!api) return;
    recovering.current = true;
    dispatch({ type: "start" });
    const request = api.recoveryPlan(weekStart);
    draftRequest.current = request;
    const res = await request;
    if (request !== draftRequest.current) return;
    draftRequest.current = null;
    if (res.kind !== "ok" || !res.value.can_apply) {
      dispatch({ type: "failed" });
      return;
    }
    const plan = recoveryDraftOf(res.value);
    if (plan.placements.length === 0) {
      dispatch({ type: "nothing" });
      return;
    }
    setRecovery(plan);
    dispatch({
      type: "received",
      proposal: proposeWeekDraft({
        ...recoveryDraftContext(weekCtx, plan),
        placements: plan.placements,
      }),
      held: plan.held,
    });
  };
  const retryDraft = () =>
    recovering.current ? startRecovery() : startDraft();

  /** The recovery plan changes a locked week, so Confirm asks why. */
  const needsReason =
    recovery !== null &&
    draft.kind === "open" &&
    draft.proposal.rows.some((row) =>
      recoveryNeedsReason(recovery.locked_weeks, row.order, row),
    );

  const confirmDraft = async () => {
    if (draft.kind !== "open") return;
    if (!api) {
      dispatch({ type: "confirmFailed" });
      return;
    }
    const plan = confirmPlanOf(draft.proposal);
    if (plan.kind === "flag") {
      dispatch({ type: "refused", rows: plan.rows });
      return;
    }
    const problem = needsReason ? moveReasonMessage(draft.reason) : null;
    if (problem) {
      dispatch({ type: "reasonRefused", problem });
      return;
    }
    const reason = needsReason ? draft.reason.trim() : null;
    dispatch({ type: "confirming" });
    const res = await (recovery
      ? api.confirmRecovery(weekStart, plan.placements, reason)
      : api.confirm(weekStart, plan.placements));
    if (res.kind === "ok") {
      dispatch({ type: "confirmed" });
      data.week?.refresh();
      setToast(confirmedText(res.value.scheduled, res.value.left_in_backlog));
      return;
    }
    if (res.kind === "refused" && res.error.error === "recovery_taken") {
      dispatch({ type: "stop" });
      data.week?.refresh();
      setToast(t("mobile.pm-recovery-plan.taken"));
      return;
    }
    if (res.kind === "refused" && res.error.error === "reason_required") {
      dispatch({ type: "stop" });
      data.week?.refresh();
      setToast(t("mobile.pm-recovery-plan.locked"));
      return;
    }
    if (res.kind === "refused" && "rows" in res.error) {
      dispatch({ type: "refused", rows: res.error.rows });
      return;
    }
    dispatch({ type: "confirmFailed" });
  };

  const actions = weekActionsOf({
    mayLock: data.may("lockWeek"),
    mayPlan: canSchedule,
    online,
    state: lockKind,
    draftAvailable,
    changeCount: lock?.view.changeCount ?? 0,
  });
  const options: WeekOption[] = [
    ...(actions.draftWeek
      ? [
          {
            id: "draft" as const,
            label:
              draft.kind === "preparing"
                ? draftCopy.drafting
                : weekCopy.draftWeek,
            icon: "planner-week" as const,
            disabled: draft.kind === "preparing",
          },
        ]
      : []),
    ...(actions.lock
      ? [
          {
            id: "lock" as const,
            label: weekCopy.lockWeek,
            icon: "lock" as const,
          },
        ]
      : []),
    ...(actions.unlock
      ? [
          {
            id: "unlock" as const,
            label: weekCopy.unlockWeek,
            icon: "lock" as const,
          },
        ]
      : []),
    ...(actions.changes !== null
      ? [
          {
            id: "changes" as const,
            label: `${weekCopy.changes} · ${actions.changes}`,
            icon: "history" as const,
          },
        ]
      : []),
  ];
  const optionsNote = actions.offlineNote ? weekCopy.needsConnection : null;
  const pickOption = (id: WeekOption["id"]) => {
    setOptionsOpen(false);
    if (id === "draft") void startDraft();
    else if (id === "changes") setChangesOpen(true);
    else {
      setDialogFailed(false);
      setDialog(id);
    }
  };
  // Android's More opens the sheet; iOS's More is the pull-down itself.
  const openOptions = () => setOptionsOpen(true);

  return {
    api,
    lock,
    band,
    reportFailed: syncError !== null && lockKind !== "never" && band === null,
    lockKind,
    dialog,
    setDialog,
    dialogBusy,
    dialogFailed,
    setDialogFailed,
    weekCall,
    changesOpen,
    setChangesOpen,
    optionsOpen,
    setOptionsOpen,
    draft,
    dispatch,
    draftCtx,
    needsReason,
    startRecovery,
    retryDraft,
    stopDraft,
    confirmDraft,
    toast,
    setToast,
    options,
    optionsNote,
    pickOption,
    openOptions,
  };
}
