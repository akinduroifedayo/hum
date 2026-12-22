import {
  type BacklogChange,
  type BacklogChangeSection,
  type BacklogChangeView,
  backlogCauseText,
  backlogChangeCopy,
  backlogChangeFacts,
  backlogChangeSections,
  backlogChangeText,
  backlogCopy,
  backlogFollowUpReply,
  backlogGapText,
  backlogOrderChangeText,
  backlogPlaceText,
  compareBacklog,
  MAX_BACKLOG_QUESTION_LENGTH,
  supportsBacklogCause,
} from "@hum/session";
import { useEffect, useRef, useState } from "react";
import { LoadFailed, SkeletonLines, TryAgain } from "../shell/States.tsx";
import { BacklogRow } from "./BacklogReport.tsx";
import type { BacklogChangeRead } from "./useBacklogChange.ts";

type OpenOrder = ((id: string) => void) | undefined;

export function BacklogChangePanel({
  change,
  timeZone,
  onOpenOrder,
}: {
  change: BacklogChangeRead;
  timeZone: string;
  onOpenOrder: OpenOrder;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { answer, online, work } = change;
  if (change.refused) return null;
  if (!answer) {
    if (!online) return null;
    return change.failed ? (
      <LoadFailed
        className="wash-card pmc-failed"
        title={backlogChangeCopy.loadFailed}
        body={backlogCopy.errorBody}
        onRetry={change.retry}
        busy={change.loading}
      />
    ) : (
      <div className="pmc-card wash-card">
        <SkeletonLines rows={2} label={backlogChangeCopy.loading} />
      </div>
    );
  }

  const { before, after, insight } = answer;
  const compared =
    before.state === "available" ? compareBacklog(before, after) : null;
  const locked = !online || work === "busy";
  const afterSave = (saved: boolean) => {
    if (saved) heading.current?.focus();
  };
  return (
    <section
      className="pmc-plate wash-card"
      aria-labelledby="backlog-change-title"
    >
      <header className="pmc-plate-head">
        <h2
          id="backlog-change-title"
          className="hum-type-title-section"
          tabIndex={-1}
          ref={heading}
        >
          {backlogChangeCopy.title}
        </h2>
        {insight.ai ? (
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={locked}
            onClick={() =>
              void change.setHidden(!insight.hidden).then(afterSave)
            }
          >
            {insight.hidden ? backlogChangeCopy.show : backlogChangeCopy.hide}
          </button>
        ) : null}
      </header>
      <div className="pmc-change">
        {change.failed ? (
          <div className="pmc-change-actions" role="alert">
            <p>{backlogChangeCopy.loadFailed}</p>
            <TryAgain onClick={change.retry} busy={change.loading} />
          </div>
        ) : null}
        {work === "failed" ? (
          <p role="alert">{backlogChangeCopy.requestFailed}</p>
        ) : null}
        {compared ? (
          <>
            {insight.offered ? (
              <Observation compared={compared} timeZone={timeZone} />
            ) : null}
            <div className="pmc-change-actions">
              <ViewButton
                change={change}
                view="jobs"
                label={backlogChangeCopy.viewJobs}
              />
              <ViewButton
                change={change}
                view="explain"
                label={backlogChangeCopy.explain}
              />
              <ViewButton
                change={change}
                view="priority"
                label={backlogChangeCopy.byPriority}
              />
              {insight.ai ? (
                <ViewButton
                  change={change}
                  view="ask"
                  label={backlogChangeCopy.askHum}
                />
              ) : null}
              {insight.offered ? (
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={locked}
                  onClick={() => void change.dismiss().then(afterSave)}
                >
                  {backlogChangeCopy.dismiss}
                </button>
              ) : null}
            </div>
          </>
        ) : before.state === "unavailable" ? (
          <p>{backlogGapText(before, timeZone)}</p>
        ) : null}
      </div>
      {compared && change.view === "explain" ? (
        <Explanation
          compared={compared}
          change={change}
          ai={insight.ai}
          locked={locked}
          timeZone={timeZone}
        />
      ) : null}
      {compared && insight.ai && change.view === "ask" ? (
        <AskHum
          key={after.site_id}
          change={change}
          locked={locked}
          timeZone={timeZone}
          onOpenOrder={onOpenOrder}
        />
      ) : null}
      {compared && (change.view === "jobs" || change.view === "priority") ? (
        <Jobs
          compared={compared}
          sections={backlogChangeSections(compared, change.view, timeZone)}
          onOpenOrder={onOpenOrder}
        />
      ) : null}
    </section>
  );
}

function Jobs({
  compared,
  sections,
  onOpenOrder,
}: {
  compared: BacklogChange;
  sections: BacklogChangeSection[];
  onOpenOrder: OpenOrder;
}) {
  return (
    <>
      {sections.map(({ key, title, orders }) => (
        <section key={key} aria-labelledby={`backlog-change-${key}`}>
          <header className="pmc-band">
            <h3 id={`backlog-change-${key}`}>{title}</h3>
          </header>
          <ul className="pmc-rows">
            {orders.map((order) => (
              <li key={order.id}>
                <BacklogRow
                  order={order}
                  note={backlogOrderChangeText(compared, order.id)}
                  onOpen={onOpenOrder}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function AskHum({
  change,
  locked,
  timeZone,
  onOpenOrder,
}: {
  change: BacklogChangeRead;
  locked: boolean;
  timeZone: string;
  onOpenOrder: OpenOrder;
}) {
  const { followUp, online, work } = change;
  const field = useRef<HTMLInputElement>(null);
  const [question, setQuestion] = useState("");
  const [fresh] = useState(followUp === null);
  useEffect(() => {
    if (fresh) field.current?.focus();
  }, [fresh]);
  const reply = followUp ? backlogFollowUpReply(followUp, timeZone) : null;
  return (
    <>
      <form
        className="pmc-change"
        onSubmit={(event) => {
          event.preventDefault();
          if (!locked && question.trim()) void change.askFollowUp(question);
        }}
      >
        <label className="hum-label" htmlFor="backlog-question">
          {backlogChangeCopy.question}
        </label>
        <div className="pmc-change-actions">
          <input
            id="backlog-question"
            ref={field}
            type="text"
            className="hum-input"
            autoComplete="off"
            maxLength={MAX_BACKLOG_QUESTION_LENGTH}
            aria-describedby="backlog-question-help"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
          />
          <button
            type="submit"
            className="hum-btn hum-btn--secondary"
            disabled={!online}
            aria-busy={work === "busy" || undefined}
          >
            {backlogChangeCopy.ask}
          </button>
        </div>
        <p id="backlog-question-help" className="pmc-note">
          {backlogChangeCopy.questionHelp}
        </p>
        <p role="status">{reply?.text}</p>
      </form>
      {followUp && reply ? (
        <Jobs
          compared={followUp.about}
          sections={reply.sections}
          onOpenOrder={onOpenOrder}
        />
      ) : null}
    </>
  );
}

function Observation({
  compared,
  timeZone,
}: {
  compared: BacklogChange;
  timeZone: string;
}) {
  const { attribution } = compared;
  const lead =
    attribution.state === "complete" ? attribution.places[0] : undefined;
  return (
    <div>
      <p className="hum-type-row-title">
        {backlogChangeText(compared, timeZone)}
      </p>
      {lead ? <p>{backlogPlaceText(lead)}</p> : null}
    </div>
  );
}

function ViewButton({
  change,
  view,
  label,
}: {
  change: BacklogChangeRead;
  view: BacklogChangeView;
  label: string;
}) {
  const open = change.view === view;
  return (
    <button
      type="button"
      className="hum-btn hum-btn--secondary"
      aria-expanded={open}
      onClick={() => change.show(open ? null : view)}
    >
      {label}
    </button>
  );
}

function Explanation({
  compared,
  change,
  ai,
  locked,
  timeZone,
}: {
  compared: BacklogChange;
  change: BacklogChangeRead;
  ai: boolean;
  locked: boolean;
  timeZone: string;
}) {
  const { causes } = change;
  const supported =
    causes?.state === "answered"
      ? causes.causes.filter((cause) => supportsBacklogCause(compared, cause))
      : [];
  return (
    <>
      <div className="pmc-change">
        <h3 className="hum-type-row-title">{backlogChangeCopy.facts}</h3>
        <ul>
          {backlogChangeFacts(compared, timeZone).map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      </div>
      {ai || causes ? (
        <div className="pmc-change" aria-live="polite">
          <h3 className="hum-type-row-title">{backlogChangeCopy.causes}</h3>
          {supported.length > 0 ? (
            <>
              <p className="pmc-note">{backlogChangeCopy.causesNote}</p>
              <ul>
                {supported.map((cause) => (
                  <li key={cause.kind}>{backlogCauseText(compared, cause)}</li>
                ))}
              </ul>
            </>
          ) : causes ? (
            <p>
              {causes.state === "ai_off"
                ? backlogChangeCopy.causesOff
                : causes.state === "unavailable"
                  ? backlogChangeCopy.causesFailed
                  : backlogChangeCopy.noCauses}
            </p>
          ) : null}
          {causes === null || causes.state === "unavailable" ? (
            <div className="pmc-change-actions">
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                disabled={locked}
                aria-busy={change.work === "busy" || undefined}
                onClick={() => void change.findCauses()}
              >
                {backlogChangeCopy.findCauses}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
