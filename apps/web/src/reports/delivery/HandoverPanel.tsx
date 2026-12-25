import { t } from "@hum/i18n/web";
import {
  MAX_REPORT_TEXT,
  projectReportHandover,
  type ReportFigureRef,
  type ReportHandoverLine,
  type ReportHandoverWithheld,
  type ReportUncheckedText,
} from "@hum/session";
import { useEffect, useId, useRef, useState } from "react";
import { Badge } from "@/badge.tsx";
import { momentText } from "../../audit-model.ts";
import { Icon } from "../../shell/Icon.tsx";
import { OfflineNote } from "../../shell/States.tsx";
import { useSender } from "../../shell/useSender.ts";
import type { DeliverableReport } from "./delivery-session.ts";
import { sourceKey } from "./follow.ts";
import {
  type HandoverProblem,
  type HandoverSession,
  type HandoverState,
  hasUnsavedWords,
} from "./handover-session.ts";

function problemText(problem: HandoverProblem): string {
  switch (problem) {
    case "busy":
      return t("web.report-delivery.problem.busy");
    case "failed":
      return t("web.report-delivery.problem.failed");
    case "gone":
      return t("web.report-delivery.handover.gone");
    case "stale":
      return t("web.report-delivery.handover.stale");
    case "changed":
      return t("web.report-delivery.handover.changed");
    case "unsupported":
      return t("web.report-delivery.handover.unsupported");
    case "offline":
      return t("web.report-delivery.handover.offline");
    case "server_error":
      return t("web.report-delivery.problem.server");
  }
}

function noDraftText(reason: NonNullable<HandoverState["noDraft"]>): string {
  switch (reason) {
    case "ai_off":
      return t("web.report-delivery.handover.aiOff");
    case "unavailable":
      return t("web.report-delivery.handover.aiUnavailable");
    case "no_figures":
      return t("web.report-delivery.handover.noFigures");
  }
}

function withheldText(reason: ReportHandoverWithheld["reason"]): string {
  switch (reason) {
    case "outdated":
      return t("web.report-delivery.handover.withheldOutdated");
    case "other_report":
      return t("web.report-delivery.handover.withheldOther");
    case "not_checked":
      return t("web.report-delivery.handover.withheldUnchecked");
  }
}

function PersonWords({ words }: { words: ReportUncheckedText }) {
  return (
    <div className="rdel-unchecked">
      <p className="hum-type-meta">{words.label}</p>
      <p className="hum-type-body">{words.text}</p>
    </div>
  );
}

/** A button that shows it is working until what it sent is answered. */
function SendButton({
  busy,
  disabled,
  describedBy,
  onSend,
  children,
}: {
  busy: boolean;
  disabled: boolean;
  describedBy?: string;
  onSend: () => void;
  children: string;
}) {
  const { sending, sends } = useSender(busy);
  return (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      aria-describedby={describedBy}
      aria-busy={sending || undefined}
      disabled={disabled}
      onClick={(event) => {
        sends(event.currentTarget);
        onSend();
      }}
    >
      {children}
    </button>
  );
}

