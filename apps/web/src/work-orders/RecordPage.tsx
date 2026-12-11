import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
} from "react";
import { recordPageCopy as words } from "../record-page-copy.ts";
import {
  type LeadBlock,
  type LeadButton,
  type RecordWidth,
  recordWidthOf,
} from "../record-page-model.ts";
import { Icon } from "../shell/Icon.tsx";

// The open work order as a full page (#819, DESIGN.md "Web record page").

/** The step-down floors in `recordWidthOf`, as media queries. */
const TIER_QUERIES = [600, 768, 1024, 1280].map((px) => `(width >= ${px}px)`);

function subscribeWidth(onChange: () => void) {
  const lists = TIER_QUERIES.map((query) => window.matchMedia(query));
  for (const list of lists) list.addEventListener("change", onChange);
  return () => {
    for (const list of lists) list.removeEventListener("change", onChange);
  };
}

/** The record page's width tier, read from the window in CSS px. */
export function useRecordWidth(): RecordWidth {
  return useSyncExternalStore(subscribeWidth, () =>
    recordWidthOf(window.innerWidth),
  );
}

/** `Previous` and `Next` in the list's current order, as the Conflict Inbox pager. */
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

/**
 * The lead's one primary: `Start work` (the Change status move, its start
 * warning and Permit or lockout block) or `Start timer`. The guard after
 * Resume keeps `Start timer` focusable, so focus can land on it.
 */
export function LeadAction({
  button,
  buttonRef,
  disabled,
  busy,
  guarded,
  describedBy,
  onStart,
  onStartTimer,
}: {
  button: LeadButton;
  buttonRef: RefObject<HTMLButtonElement | null>;
  disabled: boolean;
  busy: boolean;
  guarded: boolean;
  describedBy?: string;
  onStart: () => void;
  onStartTimer: () => void;
}) {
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
  return (
    <button
      ref={buttonRef}
      type="button"
      className="hum-btn hum-btn--primary"
      disabled={disabled || busy || button === "startBlocked"}
      aria-busy={busy ? true : undefined}
      aria-describedby={describedBy}
      onClick={onStart}
    >
      {words.startWork}
    </button>
  );
}

/**
 * `Next step`: a plain inset group with its eyebrow, the sentence and the
 * lead's one action; the page's one lifted card while your own timer runs.
 */
export function NextStepBlock({
  block,
  action,
}: {
  block: LeadBlock;
  /** `LeadAction` for the block's button; null when it shows none. */
  action: (describedBy: string | undefined) => ReactNode;
}) {
  const headingId = useId();
  const reasonId = useId();
  return (
    <section
      className={`wo-lead${block.lifted ? " lift" : ""}`}
      aria-labelledby={headingId}
    >
      <h2 id={headingId} className="hum-type-meta wo-lead-eyebrow">
        {words.nextStep}
      </h2>
      <p className="wo-lead-sentence">{block.sentence}</p>
      {block.button ? (
        <div className="wo-lead-action">
          {action(block.blockedReason ? reasonId : undefined)}
          {block.blockedReason ? (
            <p id={reasonId} className="wo-lead-reason">
              {block.blockedReason}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/**
 * Says the new step politely when it changes while the record is open, and
 * moves focus once a resumed work order's page shows (`focusAfterResume`).
 */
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
