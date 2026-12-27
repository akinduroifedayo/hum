import type {
  CloseOutChanges,
  CloseOutCommand,
  PlanChanges,
  ReadinessCheckName,
  TimeEntryInput,
  WorkOrderChanges,
  WorkOrderDetail,
  WorkOrderMove,
} from "@hum/session";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  CloseOutSettingResult,
  CreateWorkOrder,
  DeleteRecordingResult,
  HoldReasonsResult,
  MarkMissingResult,
  PriorityChangeInput,
  PutOnHoldInput,
  SiteWorkOrdersView,
  SubmitApprovalResult,
  WorkOrdersApi,
  WorkOrdersFailure,
  WorkOrdersResult,
} from "../work-orders-api.ts";
import {
  type DetailState,
  detailAfter,
  listAfter,
  withOrder,
} from "../work-orders-model.ts";

export type ListState =
  | { kind: "loading" }
  | { kind: "loaded"; view: SiteWorkOrdersView; at: string }
  | {
      kind: "failed";
      failure: WorkOrdersFailure;
      view: SiteWorkOrdersView | null;
      at: string | null;
    };

export interface WorkOrders {
  list: ListState;
  details: Readonly<Record<string, DetailState>>;
  reload: () => void;
  /** `reload` when no person asked, so it tells them of no rejection. */
  reloadAutomatically: () => void;
  /** Answers once the read is over, with what it read or null. `automatic` when no person asked. */
  loadDetail: (
    id: string,
    automatic?: boolean,
  ) => Promise<WorkOrderDetail | null>;
  submitApproval: (
    id: string,
    approvalId: string,
  ) => Promise<SubmitApprovalResult>;
  create: (
    input: CreateWorkOrder,
  ) => Promise<WorkOrdersResult<WorkOrderDetail>>;
  update: (
    id: string,
    changes: WorkOrderChanges & PlanChanges & { reason?: string },
  ) => Promise<WorkOrdersResult<WorkOrderDetail>>;
  move: (
    id: string,
    move: WorkOrderMove,
  ) => Promise<WorkOrdersResult<WorkOrderDetail>>;
  changePriority: (
    id: string,
    change: PriorityChangeInput,
  ) => Promise<WorkOrdersResult<WorkOrderDetail>>;
  hold: (
    id: string,
    input: PutOnHoldInput,
  ) => Promise<WorkOrdersResult<WorkOrderDetail>>;
  resume: (
    id: string,
    holdId: string,
  ) => Promise<WorkOrdersResult<WorkOrderDetail>>;
  undoHold: (
    id: string,
    holdId: string,
  ) => Promise<WorkOrdersResult<WorkOrderDetail>>;
  logTime: (
    id: string,
    entry: TimeEntryInput,
  ) => Promise<WorkOrdersResult<WorkOrderDetail>>;
  holdReasons: () => Promise<HoldReasonsResult>;
  setReadinessApplies: (
    id: string,
    check: ReadinessCheckName,
    applies: boolean,
  ) => Promise<WorkOrdersResult<WorkOrderDetail>>;
  markReadiness: (
    id: string,
    check: ReadinessCheckName,
    met: boolean,
    note: string | null,
  ) => Promise<WorkOrdersResult<WorkOrderDetail>>;
  /** #162: close-out by hand. */
  editCloseOut: (
    id: string,
    changes: CloseOutChanges,
  ) => Promise<WorkOrdersResult<WorkOrderDetail>>;
  confirmCloseOut: (
    id: string,
    command: CloseOutCommand,
  ) => Promise<WorkOrdersResult<WorkOrderDetail>>;
  /** #165: Try again on a draft Hum couldn't make. */
  retryDraft: (id: string) => Promise<WorkOrdersResult<WorkOrderDetail>>;
  closeOutSetting: () => Promise<CloseOutSettingResult>;
  partSuggestions: (typed: string) => Promise<WorkOrdersResult<string[]>>;
  deleteRecording: (mediaId: string) => Promise<DeleteRecordingResult>;
  markMissing: (mediaId: string, reason: string) => Promise<MarkMissingResult>;
}

