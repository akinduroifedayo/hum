import {
  allRejectedText,
  creditedWords,
  draftImpact,
  isoWeekNumber,
  recoveryDraftContext,
  recoveryDraftOf,
  recoveryNeedsReason,
  rejectedRowsView,
  type SiteCrew,
  type SiteShift,
  type WeekDraftContext,
  type WeekPm,
  type WorkOrder,
  weekDaysOf,
} from "@hum/session";
import { Fragment, useEffect, useReducer, useRef, useState } from "react";
import { Badge } from "@/badge.tsx";
import { Select } from "@/select.tsx";
import { TimeField } from "@/time-field.tsx";
import { WordsBy } from "../people/WordsBy.tsx";
import { plannerWeekCopy } from "../planner-week-copy.ts";
import { Icon } from "../shell/Icon.tsx";
import type { WeekApi } from "../week-api.ts";
import { weekCopy as words } from "../week-copy.ts";
import {
  confirmRequest,
  type DraftAction,
  type DraftEditor,
  type DraftPms,
  type DraftRowView,
  type DraftState,
  draftReducer,
  draftSheetOf,
  editorPreview,
  idleDraft,
  type LeftView,
  shiftCrewChoices,
} from "../week-draft-model.ts";
import { shortDay } from "../week-model.ts";
import { ProposalMark } from "./BreakIn.tsx";
import { PmReading } from "./WeekPmTiles.tsx";
import { WeekSheet } from "./WeekSheet.tsx";

/** Draft week's one state and the requests that move it. Nothing is stored on Hum until confirm. */
export function useDraftWeek({
  api,
  siteId,
  ctx,
  onUnavailable,
  onRefused,
  onConfirmed,
  onHandOff,
}: {
  api: WeekApi;
  siteId: string;
  ctx: WeekDraftContext;
  /** Hum answered `ai_off`: hide Draft week. */
  onUnavailable: () => void;
  onRefused: () => void;
  onConfirmed: (scheduled: number, left: number) => void;
  /**
   * Since a recovery plan was reviewed, its work or slot went elsewhere or its
   * week was locked. None was saved, and the Planner places it by hand (#1265).
   */
  onHandOff: (why: "recovery_taken" | "reason_required") => void;
}) {
  const [state, dispatch] = useReducer(draftReducer, idleDraft);
  const [recovery, setRecovery] = useState<ReturnType<
    typeof recoveryDraftOf
  > | null>(null);
  const recovering = useRef(false);
  const latest = useRef(ctx);
  latest.current = ctx;
  const abort = useRef<AbortController | null>(null);

  // Another week or site drops the draft; the committed schedule is untouched.
  useEffect(() => {
    abort.current?.abort();
    dispatch({ type: "close" });
  }, [siteId, ctx.weekStart]);

  const begin = (fromRecovery: boolean) => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    recovering.current = fromRecovery;
    dispatch({ type: "start" });
    return controller;
  };

  const start = async () => {
    const controller = begin(false);
    const res = await api.draft(siteId, ctx.weekStart, controller.signal);
    if (controller.signal.aborted) return;
    if (!res.ok) {
      if (res.error.error === "role_refused") onRefused();
      dispatch({ type: "failed" });
      return;
    }
    if (res.value.placements === null) {
      if (res.value.reason === "ai_off") {
        onUnavailable();
        dispatch({ type: "close" });
      } else if (res.value.reason === "all_rejected")
        dispatch({ type: "allRejected", rejected: res.value.rejected });
      else dispatch({ type: "failed" });
      return;
    }
    setRecovery(null);
    dispatch({
      type: "drafted",
      placements: res.value.placements,
      held: res.value.held_pms,
      rejected: res.value.rejected,
      ctx: latest.current,
    });
  };

  const startRecovery = async () => {
    const controller = begin(true);
    const res = await api.recoveryPlan(
      siteId,
      ctx.weekStart,
      controller.signal,
    );
    if (controller.signal.aborted) return;
    if (!res.ok || !res.value.can_apply) {
      if (res.ok || res.error.error === "role_refused") onRefused();
      dispatch({ type: "failed" });
      return;
    }
    const plan = recoveryDraftOf(res.value);
    setRecovery(plan);
    dispatch({
      type: "drafted",
      ...plan,
      ctx: recoveryDraftContext(latest.current, plan),
    });
  };

  const close = () => {
    abort.current?.abort();
    dispatch({ type: "close" });
  };

  const needsReason =
    recovery !== null &&
    state.kind === "open" &&
    state.proposal.rows.some((row) =>
      recoveryNeedsReason(recovery.locked_weeks, row.order, row),
    );

  const confirm = async () => {
    if (
      state.kind !== "open" ||
      state.confirming ||
      state.editor ||
      state.askingDiscard
    )
      return;
    const request = confirmRequest(state.proposal);
    if ("refused" in request) {
      dispatch({ type: "refused", rows: request.refused });
      return;
    }
    const reason = needsReason ? state.reason.trim() : null;
    if (reason === "") {
      dispatch({ type: "reasonMissing" });
      return;
    }
    dispatch({ type: "confirming" });
    const { placements } = request;
    const res = await (recovery
      ? api.confirmRecovery(siteId, ctx.weekStart, placements, reason)
      : api.confirmDraft(siteId, ctx.weekStart, placements));
    if (res.ok) {
      dispatch({ type: "close" });
      onConfirmed(res.value.scheduled, res.value.left_in_backlog);
      return;
    }
    if (res.error.error === "draft_invalid") {
      dispatch({ type: "refused", rows: res.error.rows });
      return;
    }
    const why = res.error.error;
    if (why === "recovery_taken" || why === "reason_required") {
      dispatch({ type: "close" });
      onHandOff(why);
      return;
    }
    if (why === "role_refused") onRefused();
    dispatch({ type: "confirmFailed" });
  };

  return {
    state,
    dispatch,
    /** The week the Proposal is built on; a recovery plan leaves other backlog work out. */
    ctx: recovery ? recoveryDraftContext(ctx, recovery) : ctx,
    /** The plan changes a locked week, so Confirm asks why. */
    needsReason,
    start,
    startRecovery,
    retry: () => (recovering.current ? startRecovery() : start()),
    close,
    confirm,
  };
}