function Line({
  line,
  disabled,
  busy,
  session,
  onRejected,
  onOpenFigure,
}: {
  line: ReportHandoverLine;
  disabled: boolean;
  /** Anything of this handover is being saved. */
  busy: boolean;
  session: HandoverSession;
  onRejected: () => void;
  onOpenFigure?: (figure: ReportFigureRef) => void;
}) {
  const id = useId();
  const [note, setNote] = useState<string | null>(null);
  const { sending, sends } = useSender(busy);
  const decide = (
    decision: "confirmed" | "edited" | "rejected",
    words: string | null = null,
  ) => session.decide({ line: line.id, decision, note: words });
  return (
    <li className="wk-draft-row rdel-line">
      <p id={`${id}-text`} className="hum-type-row-title">
        {line.checked.text}
      </p>
      <Badge
        color={line.decision === "drafted" ? "amber" : "clear"}
        className="pill-start"
      >
        {line.decision === "drafted"
          ? t("web.report-delivery.handover.needsCheck")
          : line.decision === "confirmed"
            ? t("web.report-delivery.handover.confirmed")
            : t("web.report-delivery.handover.withNote")}
      </Badge>
      {line.chart_title ? <PersonWords words={line.chart_title} /> : null}
      {line.note && note === null ? <PersonWords words={line.note} /> : null}
      {note !== null ? (
        <div className="hum-field">
          <label className="hum-label" htmlFor={`${id}-note`}>
            {t("web.report-delivery.handover.noteLabel")}
          </label>
          <textarea
            id={`${id}-note`}
            className="hum-input wk-textarea"
            maxLength={MAX_REPORT_TEXT}
            value={note}
            disabled={busy}
            onChange={(event) => setNote(event.target.value)}
          />
          <div className="wk-row-actions">
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={disabled || note.trim() === ""}
              aria-busy={sending || undefined}
              onClick={async (event) => {
                sends(event.currentTarget);
                if (await decide("edited", note.trim())) setNote(null);
              }}
            >
              {t("web.report-delivery.handover.saveNote")}
            </button>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={busy}
              onClick={() => setNote(null)}
            >
              {t("web.report-delivery.cancel")}
            </button>
          </div>
        </div>
      ) : (
        <div className="wk-row-actions">
          {line.decision !== "confirmed" ? (
            <SendButton
              busy={busy}
              disabled={disabled}
              describedBy={`${id}-text`}
              onSend={() => void decide("confirmed")}
            >
              {line.decision === "edited"
                ? t("web.report-delivery.handover.removeNote")
                : t("web.report-delivery.handover.confirm")}
            </SendButton>
          ) : null}
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            aria-describedby={`${id}-text`}
            disabled={disabled}
            onClick={() => setNote(line.note?.text ?? "")}
          >
            {line.note
              ? t("web.report-delivery.handover.editNote")
              : t("web.report-delivery.handover.addNote")}
          </button>
          <SendButton
            busy={busy}
            disabled={disabled}
            describedBy={`${id}-text`}
            onSend={async () => {
              if (await decide("rejected")) onRejected();
            }}
          >
            {t("web.report-delivery.handover.reject")}
          </SendButton>
          {onOpenFigure ? (
            <button
              type="button"
              className="wk-link"
              aria-describedby={`${id}-text`}
              onClick={() =>
                onOpenFigure({ chart: line.chart, group: line.group })
              }
            >
              {t("web.report-delivery.handover.showRecords")}
            </button>
          ) : null}
        </div>
      )}
    </li>
  );
}

function DiscardAsk({
  busy,
  onKeep,
  onDiscard,
}: {
  busy: boolean;
  onKeep: () => void;
  onDiscard: () => void;
}) {
  const id = useId();
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => keep.current?.focus(), []);
  return (
    <div
      className="wk-discard"
      role="alertdialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onKeep();
      }}
    >
      <p id={`${id}-title`} className="hum-type-title-section wk-discard-title">
        {t("web.report-delivery.handover.discardTitle")}
      </p>
      <p id={`${id}-body`} className="wk-discard-body">
        {t("web.report-delivery.handover.discardBody")}
      </p>
      <div className="wk-row-actions">
        <button
          ref={keep}
          type="button"
          className="hum-btn hum-btn--secondary"
          onClick={onKeep}
        >
          {t("web.report-delivery.handover.keep")}
        </button>
        <button
          type="button"
          className="hum-btn is-destructive"
          disabled={busy}
          onClick={onDiscard}
        >
          {t("web.report-delivery.handover.discard")}
        </button>
      </div>
    </div>
  );
}

