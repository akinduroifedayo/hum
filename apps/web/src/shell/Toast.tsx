import { iconSize } from "@hum/tokens";
import { useEffect } from "react";
import { copy } from "../shell-model.ts";
import { Icon } from "./Icon.tsx";

/** The toast's one action, such as the ready export's `Download`. */
export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastMessage {
  id: number;
  text: string;
  /** Something finished (first run's set-up toast): shows the check. */
  done?: boolean;
  /** A cobalt action; the dismiss becomes `×`. */
  action?: ToastAction;
}

const visibleMs = 4000;
// Long enough to reach the action, as with Undo (10 seconds).
const actionMs = 10000;

export function Toast({
  message,
  onDone,
}: {
  message: ToastMessage | null;
  onDone: () => void;
}) {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onDone, message.action ? actionMs : visibleMs);
    return () => clearTimeout(timer);
  }, [message, onDone]);

  return (
    <div className="shell-toast-region" role="status" aria-live="polite">
      {message ? (
        <div key={message.id} className="shell-toast" data-theme="dark">
          {message.done ? <Icon id="check-circle" size={16} /> : null}
          <span className="shell-toast-text">{message.text}</span>
          {message.action ? (
            <>
              <button
                type="button"
                className="shell-toast-action"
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
                onClick={onDone}
              >
                <Icon id="close" size={iconSize.compact} />
              </button>
            </>
          ) : (
            <button
              type="button"
              className="shell-toast-dismiss"
              onClick={onDone}
            >
              {copy.dismiss}
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}