/** D1, nothing to draft, D5 and a draft that couldn't be used: the hairline Proposal row under the header. */
export function DraftWeekRow({
  state,
  weekStart,
  onStop,
  onRetry,
}: {
  state: DraftState;
  weekStart: string;
  onStop: () => void;
  onRetry: () => void;
}) {
  if (state.kind === "preparing")
    return (
      <div className="wk-proposal-row" role="status">
        <ProposalMark />
        <span className="wk-static-spinner" aria-hidden="true" />
        <span>{words.draftingRow(isoWeekNumber(weekStart))}</span>
        <span className="wk-meta">{words.keepPlanning}</span>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onStop}
        >
          {words.stopDrafting}
        </button>
      </div>
    );
  if (state.kind === "nothing")
    return (
      <div className="wk-proposal-row" role="status">
        <ProposalMark />
        <span>{words.nothingToDraft}</span>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onStop}
        >
          {words.dismiss}
        </button>
      </div>
    );
  if (state.kind === "failed" || state.kind === "rejected")
    return (
      <div className="wk-proposal-row" role="alert">
        <Badge color="redline">
          {state.kind === "failed" ? words.draftFailed : words.draftRejected}
        </Badge>
        <span className="wk-meta">
          {state.kind === "failed"
            ? words.draftFailedBody
            : allRejectedText(state.rejected)}
        </span>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onRetry}
        >
          {words.tryAgain}
        </button>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onStop}
        >
          {words.dismiss}
        </button>
      </div>
    );
  return null;
}

type DraftPerson = { id: string; name: string };

