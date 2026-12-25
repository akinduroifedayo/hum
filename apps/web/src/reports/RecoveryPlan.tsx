import {
  createPmRecoveryPlanner,
  liveCrews,
  type PmRecoveryChoice,
  type PmRecoveryPlanner,
  type PmRecoveryPlannerState,
  type PmRecoveryReviewRow,
  pmRecoveryBlocked,
  pmRecoveryBlockedText,
  pmRecoveryChangeLines,
  pmRecoveryChanging,
  pmRecoveryLeaveOutText,
  pmRecoveryLoadLine,
  pmRecoveryMaySave,
  pmRecoveryNeedsReason,
  pmRecoveryNotices,
  pmRecoveryPlanFirstText,
  pmRecoverySavedText,
  pmRecoverySaveText,
  pmRecoveryShifts,
  pmRecoveryTitle,
  pmRecoveryToPlan,
  pmRecoveryWarnings,
  type ScheduleSetup,
  shiftHoursLabel,
  siteWorkers,
  withPmRecoveryCrew,
  withPmRecoveryDay,
  pmRecoveryPlanCopy as words,
} from "@hum/session";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { DateField } from "@/date-field.tsx";
import { Select } from "@/select.tsx";
import { TimeField } from "@/time-field.tsx";
import { WeekSheet } from "../planner/WeekSheet.tsx";
import { createPmRecoveryPlanApi } from "../pm-recovery-plan-api.ts";
import type { ScheduleApi } from "../schedule-api.ts";
import { Icon } from "../shell/Icon.tsx";
import { SkeletonLines } from "../shell/States.tsx";

export interface RecoveryPlanning {
  siteId: string;
  schedule: Pick<ScheduleApi, "setup">;
  onSaved: (text: string) => void;
  /** The site, the role or the session no longer allows it. */
  onRefused: () => void;
}

const TITLE = "pmc-recovery-plan-title";

export function RecoveryPlan({
  planning,
  ids,
  online,
  onChanged,
  onClose,
}: {
  planning: RecoveryPlanning;
  ids: readonly string[];
  online: boolean;
  /** Work may have changed, so the list behind the sheet loads again. */
  onChanged: () => void;
  onClose: (saved: boolean) => void;
}) {
  const latest = useRef({ planning, onChanged, onClose });
  latest.current = { planning, onChanged, onClose };
  const [planner] = useState(() =>
    createPmRecoveryPlanner({
      ids,
      api: createPmRecoveryPlanApi(planning.siteId),
      onSaved: (saved, finished) => {
        const now = latest.current;
        now.planning.onSaved(pmRecoverySavedText(saved));
        now.onChanged();
        if (finished) now.onClose(true);
      },
      onRefused: () => {
        const now = latest.current;
        now.onClose(false);
        now.onChanged();
        now.planning.onRefused();
      },
    }),
  );
  const state = useSyncExternalStore(planner.subscribe, planner.read);
  const { schedule, siteId } = planning;
  const [setup, setSetup] = useState<ScheduleSetup | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    void attempt;
    if (!online) return;
    let live = true;
    void schedule.setup(siteId).then((result) => {
      if (live) setSetup(result.ok ? result.value : "failed");
    });
    return () => {
      live = false;
    };
  }, [attempt, online, schedule, siteId]);

  const top = useRef<HTMLParagraphElement>(null);
  const shown = useRef({ step: state.step, review: state.review });
  useEffect(() => {
    const was = shown.current;
    shown.current = { step: state.step, review: state.review };
    if (was.step !== state.step || was.review !== state.review)
      top.current?.focus();
  }, [state.step, state.review]);

  const ready = setup !== null && setup !== "failed";
  const atField = atReason(state) || (ready && atShift(state, setup));
  return (
    <WeekSheet
      labelledBy={TITLE}
      busy={state.busy !== null}
      title={pmRecoveryTitle(state.ids.length)}
      onClose={() => {
        if (state.busy) return;
        if (state.notice === "save_unknown") onChanged();
        onClose(false);
      }}
      footer={
        ready ? (
          <Actions
            planner={planner}
            state={state}
            online={online}
            onCancel={() => onClose(false)}
            onBack={() => {
              if (state.notice === "save_unknown") onChanged();
              void planner.back();
            }}
          />
        ) : undefined
      }
    >
      <p ref={top} tabIndex={-1} className="wk-meta pmc-recovery-note">
        {state.step === "form" ? words.formNote : words.scoreNote}
      </p>
      {online ? null : (
        <p className="wk-inline-error" role="status">
          {words.offline}
        </p>
      )}
      {state.notice && !atField ? (
        <p className="wk-inline-error" role="alert">
          {pmRecoveryNotices[state.notice]}
        </p>
      ) : null}
      {setup === "failed" ? (
        <div className="wk-section" role="alert">
          <p className="wk-inline-error">{words.setupFailed}</p>
          <div className="wk-row-actions">
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => {
                setSetup(null);
                setAttempt((n) => n + 1);
              }}
            >
              {words.retry}
            </button>
          </div>
        </div>
      ) : setup === null ? (
        <SkeletonLines rows={4} label={words.checking} />
      ) : state.step === "form" ? (
        <Form planner={planner} state={state} setup={setup} />
      ) : (
        <Review planner={planner} state={state} setup={setup} />
      )}
    </WeekSheet>
  );
}