export function useWorkOrders({
  api,
  siteId,
  online,
  active,
  refreshProjection,
  watchQueue,
}: {
  api: WorkOrdersApi;
  siteId: string;
  online: boolean;
  active: boolean;
  /** The Planner refreshes its list once at the end of a placement. */
  refreshProjection: boolean;
  watchQueue: boolean;
}): WorkOrders {
  const [list, setList] = useState<ListState>({ kind: "loading" });
  const [details, setDetails] = useState<Record<string, DetailState>>({});
  const site = useRef(siteId);
  const listRequest = useRef(0);
  const pendingList = useRef(0);
  const writeVersion = useRef(0);
  const pendingWrites = useRef(new Map<string, number>());
  site.current = siteId;

  const loadList = useCallback(
    (background: boolean, automatic = false) => {
      const asked = siteId;
      const revision = writeVersion.current;
      const request = ++listRequest.current;
      pendingList.current = request;
      void api
        .list(asked, automatic)
        .then((result) => {
          if (
            site.current !== asked ||
            listRequest.current !== request ||
            (background && revision !== writeVersion.current)
          )
            return;
          const now = new Date().toISOString();
          setList((was) =>
            result.ok
              ? {
                  kind: "loaded",
                  view: listAfter(
                    was.kind === "loading" ? null : was.view,
                    result.value,
                  ),
                  at: now,
                }
              : {
                  kind: "failed",
                  failure: result.error,
                  view: was.kind === "loading" ? null : was.view,
                  at: was.kind === "loading" ? null : was.at,
                },
          );
        })
        .finally(() => {
          if (pendingList.current === request) pendingList.current = 0;
        });
    },
    [api, siteId],
  );

  const reload = useCallback(() => loadList(false), [loadList]);
  const reloadAutomatically = useCallback(
    () => loadList(false, true),
    [loadList],
  );

  // A connection that came back reads again what the person already has.
  const read = useRef<{ online: boolean; load: typeof loadList } | null>(null);
  const loaded = list.kind !== "loading" && list.view !== null;
  const hasList = useRef(loaded);
  hasList.current = loaded;
  useEffect(() => {
    if (!active) {
      read.current = null;
      return;
    }
    const was = read.current;
    read.current = { online, load: loadList };
    const changed = was?.load === loadList && was.online !== online;
    loadList(false, changed && hasList.current);
  }, [active, online, loadList]);

  useEffect(() => {
    if (!active || !online || !watchQueue) return;
    const refresh = (automatic: boolean) => {
      if (
        !document.hidden &&
        !pendingList.current &&
        !pendingWrites.current.get(siteId)
      )
        loadList(true, automatic);
    };
    // Coming back to the tab is the person's own read.
    const back = () => refresh(false);
    const timer = window.setInterval(() => refresh(true), 2000);
    document.addEventListener("visibilitychange", back);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [active, online, watchQueue, loadList, siteId]);

  const settle = useCallback(
    (
      id: string,
      result: WorkOrdersResult<WorkOrderDetail>,
      asked: string,
      fromWrite = false,
    ) => {
      if (site.current !== asked) return;
      const now = new Date().toISOString();
      setDetails((was) => ({
        ...was,
        [id]: detailAfter(was[id], result, now, fromWrite),
      }));
      if (result.ok)
        setList((was) =>
          was.kind === "loaded"
            ? { ...was, view: withOrder(was.view, result.value.work_order) }
            : was,
        );
    },
    [],
  );

  const loadDetail = useCallback(
    (id: string, automatic = false) => {
      const asked = siteId;
      setDetails((was) =>
        was[id] ? was : { ...was, [id]: { kind: "loading" } },
      );
      return api.detail(id, automatic).then((answered) => {
        // An address can pair a work order with another of its reader's sites.
        const result: typeof answered =
          answered.ok && answered.value.work_order.site_id !== asked
            ? { ok: false, error: { error: "not_found" } }
            : answered;
        settle(id, result, asked);
        return result.ok ? result.value : null;
      });
    },
    [api, siteId, settle],
  );

  const answer = useCallback(
    async (
      id: string | null,
      call: Promise<WorkOrdersResult<WorkOrderDetail>>,
      changesBreakIn = false,
    ) => {
      const asked = siteId;
      ++writeVersion.current;
      pendingWrites.current.set(
        asked,
        (pendingWrites.current.get(asked) ?? 0) + 1,
      );
      const result = await call.finally(() => {
        const left = (pendingWrites.current.get(asked) ?? 1) - 1;
        if (left) pendingWrites.current.set(asked, left);
        else pendingWrites.current.delete(asked);
      });
      if (result.ok) {
        settle(result.value.work_order.id, result, asked, true);
        if (changesBreakIn && refreshProjection && site.current === asked)
          reload();
      } else if (id && result.error.error === "not_found") {
        settle(id, result, asked);
      }
      return result;
    },
    [siteId, settle, refreshProjection, reload],
  );

  return {
    list,
    details,
    reload,
    reloadAutomatically,
    loadDetail,
    submitApproval: async (id, approvalId) => {
      const asked = api.submitApproval(id, approvalId);
      const read = asked.then(
        (result): WorkOrdersResult<WorkOrderDetail> =>
          result.ok
            ? { ok: true, value: result.value.detail }
            : result.error.error === "not_found"
              ? { ok: false, error: { error: "not_found" } }
              : { ok: false, error: { error: "server_error", status: 0 } },
      );
      // One that isn't theirs to read any more goes at once.
      await answer(id, read, true);
      return asked;
    },
    create: (input) => answer(null, api.create(siteId, input)),
    update: (id, changes) =>
      answer(id, api.update(id, changes), "scheduled_day" in changes),
    move: (id, move) => answer(id, api.move(id, move), true),
    changePriority: (id, change) => answer(id, api.changePriority(id, change)),
    hold: (id, input) => answer(id, api.hold(id, input), true),
    resume: (id, holdId) => answer(id, api.resume(id, holdId), true),
    undoHold: (id, holdId) => answer(id, api.undoHold(id, holdId), true),
    logTime: (id, entry) => answer(id, api.logTime(id, entry), true),
    holdReasons: () => api.holdReasons(siteId),
    setReadinessApplies: (id, check, applies) =>
      answer(id, api.setReadinessApplies(id, check, applies)),
    markReadiness: (id, check, met, note) =>
      answer(id, api.markReadiness(id, check, met, note)),
    editCloseOut: (id, changes) => answer(id, api.editCloseOut(id, changes)),
    confirmCloseOut: (id, command) =>
      answer(id, api.confirmCloseOut(id, command)),
    retryDraft: (id) => answer(id, api.retryDraft(id)),
    closeOutSetting: () => api.closeOutSetting(siteId),
    partSuggestions: (typed) => api.partSuggestions(siteId, typed),
    deleteRecording: (mediaId) => api.deleteRecording(mediaId),
    markMissing: (mediaId, reason) => api.markMissing(mediaId, reason),
  };
}
