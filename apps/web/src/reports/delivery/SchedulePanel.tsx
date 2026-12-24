import { t } from "@hum/i18n/web";
import {
  formatLocale,
  MAX_REPORT_RECIPIENTS,
  type ReportDeliveries,
  type ReportDelivery,
  type ReportDeliverySkip,
  type ReportPerson,
  type ReportRecipientPreview,
  type ReportSchedule,
  type ReportSchedulePause,
  type ReportSchedulePreview,
  reportScheduleText,
} from "@hum/session";
import { useEffect, useId, useRef } from "react";
import { Badge } from "@/badge.tsx";
import { Checkbox, CheckboxGroup } from "@/checkbox.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/segmented-control.tsx";
import { Select } from "@/select.tsx";
import { TimeField } from "@/time-field.tsx";
import { momentText } from "../../audit-model.ts";
import { onChoice } from "../../segments.ts";
import { Icon } from "../../shell/Icon.tsx";
import { SectionLoadFailed, SkeletonLines } from "../../shell/States.tsx";
import { useLeftCheck } from "../../shell/useLeftCheck.ts";
import { useSender } from "../../shell/useSender.ts";
import { statesCopy } from "../../states-copy.ts";
import type { DeliverableReport } from "./delivery-session.ts";
import {
  canSaveSchedule,
  currentPreview,
  readScheduleForm,
  type ScheduleForm,
  type ScheduleProblem,
  type ScheduleSession,
  type ScheduleState,
  WEEKDAYS,
} from "./schedule-session.ts";

function problemText(problem: ScheduleProblem): string {
  switch (problem) {
    case "changed":
      return t("web.report-delivery.schedule.changed");
    case "person_not_here":
      return t("web.report-delivery.schedule.personNotHere");
    case "paused":
      return t("web.report-delivery.schedule.retryPaused");
    case "not_retryable":
      return t("web.report-delivery.schedule.notRetryable");
    case "offline":
      return t("web.report-delivery.schedule.offline");
    case "server_error":
      return t("web.report-delivery.problem.server");
  }
}

function pauseText(pause: ReportSchedulePause): string {
  switch (pause) {
    case "person":
      return t("web.report-delivery.schedule.pausedByPerson");
    case "report_deleted":
      return t("web.report-delivery.schedule.pausedDeleted");
    case "owner_lost":
      return t("web.report-delivery.schedule.pausedOwner");
  }
}

function skipText(skip: ReportDeliverySkip | null): string {
  switch (skip) {
    case "no_access":
      return t("web.report-delivery.schedule.skippedAccess");
    case "no_email":
      return t("web.report-delivery.schedule.skippedEmail");
    case "no_mail":
      return t("web.report-delivery.schedule.skippedMail");
    case null:
      return t("web.report-delivery.schedule.skippedStopped");
  }
}

const weekdayName = (weekday: number) =>
  new Intl.DateTimeFormat(formatLocale(), {
    weekday: "long",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2024, 0, weekday, 12)));