/** A blank reason is said under its own field. */
const atReason = ({ notice, review }: PmRecoveryPlannerState) =>
  notice === "reason_blank" && review !== null && pmRecoveryNeedsReason(review);

/** A missing shift is said under its own field, while the day has one to pick. */
const atShift = (
  { notice, form }: PmRecoveryPlannerState,
  setup: ScheduleSetup,
) =>
  notice === "place_incomplete" &&
  form.day !== "" &&
  pmRecoveryShifts(form, setup.shifts).length > 0;

const KEEP = "keep";
const NONE = "none";
const choiceValue = (choice: PmRecoveryChoice) =>
  choice === undefined ? KEEP : (choice ?? NONE);
const choiceOf = (value: string): PmRecoveryChoice =>
  value === KEEP ? undefined : value === NONE ? null : value;

function Choice({
  label,
  none,
  choice,
  options,
  disabled,
  onChoose,
}: {
  label: string;
  none: string;
  choice: PmRecoveryChoice;
  options: readonly { id: string; name: string }[];
  disabled: boolean;
  onChoose: (choice: PmRecoveryChoice) => void;
}) {
  return (
    <label className="hum-field">
      <span className="hum-label">{label}</span>
      <Select
        className="hum-input"
        value={choiceValue(choice)}
        disabled={disabled}
        onChange={(e) => onChoose(choiceOf(e.target.value))}
      >
        <option value={KEEP}>{words.keep}</option>
        <option value={NONE}>{none}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </Select>
    </label>
  );
}