/** A shift handover: the person's words, and lines Hum checked, kept apart. */
export function HandoverPanel({
  state,
  session,
  report,
  timeZone,
  online,
  fileBusy,
  onPdf,
  onOpenFigure,
}: {
  state: HandoverState;
  session: HandoverSession;
  report: DeliverableReport;
  timeZone: string;
  online: boolean;
  /** Another file is being made; Hum makes one at a time. */
  fileBusy: boolean;
  /** Previews the saved handover as a PDF. */
  onPdf: (handover: string) => void;
  /** Opens the records behind a figure, where the caller can show them. */
  onOpenFigure?: (figure: ReportFigureRef) => void;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const discard = useRef<HTMLButtonElement>(null);
  const [asking, setAsking] = useState(false);
  const saving = useSender(state.busy === "saving");
  const previewing = useSender(state.busy === "saving");
  const { source, run: shownRun } = report;
  useEffect(() => {
    void session.check(source, shownRun);
  }, [session, source, shownRun]);

  const { phase, run, saved, busy, problem, earlier } = state;
  const notice = problem ? (
    <div className="rdel-notice" role="alert">
      <p className="wk-inline-error">{problemText(problem)}</p>
      {phase === "problem" || problem === "stale" ? (
        <button
          type="button"
          className="hum-btn hum-btn--secondary"
          disabled={!online}
          onClick={() => void session.again()}
        >
          {t("web.report-delivery.handover.checkAgain")}
        </button>
      ) : null}
    </div>
  ) : null;

  if (phase === "closed" || phase === "preparing")
    return (
      <div className="rdel-status is-inset">
        <p className="hum-type-row-title" role="status">
          {state.cancelling
            ? t("web.report-delivery.cancelling")
            : t("web.report-delivery.handover.checking")}
        </p>
        {state.progress && state.progress.total > 0 ? (
          <div className="rdel-progress">
            <progress
              aria-label={t("web.report-delivery.progressLabel")}
              max={state.progress.total}
              value={state.progress.done}
            />
            <span className="hum-type-meta">
              {t("web.report-delivery.progress", {
                done: state.progress.done,
                total: state.progress.total,
              })}
            </span>
          </div>
        ) : null}
        {state.offline ? (
          <p className="hum-type-meta">
            {t("web.report-delivery.workingOffline")}
          </p>
        ) : null}
        {phase === "preparing" && !run ? (
          <div className="wk-row-actions">
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={state.cancelling}
              onClick={session.cancel}
            >
              {t("web.report-delivery.cancel")}
            </button>
          </div>
        ) : null}
      </div>
    );

  if (phase !== "ready" || !run)
    return (
      <>
        {phase === "cancelled" ? (
          <div className="rdel-notice">
            <p className="hum-type-body" role="status">
              {t("web.report-delivery.handover.cancelled")}
            </p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={!online}
              onClick={() => void session.again()}
            >
              {t("web.report-delivery.startAgain")}
            </button>
          </div>
        ) : (
          notice
        )}
        {state.words.trim() !== "" ? (
          <div className="rdel-unchecked">
            <p className="hum-type-meta">
              {t("web.report-delivery.handover.unsavedWords")}
            </p>
            <p className="hum-type-body">{state.words}</p>
          </div>
        ) : null}
      </>
    );

  const shown = saved && projectReportHandover(saved, run);
  const lines = shown?.summary?.statements ?? [];
  const withheld = shown?.withheld ?? [];
  const toCheck = lines.filter(({ decision }) => decision === "drafted").length;
  const current =
    state.source !== null && sourceKey(state.source) === sourceKey(source);
  const locked = !online || busy !== null || !current || problem === "stale";
  const others = earlier.filter((each) => each.id !== saved?.id);
  const unsaved = hasUnsavedWords(state);
  const empty = saved === null && state.words.trim() === "";

  return (
    <>
      {online ? null : (
        <OfflineNote body={t("web.report-delivery.handover.offline")} />
      )}
      {notice}
      <section className="wk-section" aria-labelledby={`${id}-words`}>
        <div className="hum-field">
          <label
            id={`${id}-words`}
            className="hum-label"
            htmlFor={`${id}-commentary`}
          >
            {t("web.report-delivery.handover.commentary")}
          </label>
          <textarea
            id={`${id}-commentary`}
            className="hum-input wk-textarea rdel-commentary"
            maxLength={MAX_REPORT_TEXT}
            aria-describedby={`${id}-help`}
            value={state.words}
            disabled={busy === "saving" || busy === "discarding"}
            onChange={(event) => session.type(event.target.value)}
          />
          <p id={`${id}-help`} className="hum-field-help">
            {t("web.report-delivery.handover.commentaryHelp")}
          </p>
        </div>
      </section>

      <section className="wk-section" aria-labelledby={`${id}-lines`}>
        <h3
          ref={heading}
          id={`${id}-lines`}
          className="wk-section-title"
          tabIndex={-1}
        >
          {shown?.summary?.label ?? t("web.report-delivery.handover.summary")}
        </h3>
        {lines.length === 0 && withheld.length === 0 ? (
          <>
            <p className="hum-type-body rdel-quiet">
              {t("web.report-delivery.handover.summaryHelp")}
            </p>
            <div className="wk-row-actions">
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={locked}
                aria-busy={busy === "drafting" || undefined}
                onClick={() => void session.draft()}
              >
                <Icon id="sparkles" size={14} />
                {busy === "drafting"
                  ? t("web.report-delivery.handover.drafting")
                  : t("web.report-delivery.handover.draft")}
              </button>
            </div>
          </>
        ) : null}
        {state.noDraft ? (
          <p className="hum-type-meta" role="status">
            {noDraftText(state.noDraft)}
          </p>
        ) : null}
        {lines.length > 0 ? (
          <ul className="wk-list">
            {lines.map((line) => (
              <Line
                key={line.id}
                line={line}
                disabled={locked}
                busy={busy !== null}
                session={session}
                onRejected={() => heading.current?.focus()}
                onOpenFigure={onOpenFigure}
              />
            ))}
          </ul>
        ) : null}
        {withheld.length > 0 ? (
          <ul className="wk-list">
            {withheld.map((line, at) => (
              <li key={line.id} className="wk-draft-row rdel-line">
                <p id={`${id}-held-${at}`} className="hum-type-body">
                  {withheldText(line.reason)}
                </p>
                <div className="wk-row-actions">
                  <SendButton
                    busy={busy !== null}
                    disabled={locked}
                    describedBy={`${id}-held-${at}`}
                    onSend={async () => {
                      const removed = await session.decide({
                        line: line.id,
                        decision: "rejected",
                        note: null,
                      });
                      if (removed) heading.current?.focus();
                    }}
                  >
                    {t("web.report-delivery.handover.removeLine")}
                  </SendButton>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        {lines.length + withheld.length > 1 ? (
          <div className="wk-row-actions">
            <SendButton
              busy={busy !== null}
              disabled={locked}
              onSend={async () => {
                if (await session.discardSummary()) heading.current?.focus();
              }}
            >
              {t("web.report-delivery.handover.removeSummary")}
            </SendButton>
          </div>
        ) : null}
      </section>

      {asking ? (
        <DiscardAsk
          busy={busy !== null || !online}
          onKeep={() => {
            setAsking(false);
            requestAnimationFrame(() => discard.current?.focus());
          }}
          onDiscard={async () => {
            await session.discard();
            setAsking(false);
            requestAnimationFrame(() => heading.current?.focus());
          }}
        />
      ) : (
        <div className="rdel-finish">
          <p className="hum-type-meta" role="status">
            {busy === "saving"
              ? t("web.report-delivery.saving")
              : toCheck > 0
                ? t("web.report-delivery.handover.toCheck", { count: toCheck })
                : unsaved
                  ? t("web.report-delivery.handover.unsaved")
                  : saved
                    ? t("web.report-delivery.handover.saved")
                    : t("web.report-delivery.handover.private")}
          </p>
          <div className="wk-row-actions">
            <button
              ref={discard}
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={empty || busy !== null || (saved !== null && !online)}
              onClick={() => setAsking(true)}
            >
              {t("web.report-delivery.handover.discard")}
            </button>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              disabled={locked || !unsaved}
              aria-busy={saving.sending || undefined}
              onClick={(event) => {
                saving.sends(event.currentTarget);
                void session.save();
              }}
            >
              {t("web.report-delivery.save")}
            </button>
            <button
              type="button"
              className="hum-btn hum-btn--primary"
              disabled={locked || empty || fileBusy}
              aria-busy={previewing.sending || undefined}
              onClick={async (event) => {
                previewing.sends(event.currentTarget);
                const ready = await session.ready();
                if (ready) onPdf(ready);
              }}
            >
              {t("web.report-delivery.previewPdf")}
            </button>
          </div>
        </div>
      )}

      {others.length > 0 || saved ? (
        <section className="wk-section" aria-labelledby={`${id}-others`}>
          <h3 id={`${id}-others`} className="wk-section-title">
            {t("web.report-delivery.handover.others")}
          </h3>
          <div className="wk-row-actions">
            {saved ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={locked}
                onClick={() => void session.pick(null)}
              >
                {t("web.report-delivery.handover.startNew")}
              </button>
            ) : null}
            {others.map((each) => (
              <button
                key={each.id}
                type="button"
                className="wk-link"
                disabled={locked}
                onClick={() => void session.pick(each.id)}
              >
                {t("web.report-delivery.handover.openEarlier", {
                  time: momentText(each.updated_at, timeZone),
                })}
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
