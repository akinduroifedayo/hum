import { iconSize } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import { copy } from "../shell-model.ts";
import { Icon } from "./Icon.tsx";

/** The toast's one action, such as the ready export's `Download`. */
export interface ToastAction {
  label: string;
  run: () => void;
  /** A work-area result stays at the lower left and pauses on interaction. */
  presentation?: "work-area";
}

export interface ToastMessage {
  id: number;
  text: string;
  /** The person, site and roles this message and its action are for (`siteVisitKey`), when they are private. */
  access?: string;
  /** Something finished (first run's set-up toast): shows the check. */
  done?: boolean;
  /** A cobalt action; the dismiss becomes `×`. */
  action?: ToastAction;
}

/** Withhold the message and its action as soon as another site or role draws. */
export function toastFor(
  message: ToastMessage | null,
  access: string,
): ToastMessage | null {
  return message?.access === undefined || message.access === access
    ? message
    : null;
}

const visibleMs = 4000;
// Long enough to reach the action, as with Undo (10 seconds).
const actionMs = 10000;

const workAreaMs = 8000;

export function Toast({
  message,
  onDone,
}: {
  message: ToastMessage | null;
  onDone: () => void;
}) {
  const workArea = message?.action?.presentation === "work-area";
  return (
    <div
      className={`shell-toast-region${workArea ? " is-work-area" : ""}`}
      role="status"
      aria-live="polite"
    >
      {message ? (
        <ToastCard
          key={message.id}
          message={message}
          workArea={workArea}
          onDone={onDone}
        />
      ) : null}
    </div>
  );
}

function ToastCard({
  message,
  workArea,
  onDone,
}: {
  message: ToastMessage;
  workArea: boolean;
  onDone: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = workArea && (hovered || focused);
  const card = useRef<HTMLDivElement>(null);
  const remainingWorkAreaMs = useRef(workAreaMs);
  useEffect(() => {
    const element = card.current;
    if (!workArea || !element) return;
    const enter = () => setHovered(true);
    const leave = () => setHovered(false);
    element.addEventListener("mouseenter", enter);
    element.addEventListener("mouseleave", leave);
    return () => {
      element.removeEventListener("mouseenter", enter);
      element.removeEventListener("mouseleave", leave);
    };
  }, [workArea]);
  useEffect(() => {
    if (paused) return;
    const startedAt = performance.now();
    const duration = workArea
      ? remainingWorkAreaMs.current
      : message.action
        ? actionMs
        : visibleMs;
    const timer = setTimeout(onDone, duration);
    return () => {
      clearTimeout(timer);
      if (workArea)
        remainingWorkAreaMs.current = Math.max(
          0,
          remainingWorkAreaMs.current - (performance.now() - startedAt),
        );
    };
  }, [message.action, onDone, paused, workArea]);

  return (
    <div ref={card} className="shell-toast" data-theme="dark">
      {message.done ? <Icon id="check-circle" size={16} /> : null}
      <span className="shell-toast-text">{message.text}</span>
      {message.action ? (
        <>
          <button
            type="button"
            className="shell-toast-action"
            onFocus={workArea ? () => setFocused(true) : undefined}
            onBlur={workArea ? () => setFocused(false) : undefined}
            onClick={() => {
              message.action?.run();
              onDone();
            }}
          >
            {message.action.label}
          </button>
          <button
            type="button"
            className="shell-toast-dismiss is-close"
            aria-label={copy.dismiss}
            onFocus={workArea ? () => setFocused(true) : undefined}
            onBlur={workArea ? () => setFocused(false) : undefined}
            onClick={onDone}
          >
            <Icon id="close" size={iconSize.compact} />
          </button>
        </>
      ) : (
        <button type="button" className="shell-toast-dismiss" onClick={onDone}>
          {copy.dismiss}
        </button>
      )}
    </div>
  );
}