function Form({
  planner,
  state,
  setup,
}: {
  planner: PmRecoveryPlanner;
  state: PmRecoveryPlannerState;
  setup: ScheduleSetup;
}) {
  const { form } = state;
  const busy = state.busy !== null;
  const shifts = pmRecoveryShifts(form, setup.shifts);
  const shiftRef = useRef<HTMLButtonElement>(null);
  const isMissing = atShift(state, setup);
  useEffect(() => {
    if (isMissing) shiftRef.current?.focus();
  }, [isMissing]);
  return (
    <div className="wk-section">
      <Choice
        label={words.lead}
        none={words.noLead}
        choice={form.lead}
        options={siteWorkers(setup.people)}
        disabled={busy}
        onChoose={(lead) => planner.edit({ ...form, lead })}
      />
      <Choice
        label={words.crew}
        none={words.noCrew}
        choice={form.crew}
        options={liveCrews(setup.crews)}
        disabled={busy}
        onChoose={(crew) => planner.edit(withPmRecoveryCrew(form, crew, setup))}
      />
      <label className="hum-field">
        <span className="hum-label">{words.day}</span>
        <DateField
          value={form.day}
          disabled={busy}
          onChange={(e) =>
            planner.edit(withPmRecoveryDay(form, e.target.value, setup))
          }
        />
      </label>
      {form.day === "" ? null : shifts.length === 0 ? (
        <p className="wk-inline-error" role="status">
          {words.noShifts}
        </p>
      ) : (
        <>
          <label className="hum-field">
            <span className="hum-label">{words.shift}</span>
            <Select
              ref={shiftRef}
              className="hum-input"
              value={form.shift}
              disabled={busy}
              aria-invalid={isMissing || undefined}
              aria-describedby={
                isMissing ? "pmc-recovery-shift-error" : undefined
              }
              onChange={(e) => planner.edit({ ...form, shift: e.target.value })}
            >
              <option value="">{words.pickShift}</option>
              {shifts.map((shift) => (
                <option key={shift.id} value={shift.id}>
                  {shift.name} ({shiftHoursLabel(shift)})
                </option>
              ))}
            </Select>
            {isMissing ? (
              <span
                id="pmc-recovery-shift-error"
                className="hum-field-error"
                role="alert"
              >
                {pmRecoveryNotices.place_incomplete}
              </span>
            ) : null}
          </label>
          <label className="hum-field">
            <span className="hum-label">{words.start}</span>
            <TimeField
              value={form.start}
              disabled={busy}
              onChange={(e) => planner.edit({ ...form, start: e.target.value })}
            />
          </label>
        </>
      )}
    </div>
  );
}

