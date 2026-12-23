import { t } from "@hum/i18n/web";
import { type ReadinessCheckName, readinessCheckLabels } from "@hum/session";
import {
  Fragment,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
} from "react";
import { lookIsNext } from "../look.ts";
import { readinessCopy } from "../readiness-copy.ts";
import { recordPageCopy as words } from "../record-page-copy.ts";
import {
  type LeadBlock,
  type LeadButton,
  type leadTimerOf,
  type RecordWidth,
  recordWidthOf,
} from "../record-page-model.ts";
import { Icon } from "../shell/Icon.tsx";
import { holdCopy } from "../work-order-hold-copy.ts";

const TIER_QUERIES = [600, 768, 1024, 1280].map((px) => `(width >= ${px}px)`);

function subscribeWidth(onChange: () => void) {
  const lists = TIER_QUERIES.map((query) => window.matchMedia(query));
  for (const list of lists) list.addEventListener("change", onChange);
  return () => {
    for (const list of lists) list.removeEventListener("change", onChange);
  };
}

export function useRecordWidth(): RecordWidth {
  return useSyncExternalStore(subscribeWidth, () =>
    recordWidthOf(window.innerWidth),
  );
}

export function RecordPager({
  pager,
  onOpen,
}: {
  pager: { prev: string | null; next: string | null };
  onOpen: (id: string) => void;
}) {
  const { prev, next } = pager;
  return (
    <div className="wo-pager">
      <button
        type="button"
        className="hum-btn hum-btn--secondary wo-pager-step is-back"
        aria-label={words.previous}
        disabled={prev === null}
        onClick={() => prev !== null && onOpen(prev)}
      >
        <Icon id="chevron-right" size={16} />
      </button>
      <button
        type="button"
        className="hum-btn hum-btn--secondary wo-pager-step"
        aria-label={words.next}
        disabled={next === null}
        onClick={() => next !== null && onOpen(next)}
      >
        <Icon id="chevron-right" size={16} />
      </button>
    </div>
  );
}

export type RowButton = LeadButton | "stopTimer";

export function LeadAction({
  button,
  buttonRef,
  disabled,
  busy,
  guarded,
  describedBy,
  onStart,
  onStartTimer,
  onStopTimer,
}: {
  button: RowButton;
  buttonRef: RefObject<HTMLButtonElement | null>;
  disabled: boolean;
  busy: boolean;
  guarded: boolean;
  describedBy?: string;
  onStart: () => void;
  onStartTimer: () => void;
  onStopTimer: () => void;
}) {
  if (button === "stopTimer")
    return (
      <button
        ref={buttonRef}
        type="button"
        className="hum-btn hum-btn--secondary"
        disabled={disabled || busy}
        onClick={onStopTimer}
      >
        {holdCopy.stopTimer}
      </button>
    );
  if (button === "startTimer")
    return (
      <button
        ref={buttonRef}
        type="button"
        className="hum-btn hum-btn--primary"
        disabled={disabled || busy}
        aria-disabled={guarded ? true : undefined}
        aria-busy={busy ? true : undefined}
        onClick={() => {
          if (!guarded) onStartTimer();
        }}
      >
        <Icon id="timer" size={15} />
        {words.startTimer}
      </button>
    );
  const waits = button === "startBlocked" && lookIsNext();
  return (
    <button
      ref={buttonRef}
      type="button"
      className={`hum-btn hum-btn--${waits ? "secondary" : "primary"}`}
      disabled={disabled || busy || button === "startBlocked"}
      aria-busy={busy ? true : undefined}
      aria-describedby={describedBy}
      onClick={onStart}
    >
      {waits ? <Icon id="lock" size={14} /> : null}
      {words.startWork}
    </button>
  );
}

export function NextStepBlock({
  block,
  timer = null,
  action,
  checks,
  onReview,
}: {
  block: LeadBlock;
  /** The new look's running timer. */
  timer?: ReturnType<typeof leadTimerOf>;
  checks: readonly ReadinessCheckName[];
  onReview: () => void;
  action: (button: RowButton, describedBy?: string) => ReactNode;
}) {
  const headingId = useId();
  const reasonId = useId();
  // Start timer and Stop timer are one button, so focus stays on it.
  const buttons: RowButton[] = [
    ...(block.button ? [block.button] : []),
    ...(timer?.canStop ? (["stopTimer"] as const) : []),
  ];
  return (
    <section
      className={`wo-lead${block.lifted ? " lift" : ""}`}
      aria-labelledby={headingId}
    >
      <h2 id={headingId} className="hum-type-meta wo-lead-eyebrow">
        {words.nextStep}
      </h2>
      {checks.length ? (
        <>
          {block.blockedReason ? null : (
            <p className="wo-lead-sentence">{block.sentence}</p>
          )}
          <ul className="wo-lead-checks">
            {[...checks]
              .sort(
                (a, b) =>
                  Number(b === "permit_or_lockout") -
                  Number(a === "permit_or_lockout"),
              )
              .map((check) => {
                const permit = check === "permit_or_lockout";
                return (
                  <li key={check}>
                    <Icon id={permit ? "lock" : "warning"} size={16} />
                    <strong>{readinessCheckLabels[check]}</strong>
                    <span>
                      {permit
                        ? t("web.record-page.confirmFirst")
                        : readinessCopy.notMet}
                    </span>
                  </li>
                );
              })}
          </ul>
        </>
      ) : (
        <p className="wo-lead-sentence">{block.sentence}</p>
      )}
      {block.button || timer ? (
        <div className={`wo-lead-action${timer ? " is-timing" : ""}`}>
          {timer ? (
            <p className="nq-running">
              <Icon id="timer" size={16} />
              <span aria-hidden="true">{timer.runningFor}</span>
              <span className="sr-only">
                {t("web.orderPage.timerRunning", { time: timer.runningFor })}
              </span>
            </p>
          ) : null}
          {buttons.map((button, index) => (
            <Fragment key={index}>
              {action(button, block.blockedReason ? reasonId : undefined)}
            </Fragment>
          ))}
          {block.blockedReason ? (
            <p id={reasonId} className="sr-only">
              {block.blockedReason}
            </p>
          ) : null}
          {checks.length ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={onReview}
            >
              {t("web.record-page.reviewChecks")}
              <Icon id="arrow-down" size={14} />
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export function RecordWatch({
  recordId,
  sentence,
  onStep,
  focusArmed,
  focusReady,
  focusTarget,
  onFocused,
}: {
  recordId: string;
  sentence: string | null;
  onStep: (sentence: string) => void;
  focusArmed: boolean;
  focusReady: boolean;
  focusTarget: RefObject<HTMLElement | null>;
  onFocused: () => void;
}) {
  const last = useRef({ recordId, sentence });
  useEffect(() => {
    const was = last.current;
    last.current = { recordId, sentence };
    if (
      was.recordId === recordId &&
      was.sentence !== null &&
      sentence !== null &&
      was.sentence !== sentence
    )
      onStep(sentence);
  }, [recordId, sentence, onStep]);
  useEffect(() => {
    if (!focusArmed || !focusReady) return;
    focusTarget.current?.focus();
    onFocused();
  }, [focusArmed, focusReady, focusTarget, onFocused]);
  return null;
}
