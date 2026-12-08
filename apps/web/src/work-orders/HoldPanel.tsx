import { t } from "@hum/i18n/web";
import {
  type HoldableStatus,
  type HoldReason,
  holdNoteProblem,
  holdReasonIconOf,
  NORMAL_CATEGORY,
  type TimeCategory,
  type TimeEntryInput,
  type WorkOrder,
} from "@hum/session";
import {
  type FormEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Modal } from "../asset-types/TypeDialogs.tsx";
import { timeCategoryText } from "../cost-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { holdCopy as words } from "../work-order-hold-copy.ts";
import {
  type HoldPanelView,
  holdFailureMessage,
  parseManualTimeInput,
  type TimeStripView,
} from "../work-order-hold-model.ts";
import type { WorkOrdersApi, WorkOrdersResult } from "../work-orders-api.ts";
import { codeOf } from "../work-orders-model.ts";

/**
 * Approved Hold panel (DESIGN.md "Hold panel (work order on hold)" &
 * WEB REFINEMENT · WO-1039). Porcelain surface in light, elevated slate in dark.
 */
export function HoldPanel({ panel }: { panel: HoldPanelView }) {
  return (
    <section
      className="wo-hold-panel"
      aria-label={`${words.onHold}: ${panel.reason}`}
    >
      <div className="wo-hold-head">
        <span className="wo-pill is-amber">
          <Icon id="hold" size={14} />
          {words.onHold}
        </span>
        <span className="wo-hold-duration">
          <span className="wo-hold-duration-label">
            {words.holdDurationLabel}
          </span>
          <span className="wo-mono-reading">{panel.duration}</span>
        </span>
      </div>
      <div className="wo-hold-reason-row">
        <span className="wo-hold-reason-icon" aria-hidden="true">
          <Icon id={panel.icon} size={18} />
        </span>
        <div className="wo-hold-reason-body">
          <p className="wo-hold-reason-line">
            <span className="wo-hold-reason-name">{panel.reason}</span>
            <span className="wo-hold-meta">{panel.heldByAt}</span>
          </p>
          {panel.note ? <p className="wo-hold-note">{panel.note}</p> : null}
        </div>
      </div>
      {panel.unmetSummary ? (
        <div className="wo-hold-readiness">
          <span className="wo-hold-readiness-icon" aria-hidden="true">
            <Icon id="warning" size={14} />
          </span>
          <span>{panel.unmetSummary}</span>
        </div>
      ) : null}
    </section>
  );
}

/**
 * Approved per-person Time worked strip (DESIGN.md strip C).
 * Keeps hold duration separate from working time and gives each eligible
 * person their own Start/Stop timer and Add time controls.
 */