function Review({
  planner,
  state,
  setup,
}: {
  planner: PmRecoveryPlanner;
  state: PmRecoveryPlannerState;
  setup: ScheduleSetup;
}) {
  const { review, reason, stale } = state;
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const isBlank = atReason(state);
  useEffect(() => {
    if (isBlank) reasonRef.current?.focus();
  }, [isBlank]);
  if (!review) return null;
  const busy = state.busy !== null;
  const blocked = pmRecoveryBlocked(review);
  const toPlan = pmRecoveryToPlan(state);
  return (
    <>
      {blocked.length > 0 ? (
        <div className="wk-section">
          <p className="wk-flag" role="alert">
            <Icon id="alert" size={16} />
            {pmRecoveryBlockedText(blocked.length)}
          </p>
          <div className="wk-row-actions">
            {toPlan.length > 0 ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                aria-busy={state.busy === "plan_first" || undefined}
                disabled={busy}
                onClick={() => void planner.planFirst()}
              >
                {pmRecoveryPlanFirstText(toPlan.length)}
              </button>
            ) : null}
            {blocked.length < review.rows.length ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                aria-busy={state.busy === "leave_out" || undefined}
                disabled={busy}
                onClick={() => void planner.leaveOut()}
              >
                {pmRecoveryLeaveOutText(blocked.length)}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      <ul className="wk-list">
        {review.rows.map((row) => (
          <ReviewRow
            key={row.work_order.id}
            row={row}
            setup={setup}
            stale={stale.includes(row.work_order.id)}
          />
        ))}
      </ul>
      {review.loads.length > 0 ? (
        <section className="wk-section">
          <h3 className="wk-section-title">{words.loads}</h3>
          {review.loads.map((load) => {
            const { text, over } = pmRecoveryLoadLine(load, setup);
            return (
              <div key={load.crew_id ?? NONE}>
                <p className="wk-meta pmc-recovery-note">{text}</p>
                {over ? (
                  <p className="wk-flag">
                    <Icon id="alert" size={16} />
                    {over}
                  </p>
                ) : null}
              </div>
            );
          })}
        </section>
      ) : null}
      {pmRecoveryNeedsReason(review) ? (
        <label className="hum-field">
          <span className="hum-label">{words.reason}</span>
          <textarea
            ref={reasonRef}
            className="hum-input wk-textarea"
            value={reason}
            maxLength={500}
            disabled={busy}
            aria-invalid={isBlank || undefined}
            aria-describedby={`${isBlank ? "pmc-recovery-reason-error " : ""}pmc-recovery-reason-help`}
            onChange={(e) => planner.setReason(e.target.value)}
          />
          {isBlank ? (
            <span
              id="pmc-recovery-reason-error"
              className="hum-field-error"
              role="alert"
            >
              {pmRecoveryNotices.reason_blank}
            </span>
          ) : null}
          <span id="pmc-recovery-reason-help" className="hum-type-meta">
            {words.reasonHelper}
          </span>
        </label>
      ) : null}
    </>
  );
}

function ReviewRow({
  row,
  setup,
  stale,
}: {
  row: PmRecoveryReviewRow;
  setup: ScheduleSetup;
  stale: boolean;
}) {
  const { work_order: order, problem } = row;
  const lines = pmRecoveryChangeLines(row, setup);
  return (
    <li className="wk-draft-row">
      <div className="wk-change-title">
        {order.number ? (
          <span className="hum-tag-id">{order.number}</span>
        ) : null}
        <span className="wk-clamp-2" title={order.title ?? undefined}>
          {order.title ?? words.unlisted}
        </span>
      </div>
      {stale ? <span className="wk-meta">{words.changedSince}</span> : null}
      {problem ? (
        <span className="wk-flag">
          <Icon id="alert" size={16} />
          {problem}
        </span>
      ) : lines.length === 0 ? (
        <span className="wk-meta">{words.unchanged}</span>
      ) : (
        lines.map((line) => (
          <span key={line.field}>
            <span aria-hidden="true">{line.text}</span>
            <span className="sr-only">{line.spoken}</span>
          </span>
        ))
      )}
      {pmRecoveryWarnings(row).map((warning) => (
        <span key={warning} className="wk-flag">
          <Icon id="alert" size={16} />
          {warning}
        </span>
      ))}
    </li>
  );
}

function Actions({
  planner,
  state,
  online,
  onCancel,
  onBack,
}: {
  planner: PmRecoveryPlanner;
  state: PmRecoveryPlannerState;
  online: boolean;
  onCancel: () => void;
  onBack: () => void;
}) {
  const busy = state.busy !== null;
  const form = state.step === "form";
  const again = !form && (state.review === null || state.stale.length > 0);
  return (
    <div className="wk-row-actions">
      <button
        type="button"
        className="hum-btn hum-btn--secondary"
        aria-busy={state.busy === "back" || undefined}
        disabled={busy || (!form && !online)}
        onClick={form ? onCancel : onBack}
      >
        {form ? words.cancel : words.back}
      </button>
      {again ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          aria-busy={state.busy === "review_again" || undefined}
          disabled={busy || !online}
          onClick={() => void planner.reviewAgain()}
        >
          {words.reviewAgain}
        </button>
      ) : null}
      {form ? (
        <button
          type="button"
          className="hum-btn"
          aria-busy={busy || undefined}
          disabled={busy || !online}
          onClick={() => void planner.review()}
        >
          {busy ? words.checking : words.review}
        </button>
      ) : state.review ? (
        <button
          type="button"
          className="hum-btn"
          aria-busy={
            state.busy === "save" || state.busy === "review" || undefined
          }
          disabled={!online || !pmRecoveryMaySave(state)}
          onClick={() => void planner.save()}
        >
          {state.busy === "save"
            ? words.saving
            : state.busy === "review"
              ? words.checking
              : pmRecoverySaveText(pmRecoveryChanging(state.review).length)}
        </button>
      ) : null}
    </div>
  );
}
