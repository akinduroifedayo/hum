import { useEffect } from "react";

export interface ToastMessage {
  id: number;
  text: string;
}

const visibleMs = 4000;

/** One polite message at a time; a new message replaces the last. */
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
        <div key={message.id} className="shell-toast">
          {message.text}
        </div>
      ) : null}
    </div>
  );
}