function Preview({
  preview,
  people,
  wantsSummary,
}: {
  preview: ReportSchedulePreview;
  people: readonly ReportPerson[];
  wantsSummary: boolean;
}) {
  const id = useId();
  const nameOf = ({ person_id, name }: ReportRecipientPreview) =>
    name ??
    people.find((each) => each.person_id === person_id)?.name ??
    t("web.report-delivery.schedule.someone");
  return (
    <section className="wk-section rdel-inset" aria-labelledby={id}>
      <h4 id={id} className="wk-section-title">
        {t("web.report-delivery.schedule.previewTitle")}
      </h4>
      <p className="hum-type-row-title">
        {t("web.report-delivery.schedule.firstRun", {
          time: momentText(preview.next_run_at, preview.time_zone),
        })}
      </p>
      {preview.mail_ready ? null : (
        <p className="wk-inline-error">
          {t("web.report-delivery.schedule.mailOff")}
        </p>
      )}
      <ul className="wk-list">
        {preview.recipients.map((each) => (
          <li key={each.person_id} className="wk-draft-row">
            <span className="rdel-person">
              <span className="hum-type-body">{nameOf(each)}</span>
              {each.state === "ready" ? (
                <Badge color="clear">
                  {t("web.report-delivery.schedule.willReceive")}
                </Badge>
              ) : each.state === "no_access" ? (
                <Badge color="redline">
                  {t("web.report-delivery.schedule.noAccess")}
                </Badge>
              ) : (
                <Badge color="amber">
                  {t("web.report-delivery.schedule.noEmail")}
                </Badge>
              )}
            </span>
            {each.summary ? (
              <span className="rdel-unchecked">
                <span className="hum-type-meta">
                  {t("web.report-delivery.schedule.summaryFor")}
                </span>
                <span className="hum-type-body">{each.summary}</span>
              </span>
            ) : wantsSummary && each.state === "ready" ? (
              <span className="hum-type-meta">
                {t("web.report-delivery.schedule.noSummary")}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ScheduleEditor({
  form,
  state,
  session,
  online,
}: {
  form: ScheduleForm;
  state: ScheduleState;
  session: ScheduleSession;
  online: boolean;
}) {
  const id = useId();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const { problems } = readScheduleForm(form);
  const busy = state.busy !== null;
  const { sends } = useSender(busy);
  const day = useLeftCheck(
    problems.includes("day")
      ? t("web.report-delivery.schedule.dayProblem")
      : null,
  );
  const time = useLeftCheck(
    problems.includes("time")
      ? t("web.report-delivery.schedule.timeProblem")
      : null,
  );
  const recipients = useLeftCheck(
    problems.includes("recipients")
      ? t("web.report-delivery.schedule.noRecipients")
      : problems.includes("too_many")
        ? t("web.report-delivery.schedule.tooMany", {
            max: MAX_REPORT_RECIPIENTS,
          })
        : null,
  );
  const preview = currentPreview(state);
  const known = new Set(state.people.map(({ person_id }) => person_id));
  const lost = form.recipients.filter((each) => !known.has(each));
  const refused = preview?.recipients.some(
    (each) => each.state === "no_access",
  );
  return (
    <section className="rdel-form" aria-labelledby={`${id}-title`}>
      <h3
        ref={title}
        id={`${id}-title`}
        className="hum-type-title-section"
        tabIndex={-1}
      >
        {form.revision === 0
          ? t("web.report-delivery.schedule.newTitle")
          : t("web.report-delivery.schedule.editTitle")}
      </h3>
      <div className="hum-field">
        <span id={`${id}-cadence`} className="hum-label">
          {t("web.report-delivery.schedule.repeats")}
        </span>
        <SegmentedControl
          aria-labelledby={`${id}-cadence`}
          isDisabled={busy}
          selectedKeys={[form.cadence]}
          onSelectionChange={onChoice<ScheduleForm["cadence"]>((cadence) =>
            session.change({ cadence }),
          )}
        >
          <SegmentedControlItem id="daily">
            {t("web.report-delivery.schedule.daily")}
          </SegmentedControlItem>
          <SegmentedControlItem id="weekly">
            {t("web.report-delivery.schedule.weekly")}
          </SegmentedControlItem>
          <SegmentedControlItem id="monthly">
            {t("web.report-delivery.schedule.monthly")}
          </SegmentedControlItem>
        </SegmentedControl>
      </div>
      <div className="rdel-when">
        {form.cadence === "weekly" ? (
          <div className="hum-field">
            <label className="hum-label" htmlFor={`${id}-weekday`}>
              {t("web.report-delivery.schedule.weekday")}
            </label>
            <Select
              id={`${id}-weekday`}
              className="hum-input"
              disabled={busy}
              value={form.weekday}
              onChange={(event) => {
                const weekday = WEEKDAYS.find(
                  (each) => String(each) === event.target.value,
                );
                if (weekday) session.change({ weekday });
              }}
            >
              {WEEKDAYS.map((weekday) => (
                <option key={weekday} value={weekday}>
                  {weekdayName(weekday)}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        {form.cadence === "monthly" ? (
          <div className="hum-field">
            <label className="hum-label" htmlFor={`${id}-day`}>
              {t("web.report-delivery.schedule.day")}
            </label>
            <input
              id={`${id}-day`}
              className="hum-input"
              inputMode="numeric"
              autoComplete="off"
              disabled={busy}
              value={form.day}
              aria-invalid={day.error !== null || undefined}
              aria-describedby={
                day.error ? `${id}-day-error ${id}-day-help` : `${id}-day-help`
              }
              onChange={(event) => session.change({ day: event.target.value })}
              onBlur={day.leave}
            />
            {day.error ? (
              <p
                id={`${id}-day-error`}
                className="hum-field-error"
                role="alert"
              >
                {day.error}
              </p>
            ) : null}
            <p id={`${id}-day-help`} className="hum-field-help">
              {t("web.report-delivery.schedule.dayHelp")}
            </p>
          </div>
        ) : null}
        <div className="hum-field">
          <label className="hum-label" htmlFor={`${id}-time`}>
            {t("web.report-delivery.schedule.time")}
          </label>
          <TimeField
            id={`${id}-time`}
            disabled={busy}
            value={form.time}
            aria-invalid={time.error !== null || undefined}
            aria-describedby={
              time.error
                ? `${id}-time-error ${id}-time-help`
                : `${id}-time-help`
            }
            onChange={(event) => session.change({ time: event.target.value })}
            onBlur={time.leave}
          />
          {time.error ? (
            <p id={`${id}-time-error`} className="hum-field-error" role="alert">
              {time.error}
            </p>
          ) : null}
          <p id={`${id}-time-help`} className="hum-field-help">
            {t("web.report-delivery.schedule.timeHelp")}
          </p>
        </div>
      </div>
      <CheckboxGroup
        label={t("web.report-delivery.schedule.recipients")}
        value={[...form.recipients]}
        isDisabled={busy}
        onChange={(recipients) => session.change({ recipients })}
        onBlur={recipients.leave}
        isInvalid={recipients.error !== null}
        errorMessage={recipients.error ?? undefined}
        hint={t("web.report-delivery.schedule.recipientsHelp")}
      >
        {state.people.map(({ person_id, name }) => (
          <Checkbox key={person_id} value={person_id}>
            {name}
          </Checkbox>
        ))}
        {lost.map((person) => (
          <Checkbox key={person} value={person}>
            {t("web.report-delivery.schedule.lostAccess")}
          </Checkbox>
        ))}
      </CheckboxGroup>
      <Checkbox
        isSelected={form.aiSummary}
        isDisabled={busy}
        onChange={(aiSummary) => session.change({ aiSummary })}
        hint={t("web.report-delivery.schedule.summaryHelp")}
      >
        {t("web.report-delivery.schedule.summary")}
      </Checkbox>
      {preview ? (
        <Preview
          preview={preview}
          people={state.people}
          wantsSummary={form.aiSummary}
        />
      ) : null}
      {state.problem?.at === "form" ? (
        <p className="wk-inline-error" role="alert">
          {problemText(state.problem.what)}
        </p>
      ) : null}
      <p className="hum-type-meta" role="status">
        {state.busy === "preview"
          ? t("web.report-delivery.schedule.previewing")
          : state.busy === "save"
            ? t("web.report-delivery.saving")
            : refused
              ? t("web.report-delivery.schedule.removeFirst")
              : preview
                ? t("web.report-delivery.schedule.previewed")
                : t("web.report-delivery.schedule.previewFirst")}
      </p>
      <div className="wk-row-actions">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={session.leave}
        >
          {t("web.report-delivery.cancel")}
        </button>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={!online || busy || problems.length > 0}
          aria-busy={state.busy === "preview" || undefined}
          onClick={(event) => {
            sends(event.currentTarget);
            void session.preview();
          }}
        >
          {t("web.report-delivery.schedule.preview")}
        </button>
        <button
          type="button"
          className="hum-btn hum-btn--primary"
          disabled={!online || busy || !canSaveSchedule(state)}
          aria-busy={state.busy === "save" || undefined}
          onClick={(event) => {
            sends(event.currentTarget);
            void session.save();
          }}
        >
          {t("web.report-delivery.schedule.save")}
        </button>
      </div>
    </section>
  );
}

function Log({
  title,
  rows,
  timeZone,
  tone,
  showsWhy = false,
  onRetry,
  locked = false,
  busy = null,
}: {
  title: string;
  rows: readonly ReportDelivery[];
  timeZone: string;
  tone: "clear" | "redline" | "neutral";
  /** Says why each person was left out. */
  showsWhy?: boolean;
  onRetry?: (delivery: string) => void;
  locked?: boolean;
  /** The email being sent again. */
  busy?: string | null;
}) {
  const id = useId();
  if (rows.length === 0) return null;
  return (
    <section className="wk-section" aria-labelledby={id}>
      <h5 id={id} className="rdel-log-title">
        <Badge color={tone} count={rows.length}>
          {title}
        </Badge>
      </h5>
      <ul className="wk-list">
        {rows.map((each) => (
          <li key={each.id} className="wk-draft-row">
            <span className="hum-type-body">{each.name}</span>
            <span className="hum-type-meta">
              {t("web.report-delivery.schedule.ranAt", {
                time: momentText(each.run_at, timeZone),
              })}
            </span>
            {each.last_attempt_at ? (
              <span className="hum-type-meta">
                {t("web.report-delivery.schedule.lastTried", {
                  time: momentText(each.last_attempt_at, timeZone),
                })}
              </span>
            ) : null}
            {showsWhy ? (
              <span className="hum-type-meta">{skipText(each.skipped)}</span>
            ) : null}
            {onRetry && each.retryable ? (
              <span className="wk-row-actions">
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={locked}
                  aria-busy={busy === each.id || undefined}
                  aria-label={t("web.report-delivery.schedule.retryFor", {
                    name: each.name,
                  })}
                  onClick={() => onRetry(each.id)}
                >
                  <Icon id="refresh" size={14} />
                  {t("web.report-delivery.schedule.retry")}
                </button>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function DeliveryLog({
  schedule,
  log,
  state,
  session,
  online,
}: {
  schedule: ReportSchedule;
  log: ReportDeliveries | "loading" | "failed";
  state: ScheduleState;
  session: ScheduleSession;
  online: boolean;
}) {
  if (log === "loading")
    return (
      <SkeletonLines
        rows={2}
        label={t("web.report-delivery.schedule.logLoading")}
      />
    );
  if (log === "failed")
    return (
      <SectionLoadFailed
        title={t("web.report-delivery.schedule.logFailed")}
        body={statesCopy.serverBody}
        offlineBody={t("web.report-delivery.schedule.logOffline")}
        offline={!online}
        onRetry={() => void session.deliveries(schedule.id)}
      />
    );
  const { time_zone: timeZone } = schedule;
  const { busy } = state;
  const { failed, waiting, delivered, skipped } = log;
  if (failed.length + waiting.length + delivered.length + skipped.length === 0)
    return (
      <p className="hum-type-meta">
        {t("web.report-delivery.schedule.logEmpty")}
      </p>
    );
  return (
    <div className="rdel-log">
      <Log
        title={t("web.report-delivery.schedule.failed")}
        rows={failed}
        timeZone={timeZone}
        tone="redline"
        busy={busy}
        locked={!online || busy !== null}
        onRetry={(delivery) => void session.retry(schedule.id, delivery)}
      />
      <Log
        title={t("web.report-delivery.schedule.waiting")}
        rows={waiting}
        timeZone={timeZone}
        tone="neutral"
      />
      <Log
        title={t("web.report-delivery.schedule.delivered")}
        rows={delivered}
        timeZone={timeZone}
        tone="clear"
      />
      <Log
        title={t("web.report-delivery.schedule.skipped")}
        rows={skipped}
        timeZone={timeZone}
        tone="neutral"
        showsWhy
      />
    </div>
  );
}

function ScheduleRow({
  schedule,
  state,
  session,
  online,
}: {
  schedule: ReportSchedule;
  state: ScheduleState;
  session: ScheduleSession;
  online: boolean;
}) {
  const id = useId();
  const log = state.deliveries[schedule.id];
  const details = useRef<HTMLDetailsElement>(null);
  const locked = !online || state.busy !== null;
  return (
    <li className="wk-draft-row rdel-schedule">
      <p id={id} className="hum-type-row-title">
        {reportScheduleText(schedule)}
      </p>
      {schedule.paused ? (
        <>
          <Badge color="neutral" icon="pause" className="pill-start">
            {t("web.report-delivery.schedule.paused")}
          </Badge>
          <p className="hum-type-meta">{pauseText(schedule.paused)}</p>
        </>
      ) : schedule.next_run_at ? (
        <p className="hum-type-meta">
          {t("web.report-delivery.schedule.nextRun", {
            time: momentText(schedule.next_run_at, schedule.time_zone),
          })}
        </p>
      ) : null}
      <p className="hum-type-meta">
        {t("web.report-delivery.schedule.goesTo", {
          count: schedule.recipient_ids.length,
        })}
      </p>
      <div className="wk-row-actions">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          aria-describedby={id}
          disabled={locked}
          onClick={() => session.edit(schedule.id)}
        >
          {t("web.report-delivery.schedule.edit")}
        </button>
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          aria-describedby={id}
          aria-busy={state.busy === schedule.id || undefined}
          disabled={locked}
          onClick={() =>
            void (schedule.paused
              ? session.resume(schedule.id)
              : session.pause(schedule.id))
          }
        >
          <Icon id={schedule.paused ? "play" : "pause"} size={14} />
          {schedule.paused
            ? t("web.report-delivery.schedule.resume")
            : t("web.report-delivery.schedule.pause")}
        </button>
      </div>
      {state.problem?.at === schedule.id ? (
        <p className="wk-inline-error" role="alert">
          {problemText(state.problem.what)}
        </p>
      ) : null}
      <details
        ref={details}
        onToggle={() => {
          if (details.current?.open) void session.deliveries(schedule.id);
        }}
      >
        <summary className="wk-section-title">
          {t("web.report-delivery.schedule.log")}
        </summary>
        {log ? (
          <DeliveryLog
            schedule={schedule}
            log={log}
            state={state}
            session={session}
            online={online}
          />
        ) : null}
      </details>
    </li>
  );
}

/** Emailed runs of a saved report, for its owner, and how each one went. */
export function SchedulePanel({
  state,
  session,
  report,
  person,
  online,
}: {
  state: ScheduleState;
  session: ScheduleSession;
  report: DeliverableReport;
  person: ReportPerson;
  online: boolean;
}) {
  const owned = report.saved?.access === "owner" ? report.saved.id : null;
  const { person_id, name } = person;
  useEffect(() => {
    if (owned) void session.open(owned, { person_id, name });
  }, [session, owned, person_id, name]);

  if (!owned)
    return (
      <p className="hum-type-body rdel-quiet">
        {report.saved
          ? t("web.report-delivery.schedule.ownerOnly")
          : t("web.report-delivery.schedule.publishFirst")}
      </p>
    );
  switch (state.load) {
    case "idle":
    case "loading":
      return (
        <SkeletonLines label={t("web.report-delivery.schedule.loading")} />
      );
    case "gone":
      return (
        <p className="hum-type-body" role="status">
          {t("web.report-delivery.gone")}
        </p>
      );
    case "failed":
      return (
        <SectionLoadFailed
          title={t("web.report-delivery.schedule.loadFailed")}
          body={statesCopy.serverBody}
          offlineBody={t("web.report-delivery.schedule.loadOffline")}
          offline={!online}
          onRetry={() => void session.reload()}
        />
      );
  }
  if (state.form)
    return (
      <ScheduleEditor
        key={state.form.id}
        form={state.form}
        state={state}
        session={session}
        online={online}
      />
    );
  return (
    <>
      <p className="hum-type-body rdel-quiet">
        {t("web.report-delivery.schedule.about")}
      </p>
      {state.schedules.length > 0 ? (
        <ul className="wk-list">
          {state.schedules.map((schedule) => (
            <ScheduleRow
              key={schedule.id}
              schedule={schedule}
              state={state}
              session={session}
              online={online}
            />
          ))}
        </ul>
      ) : (
        <p className="hum-type-meta">
          {t("web.report-delivery.schedule.none")}
        </p>
      )}
      <div className="wk-row-actions">
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={!online || state.busy !== null}
          onClick={session.add}
        >
          <Icon id="calendar" size={14} />
          {t("web.report-delivery.schedule.add")}
        </button>
      </div>
    </>
  );
}