export function TimeWorkedStrip({
  strip,
  online,
  busy,
  startButtonRef,
  startGuarded,
  onStartTimer,
  onStopTimer,
  onAddTime,
  entries,
}: {
  strip: TimeStripView;
  online: boolean;
  busy: boolean;
  startButtonRef?: RefObject<HTMLButtonElement | null>;
  startGuarded?: boolean;
  onStartTimer: () => void;
  onStopTimer: () => void;
  onAddTime: () => void;
  /** Each entry's category and its correction (#416, rule 8). */
  entries?: ReactNode;
}) {
  const headingId = useId();
  return (
    <section className="wo-time-section" aria-labelledby={headingId}>
      <div className="wo-time-head">
        <div className="wo-time-summary">
          <h2 id={headingId} className="hum-type-title-section">
            {words.timeWorked}
          </h2>
          <span className="wo-mono-reading wo-time-total">
            {strip.workedText}
          </span>
          {strip.timersStopped ? (
            <span className="wo-time-stopped-tag">{words.timersStopped}</span>
          ) : null}
          {strip.heldText ? (
            <span className="wo-time-held-separate">
              {words.onHoldLabel}{" "}
              <span className="wo-mono-reading">{strip.heldText}</span>
            </span>
          ) : null}
        </div>
        {strip.myTimer.canLog ? (
          <div className="wo-time-actions">
            {strip.myTimer.canStart ? (
              <button
                ref={startButtonRef}
                type="button"
                className="hum-btn hum-btn--primary"
                disabled={!online || busy || Boolean(startGuarded)}
                onClick={onStartTimer}
              >
                <Icon id="timer" size={15} />
                {words.startTimer}
              </button>
            ) : strip.myTimer.canStop ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={!online || busy}
                onClick={onStopTimer}
              >
                <Icon id="pause" size={15} />
                {words.stopTimer}
              </button>
            ) : null}
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online || busy}
              onClick={onAddTime}
            >
              {words.addTime}
            </button>
          </div>
        ) : null}
      </div>

      {strip.heldText ? (
        <p className="wo-time-note">{words.timeSeparateNote}</p>
      ) : null}

      {strip.myTimer.stoppedByHoldLine ? (
        <p className="wo-time-stopped-banner" role="status">
          <Icon id="hold" size={14} />
          <span>{strip.myTimer.stoppedByHoldLine}</span>
        </p>
      ) : null}

      {strip.people.length === 0 ? (
        <p className="wo-muted">{words.noTimeYet}</p>
      ) : (
        <ul className="wo-time-list">
          {strip.people.map((person) => (
            <li key={person.personId} className="wo-time-row">
              <div className="wo-time-person">
                <span className="wo-time-person-icon" aria-hidden="true">
                  <Icon id="timer" size={16} />
                </span>
                <span className="wo-time-person-name">
                  {person.name}
                  {person.isViewer ? (
                    <span className="wo-time-you"> {words.youSuffix}</span>
                  ) : null}
                </span>
                {person.running ? (
                  <span className="wo-pill is-cobalt">{words.running}</span>
                ) : (
                  <span className="wo-time-state">{words.stopped}</span>
                )}
                {person.whileOnHold ? (
                  <span className="wo-time-overlap">
                    {words.loggedWhileOnHold}
                  </span>
                ) : null}
              </div>
              <span className="wo-mono-reading wo-time-person-duration">
                {person.duration}
              </span>
            </li>
          ))}
        </ul>
      )}

      {entries}

      {strip.lateEntries.length > 0 ? (
        <div className="wo-time-late">
          <h3 className="wo-time-late-heading">{words.lateTimeHeading}</h3>
          <ul className="wo-time-late-list">
            {strip.lateEntries.map((entry) => (
              <li key={entry.reviewId} className="wo-time-late-row">
                <span>{words.lateTimeRow(entry.name, entry.detail)}</span>
                <span className="wo-pill is-amber">{entry.statusText}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/**
 * Put on hold dialog (#144-06). Requires an explicit reason and confirmation,
 * names every running timer that will stop, preserves chosen reason and note
 * on failure with Retry, and blocks writes when offline.
 */
export function PutOnHoldDialog({
  order,
  siteName,
  reasons,
  timersWarning,
  online,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  order: WorkOrder & { status: HoldableStatus };
  siteName: string;
  reasons: readonly HoldReason[];
  timersWarning: string | null;
  online: boolean;
  busy: boolean;
  error: string | null;
  onSubmit: (reasonKey: string, note: string | null) => void;
  onClose: () => void;
}) {
  const [reasonKey, setReasonKey] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const noteId = useId();

  const chosenReason = reasons.find((r) => r.key === reasonKey) ?? null;

  const submit = () => {
    if (!online || busy) return;
    if (!reasonKey) {
      setReasonError(words.reasonRequired);
      return;
    }
    const problem = holdNoteProblem(note);
    if (problem) {
      setNoteError(words.noteTooLong);
      return;
    }
    setReasonError(null);
    setNoteError(null);
    onSubmit(reasonKey, note.trim() ? note.trim() : null);
  };

  return (
    <Modal
      width={480}
      title={words.putOnHoldTitle(codeOf(order))}
      intro={words.putOnHoldIntro(order.status)}
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      note={!online ? words.offlineHoldNote : ""}
      body={
        <div className="wo-dialog-form">
          {timersWarning ? (
            <p className="wo-hold-timers-warning" role="status">
              <Icon id="timer" size={16} />
              <span>{timersWarning}</span>
            </p>
          ) : null}

          <fieldset className="wo-hold-reasons-fieldset">
            <legend className="wo-field-label">{words.reasonLegend}</legend>
            <div className="wo-hold-reason-options" role="radiogroup">
              {reasons.map((r) => {
                const checked = reasonKey === r.key;
                return (
                  <label
                    key={r.key}
                    className={`wo-hold-reason-option${checked ? " is-selected" : ""}`}
                  >
                    <input
                      type="radio"
                      name="hold-reason"
                      value={r.key}
                      checked={checked}
                      onChange={() => {
                        setReasonKey(r.key);
                        setReasonError(null);
                      }}
                    />
                    <span className="wo-hold-option-icon" aria-hidden="true">
                      <Icon id={holdReasonIconOf(r)} size={18} />
                    </span>
                    <span className="wo-hold-option-label">{r.name}</span>
                  </label>
                );
              })}
            </div>
            {reasonError ? (
              <p className="wo-field-error" role="alert">
                {reasonError}
              </p>
            ) : null}
            <p className="wo-field-help">{words.reasonListNote(siteName)}</p>
          </fieldset>

          <div className="wo-hold-note-field">
            <label htmlFor={noteId} className="wo-hold-note-label">
              {words.noteLabel}
            </label>
            <textarea
              id={noteId}
              className="hum-input wo-hold-note-input"
              rows={3}
              aria-invalid={noteError ? true : undefined}
              value={note}
              placeholder={words.notePlaceholder}
              onChange={(e) => {
                setNote(e.target.value);
                if (noteError) setNoteError(null);
              }}
            />
            {noteError ? (
              <p className="wo-field-error" role="alert">
                {noteError}
              </p>
            ) : null}
          </div>

          {error ? (
            <div className="wo-dialog-error" role="alert">
              <span>{error}</span>
              {online && !busy && reasonKey ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  onClick={() =>
                    onSubmit(reasonKey, note.trim() ? note.trim() : null)
                  }
                >
                  {words.retry}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      }
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onClose}
            disabled={busy}
          >
            {words.keepStatus(order.status)}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={!online || busy}
          >
            {busy
              ? words.saving
              : chosenReason
                ? words.confirmHoldNamed(chosenReason.name)
                : words.confirmHold}
          </button>
        </>
      }
    />
  );
}

type DialogTimeEntry = Extract<TimeEntryInput, { kind: "manual" | "stop" }>;

export function TimeEntryDialog({
  kind,
  order,
  online,
  unavailable,
  readCategories,
  onSave,
  onClose,
}: {
  kind: DialogTimeEntry["kind"];
  order: WorkOrder;
  online: boolean;
  unavailable: string | null;
  readCategories: WorkOrdersApi["timeCategories"];
  onSave: (
    entry: DialogTimeEntry,
    duration?: string,
  ) => Promise<WorkOrdersResult<unknown>>;
  onClose: () => void;
}) {
  const [category, setCategory] = useState(NORMAL_CATEGORY);
  const [categories, setCategories] = useState<WorkOrdersResult<
    TimeCategory[]
  > | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hours, setHours] = useState("0");
  const [minutes, setMinutes] = useState("30");
  const [fieldError, setFieldError] = useState<
    "hours" | "minutes" | "duration" | null
  >(null);
  const hoursId = useId();
  const minutesId = useId();
  const hoursErrorId = useId();
  const minutesErrorId = useId();
  const durationErrorId = useId();
  const hoursInput = useRef<HTMLInputElement>(null);
  const minutesInput = useRef<HTMLInputElement>(null);
  const durationInvalid = fieldError === "duration";
  const hoursInvalid = fieldError === "hours" || durationInvalid;
  const minutesInvalid = fieldError === "minutes" || durationInvalid;
  const hoursDescribedBy =
    fieldError === "hours"
      ? hoursErrorId
      : durationInvalid
        ? durationErrorId
        : undefined;
  const minutesDescribedBy =
    fieldError === "minutes"
      ? minutesErrorId
      : durationInvalid
        ? durationErrorId
        : undefined;

  useEffect(() => {
    const controller = new AbortController();
    void readCategories(order.site_id, controller.signal).then((result) => {
      if (!controller.signal.aborted) setCategories(result);
    });
    return () => controller.abort();
  }, [order.site_id, readCategories, attempt]);

  const retry = () => {
    setCategories(null);
    setAttempt((n) => n + 1);
  };
  const manual = kind === "manual";
  const problem = error ?? unavailable;
  const canSave =
    online &&
    !busy &&
    !unavailable &&
    categories?.ok === true &&
    categories.value.some((option) => option.key === category);

  const save = async (entry: DialogTimeEntry, duration?: string) => {
    setBusy(true);
    setError(null);
    const result = await onSave(entry, duration);
    if (result.ok) {
      onClose();
      return;
    }
    setBusy(false);
    setError(holdFailureMessage(result.error));
    if (result.error.error === "work_order_time_category_invalid") retry();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    if (!manual) {
      void save({ kind: "stop", reason: "stopped_by_me", category });
      return;
    }
    if (hoursInput.current?.validity.valid === false) {
      setFieldError("hours");
      return;
    }
    if (minutesInput.current?.validity.valid === false) {
      setFieldError("minutes");
      return;
    }
    const parsed = parseManualTimeInput(
      hours,
      minutes,
      new Date().toISOString(),
      category,
    );
    if (!parsed) {
      setFieldError("duration");
      return;
    }
    setFieldError(null);
    void save(parsed.entry, parsed.duration);
  };

  return (
    <Modal
      width={480}
      title={
        manual
          ? words.manualTimeTitle(codeOf(order))
          : words.stopTimeTitle(codeOf(order))
      }
      intro={manual ? words.manualTimeIntro : words.stopTimeIntro}
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      note={!online ? words.offlineTimeNote : ""}
      body={
        <div className="wo-dialog-form">
          {manual ? (
            <>
              <div className="wo-time-inputs">
                <div className="wo-time-field">
                  <label htmlFor={hoursId}>{words.hoursLabel}</label>
                  <input
                    id={hoursId}
                    ref={hoursInput}
                    type="number"
                    min={0}
                    max={24}
                    inputMode="numeric"
                    className="hum-input"
                    aria-invalid={hoursInvalid || undefined}
                    aria-describedby={hoursDescribedBy}
                    value={hours}
                    onChange={(e) => {
                      setHours(e.target.value);
                      if (fieldError) setFieldError(null);
                    }}
                  />
                  {fieldError === "hours" ? (
                    <p
                      id={hoursErrorId}
                      className="hum-field-error"
                      role="alert"
                    >
                      {words.manualTimeHoursInvalid}
                    </p>
                  ) : null}
                </div>
                <div className="wo-time-field">
                  <label htmlFor={minutesId}>{words.minutesLabel}</label>
                  <input
                    id={minutesId}
                    ref={minutesInput}
                    type="number"
                    min={0}
                    max={59}
                    inputMode="numeric"
                    className="hum-input"
                    aria-invalid={minutesInvalid || undefined}
                    aria-describedby={minutesDescribedBy}
                    value={minutes}
                    onChange={(e) => {
                      setMinutes(e.target.value);
                      if (fieldError) setFieldError(null);
                    }}
                  />
                  {fieldError === "minutes" ? (
                    <p
                      id={minutesErrorId}
                      className="hum-field-error"
                      role="alert"
                    >
                      {words.manualTimeMinutesInvalid}
                    </p>
                  ) : null}
                </div>
              </div>
              {durationInvalid ? (
                <p
                  id={durationErrorId}
                  className="hum-field-error"
                  role="alert"
                >
                  {words.manualTimeInvalid}
                </p>
              ) : null}
            </>
          ) : null}
          {categories === null ? (
            <div role="status">
              <span className="sr-only">{words.timeCategoriesLoading}</span>
              <span
                className="skeleton wo-time-category-skeleton"
                aria-hidden="true"
              />
            </div>
          ) : categories.ok ? (
            <TimeCategoryControl
              categories={categories.value}
              selected={category}
              disabled={busy || !online || Boolean(unavailable)}
              onChoose={(key) => {
                setCategory(key);
                setError(null);
              }}
            />
          ) : (
            <div className="wo-time-field">
              <p className="hum-field-error" role="alert">
                {words.timeCategoriesFailed}
              </p>
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={retry}
                disabled={!online}
              >
                {t("web.work-orders-copy.workOrdersCopy.tryAgain")}
              </button>
            </div>
          )}
          {problem ? (
            <p className="wo-dialog-error" role="alert">
              {problem}
            </p>
          ) : null}
        </div>
      }
      actions={
        <>
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            onClick={onClose}
            disabled={busy}
          >
            {words.cancel}
          </button>
          <button
            type="submit"
            className="hum-btn hum-btn--primary"
            disabled={!canSave}
          >
            {busy
              ? words.saving
              : manual
                ? words.manualTimeSubmit
                : words.stopTimer}
          </button>
        </>
      }
    />
  );
}

const standardCategories = [
  { key: NORMAL_CATEGORY, icon: "clock" },
  { key: "overtime", icon: "timer" },
  { key: "travel", icon: "pin" },
] as const;

function TimeCategoryControl({
  categories,
  selected,
  disabled,
  onChoose,
}: {
  categories: TimeCategory[];
  selected: string;
  disabled: boolean;
  onChoose: (key: string) => void;
}) {
  const radioName = useId();
  const extraId = useId();
  const extra = categories.filter(
    ({ key }) => !standardCategories.some((standard) => standard.key === key),
  );
  return (
    <fieldset className="wo-time-categories" disabled={disabled}>
      <legend>{words.timeCategory}</legend>
      <div className="hum-segmented">
        {standardCategories.map(({ key, icon }) => {
          const category = categories.find((option) => option.key === key);
          if (!category) return null;
          return (
            <label key={key}>
              <input
                type="radio"
                name={radioName}
                value={key}
                checked={selected === key}
                onChange={() => onChoose(key)}
              />
              <Icon id={icon} size={16} />
              {timeCategoryText(category)}
            </label>
          );
        })}
      </div>
      {extra.length ? (
        <div className="wo-time-field">
          <label htmlFor={extraId}>{words.moreTimeCategories}</label>
          <div className="wo-time-extra-category">
            <Icon id="clock" size={16} />
            <select
              id={extraId}
              className="hum-input"
              value={extra.some(({ key }) => selected === key) ? selected : ""}
              onChange={(event) => onChoose(event.target.value)}
            >
              <option value="" disabled>
                {words.timeCategory}
              </option>
              {extra.map((category) => (
                <option key={category.key} value={category.key}>
                  {timeCategoryText(category)}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : null}
    </fieldset>
  );
}