function PlacementEditor({
  editor,
  state,
  ctx,
  pm,
  people,
  workers,
  dispatch,
}: {
  editor: DraftEditor;
  pm: WeekPm | null;
  state: Extract<DraftState, { kind: "open" }>;
  ctx: WeekDraftContext;
  people: readonly DraftPerson[];
  workers: readonly DraftPerson[];
  dispatch: (action: DraftAction) => void;
}) {
  const choices = shiftCrewChoices(ctx.shifts, ctx.crews);
  const preview = editorPreview(state.proposal, editor, ctx, pm);
  const set = (change: Partial<DraftEditor>) =>
    dispatch({ type: "edit", editor: { ...editor, ...change } });
  const id = `wk-edit-${editor.workOrderId}`;
  const firstField = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const field = firstField.current;
    field?.focus({ preventScroll: true });
    field?.closest(".wk-placement")?.scrollIntoView({ block: "start" });
  }, []);
  const currentLead =
    editor.leadId && !workers.some((worker) => worker.id === editor.leadId)
      ? people.find((person) => person.id === editor.leadId)
      : null;
  return (
    <div className="wk-editor">
      <label className="hum-field">
        <span className="hum-label">{words.dayLabel}</span>
        <Select
          className="hum-input"
          ref={firstField}
          value={editor.day}
          onChange={(e) => set({ day: e.target.value })}
        >
          {weekDaysOf(ctx.weekStart).map((day) => (
            <option key={day} value={day}>
              {shortDay(day)}
            </option>
          ))}
        </Select>
      </label>
      <label className="hum-field">
        <span className="hum-label">{words.shiftAndCrew}</span>
        <Select
          className="hum-input"
          value={`${editor.shiftId}|${editor.crewId ?? ""}`}
          onChange={(e) => {
            const [shiftId = "", crewId = ""] = e.target.value.split("|");
            set({ shiftId, crewId: crewId || null });
          }}
        >
          {choices.map((c) => (
            <option
              key={`${c.shiftId}|${c.crewId ?? ""}`}
              value={`${c.shiftId}|${c.crewId ?? ""}`}
            >
              {c.label}
            </option>
          ))}
        </Select>
      </label>
      <label className="hum-field">
        <span className="hum-label">{plannerWeekCopy.leadLabel}</span>
        <Select
          className="hum-input"
          value={editor.leadId ?? ""}
          onChange={(e) => set({ leadId: e.target.value || null })}
        >
          <option value="">{plannerWeekCopy.noLead}</option>
          {currentLead ? (
            <option value={currentLead.id}>{currentLead.name}</option>
          ) : null}
          {workers.map((worker) => (
            <option key={worker.id} value={worker.id}>
              {worker.name}
            </option>
          ))}
        </Select>
      </label>
      <label className="hum-field">
        <span className="hum-label">{plannerWeekCopy.startTimeLabel}</span>
        <TimeField
          value={editor.startTime ?? ""}
          onChange={(e) => set({ startTime: e.target.value || null })}
        />
      </label>
      {preview?.ok ? (
        <div className="wk-editor-preview" id={`${id}-preview`}>
          <span className={`wk-figures${preview.overloaded ? " is-over" : ""}`}>
            {preview.text}
          </span>
          {preview.reading ? <PmReading {...preview.reading} /> : null}
          {preview.notReady ? (
            <Badge color="amber" wrap className="pill-start">
              {preview.notReady}
            </Badge>
          ) : null}
          {preview.problem ? (
            <span className="wk-flag">
              <Icon id="alert" size={16} />
              {preview.problem}
            </span>
          ) : null}
          <span className="wk-meta">{words.changesProposalOnly}</span>
        </div>
      ) : preview ? (
        <div className="wk-editor-preview" role="alert">
          <span className="wk-flag">
            <Icon id="alert" size={16} />
            {preview.message}
          </span>
          <div className="wk-row-actions">
            {preview.availableShifts.map((s) => (
              <button
                key={s.id}
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={() =>
                  set({
                    shiftId: s.id,
                    crewId:
                      choices.find((c) => c.shiftId === s.id)?.crewId ?? null,
                  })
                }
              >
                {s.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="wk-row-actions">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => dispatch({ type: "edit", editor: null })}
        >
          {words.cancel}
        </button>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => dispatch({ type: "update", ctx })}
        >
          {words.updateProposal}
        </button>
      </div>
    </div>
  );
}

function PlacementRow({
  view,
  state,
  ctx,
  pm,
  people,
  workers,
  dispatch,
}: {
  view: DraftRowView;
  pm: WeekPm | null;
  state: Extract<DraftState, { kind: "open" }>;
  ctx: WeekDraftContext;
  people: readonly DraftPerson[];
  workers: readonly DraftPerson[];
  dispatch: (action: DraftAction) => void;
}) {
  const { row } = view;
  const editing = state.editor?.workOrderId === row.order.id;
  const problem = view.flag ?? view.invalid;
  const editButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  return (
    <li
      className={`wk-draft-row wk-placement${problem ? " is-flagged" : ""}`}
      id={`wk-proposal-${row.order.id}`}
      tabIndex={-1}
    >
      <div className="wk-change-title">
        {row.order.code ? (
          <span className="hum-tag-id">{row.order.code}</span>
        ) : null}
        <span className="wk-clamp-2" title={row.order.title}>
          {row.order.title}
        </span>
        <span className="wk-figures">{view.hours}</span>
      </div>
      <WordsBy by={row.order.title_by} />
      <span className="wk-meta">{view.place}</span>
      {view.reading ? <PmReading {...view.reading} /> : null}
      {view.notReady ? (
        <Badge color="amber" wrap className="pill-start">
          {view.notReady}
        </Badge>
      ) : null}
      {problem ? (
        <span className="wk-flag">
          <Icon id="alert" size={16} />
          {problem}
        </span>
      ) : null}
      {editing && state.editor ? (
        <PlacementEditor
          editor={state.editor}
          state={state}
          ctx={ctx}
          pm={pm}
          people={people}
          workers={workers}
          dispatch={dispatch}
        />
      ) : (
        <div className="wk-row-actions wk-placement-actions">
          <button
            ref={editButton}
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={state.editor !== null || state.confirming}
            aria-label={`${words.editPlacement}, ${row.order.code ?? ""} ${creditedWords(row.order.title, row.order.title_by)}`}
            onClick={() =>
              dispatch({
                type: "edit",
                editor: {
                  workOrderId: row.order.id,
                  day: row.day,
                  shiftId: row.shift_id,
                  crewId: row.crew_id,
                  leadId: row.lead_id,
                  startTime: row.start_time,
                },
              })
            }
          >
            <Icon id="pencil" size={14} />
            {words.editPlacement}
          </button>
          {problem ? (
            <button
              type="button"
              className="wk-link"
              aria-label={`${words.leaveInBacklog}, ${row.order.code ?? creditedWords(row.order.title, row.order.title_by)}`}
              disabled={state.editor !== null || state.confirming}
              onClick={() => {
                dispatch({ type: "leave", workOrderId: row.order.id, ctx });
                requestAnimationFrame(() =>
                  document.getElementById("wk-draft-summary")?.focus(),
                );
              }}
            >
              {words.leaveInBacklog}
            </button>
          ) : null}
        </div>
      )}
    </li>
  );
}

/** Work the draft doesn't place, or a row Hum couldn't use, with why. */
function UnplacedRow({
  order,
  title,
  icon,
  reason,
}: {
  order: WorkOrder | null;
  title: string;
  icon: LeftView["icon"];
  reason: string;
}) {
  return (
    <li className="wk-draft-row">
      <div className="wk-change-title">
        {order?.code ? <span className="hum-tag-id">{order.code}</span> : null}
        <span className="wk-clamp-2" title={title}>
          {title}
        </span>
      </div>
      <WordsBy by={order?.title_by} />
      <span className="wk-meta wk-left-reason">
        <Icon id={icon} size={16} />
        {reason}
      </span>
    </li>
  );
}

/** D2–D3 and invalid rows: Hum's Proposal, edited in place, confirmed as a whole. */
export function DraftWeekSheet({
  state,
  ctx,
  people,
  workers,
  pms,
  needsReason,
  dispatch,
  onConfirm,
}: {
  state: Extract<DraftState, { kind: "open" }>;
  ctx: WeekDraftContext & {
    shifts: readonly SiteShift[];
    crews: readonly SiteCrew[];
  };
  people: readonly DraftPerson[];
  workers: readonly DraftPerson[];
  /** The week's PM answer; null before it loads, and nothing PM shows. */
  pms: DraftPms | null;
  /** A recovery plan that changes a locked week asks why, as placing by hand does. */
  needsReason: boolean;
  dispatch: (action: DraftAction) => void;
  onConfirm: () => void;
}) {
  const sheet = draftSheetOf(state, ctx, people, pms);
  const impact = draftImpact(state.proposal, ctx, state.flags);
  const rejected = rejectedRowsView(state.rejected, ctx.orders);
  const firstIssue = sheet.rows.find((v) => v.flag || v.invalid);
  const pmOf = (id: string) =>
    pms?.pms?.find((pm) => pm.work_order_id === id) ?? null;
  const summary = useRef<HTMLParagraphElement>(null);
  // Focus moves to the summary each time Hum refuses rows.
  const reviewed = useRef(state.proposal);
  useEffect(() => {
    if (sheet.flagged > 0 && reviewed.current === state.proposal)
      summary.current?.focus();
    reviewed.current = state.proposal;
  }, [sheet.flagged, state.flags, state.proposal]);
  const reasonField = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (state.reasonMissing) reasonField.current?.focus();
  }, [state.reasonMissing]);
  const keepEditingRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);
  // The control that asked to close: Cancel, the header ×, or wherever Esc was.
  const opener = useRef<HTMLElement | null>(null);
  const askToClose = (from: HTMLElement | null) => {
    if (state.confirming) return;
    opener.current = from;
    dispatch({ type: "cancel" });
  };
  // The inline confirmation takes focus on open and hands it back to the
  // control that opened it, or to Cancel when that control is gone (#679).
  useEffect(() => {
    if (state.askingDiscard) keepEditingRef.current?.focus();
    else if (asked.current) {
      const from = opener.current;
      (from?.isConnected ? from : cancelRef.current)?.focus();
      opener.current = null;
    }
    asked.current = state.askingDiscard;
  }, [state.askingDiscard]);
  const footer = state.askingDiscard ? (
    <div
      className="wk-discard"
      role="alertdialog"
      aria-labelledby="wk-discard-title"
      aria-describedby="wk-discard-body"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        // A held key is still one step.
        if (!e.repeat) dispatch({ type: "keepEditing" });
      }}
    >
      <p
        id="wk-discard-title"
        className="hum-type-title-section wk-discard-title"
      >
        {words.discardTitle}
      </p>
      <p id="wk-discard-body" className="wk-discard-body">
        {words.discardBody}
      </p>
      <div className="wk-row-actions">
        <button
          ref={keepEditingRef}
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={() => dispatch({ type: "keepEditing" })}
        >
          {words.keepEditing}
        </button>
        <button
          type="button"
          className="hum-btn is-destructive"
          onClick={() => dispatch({ type: "close" })}
        >
          {words.discard}
        </button>
      </div>
    </div>
  ) : (
    <div className="wk-row-actions">
      {state.editor ? (
        <span role="status" className="wk-meta wk-finish-edit">
          {words.finishPlacement}
        </span>
      ) : null}
      <button
        ref={cancelRef}
        type="button"
        className="hum-btn hum-btn--secondary"
        disabled={state.confirming}
        onClick={() => askToClose(cancelRef.current)}
      >
        {words.cancel}
      </button>
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        aria-busy={state.confirming}
        disabled={state.confirming || state.editor !== null}
        onClick={onConfirm}
      >
        {state.confirming
          ? words.confirming
          : (impact.review ?? words.confirmDraft)}
        <ProposalMark />
      </button>
    </div>
  );
  return (
    <WeekSheet
      labelledBy="wk-draft-title"
      busy={state.confirming}
      title={
        <>
          {words.draftWeek} <ProposalMark />
        </>
      }
      onClose={askToClose}
      holdOpen
      footer={footer}
    >
      {sheet.flagged > 0 ? (
        <p ref={summary} tabIndex={-1} className="wk-flag wk-invalid-summary">
          <Icon id="alert" size={16} />
          {words.invalidSummary(sheet.flagged)}
        </p>
      ) : null}
      {state.problem ? (
        <p className="wk-inline-error" role="alert">
          {state.problem}
        </p>
      ) : null}
      <div className="wk-review-summary" tabIndex={-1} id="wk-draft-summary">
        <p className="wk-figures" aria-live="polite">
          {sheet.summary}
        </p>
        {impact.review ? null : <p className="wk-meta">{words.draftNote}</p>}
        <div className="wk-review-links">
          {impact.blocked && firstIssue && !sheet.flagged ? (
            <button
              type="button"
              className="wk-link wk-flag"
              disabled={state.editor !== null || state.confirming}
              onClick={() =>
                document
                  .getElementById(`wk-proposal-${firstIssue.row.order.id}`)
                  ?.focus()
              }
            >
              <Icon id="alert" size={16} />
              {impact.blocked}
              <Icon id="chevron-down" size={14} />
            </button>
          ) : null}
          {impact.unestimated ? (
            <span className="wk-meta">{impact.unestimated}</span>
          ) : null}
          {sheet.left.length ? (
            <button
              type="button"
              className="wk-link"
              onClick={() => document.getElementById("wk-draft-left")?.focus()}
            >
              {words.leftInBacklog(sheet.left.length)}{" "}
              <Icon id="chevron-down" size={14} />
            </button>
          ) : null}
        </div>
        {impact.overloads.map((cell) => (
          <div key={cell.key} className="wk-proposed-load">
            <span>
              {shortDay(cell.day)} · {cell.name}
            </span>
            <span className="wk-figures">{cell.load}</span>
            <span className="wk-review-over">
              <Icon id="warning" size={15} />
              {cell.excess}
            </span>
          </div>
        ))}
      </div>
      {needsReason ? (
        <label className="hum-field">
          <span className="hum-label">{words.changeReasonLabel}</span>
          <textarea
            ref={reasonField}
            className="hum-input wk-textarea"
            value={state.reason}
            maxLength={500}
            disabled={state.confirming}
            aria-invalid={state.reasonMissing}
            aria-describedby="wk-draft-reason-help"
            onChange={(e) => dispatch({ type: "reason", text: e.target.value })}
          />
          <span id="wk-draft-reason-help" className="hum-type-meta">
            {state.reasonMissing
              ? words.changeReasonMissing
              : words.changeReasonHelper}
          </span>
        </label>
      ) : null}
      {rejected ? (
        <section className="wk-section">
          <h3 className="wk-section-title">{rejected.title}</h3>
          <ul className="wk-list">
            {rejected.rows.map((r) => (
              <UnplacedRow
                key={r.row}
                order={r.order}
                title={r.title}
                icon="warning"
                reason={r.reason}
              />
            ))}
          </ul>
          {rejected.more ? <p className="wk-meta">{rejected.more}</p> : null}
        </section>
      ) : null}
      <section className="wk-section">
        <h3 className="wk-section-title">
          {words.placements(sheet.rows.length)}
        </h3>
        <ul className="wk-list">
          {sheet.rows.map((view) => (
            <Fragment key={view.row.order.id}>
              {view.groupHead ? (
                <li className="wk-draft-group-head">
                  <span>{view.groupHead.text}</span>
                  <span className="wk-figures">{view.groupHead.hours}</span>
                </li>
              ) : null}
              <PlacementRow
                view={view}
                state={state}
                ctx={ctx}
                pm={pmOf(view.row.order.id)}
                people={people}
                workers={workers}
                dispatch={dispatch}
              />
            </Fragment>
          ))}
        </ul>
      </section>
      {sheet.left.length > 0 ? (
        <section className="wk-section">
          <h3 className="wk-section-title" id="wk-draft-left" tabIndex={-1}>
            {words.leftInBacklog(sheet.left.length)}
          </h3>
          <ul className="wk-list">
            {sheet.left.map((left) => (
              <UnplacedRow
                key={left.order.id}
                order={left.order}
                title={left.order.title}
                icon={left.icon}
                reason={left.reason}
              />
            ))}
          </ul>
        </section>
      ) : null}
    </WeekSheet>
  );
}
