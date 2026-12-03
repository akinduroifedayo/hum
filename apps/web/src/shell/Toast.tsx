import { useEffect } from "react";

export interface ToastMessage {
  id: number;
  text: string;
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
          {message.text}
        </div>
      ) : null}
    </div>
  );
}
