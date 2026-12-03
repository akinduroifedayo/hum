import { useEffect } from "react";
import { copy } from "../shell-model.ts";
import { Icon } from "./Icon.tsx";

export interface ToastMessage {
  id: number;
  text: string;
  /** Something finished (first run's set-up toast): shows the check. */
  done?: boolean;
}

const visibleMs = 4000;

export function Toast({
  message,
  onDone,
}: {
  message: ToastMessage | null;
  onDone: () => void;
}) {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onDone, visibleMs);
    return () => clearTimeout(timer);
  }, [message, onDone]);

  return (
    <div className="shell-toast-region" role="status" aria-live="polite">
      {message ? (
        <div key={message.id} className="shell-toast" data-theme="dark">
          {message.done ? <Icon id="check-circle" size={16} /> : null}
          <span>{message.text}</span>
          <button
            type="button"
            className="shell-toast-dismiss"
            onClick={onDone}
          >
            {copy.dismiss}
          </button>
        </div>
      ) : null}
    </div>
  );
}
