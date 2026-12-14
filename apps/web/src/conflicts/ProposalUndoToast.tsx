import type { FocusEvent } from "react";
import { conflictsCopy } from "../conflicts-copy.ts";
import type { Hold } from "../conflicts-model.ts";
import { Icon } from "../shell/Icon.tsx";

/** Hover and keyboard focus inside the toast each hold its Undo time. */
function holdHandlers(onHold: (hold: Hold, on: boolean) => void) {
  const leaving = (e: FocusEvent<HTMLElement>) =>
    !(
      e.relatedTarget instanceof Node &&
      e.currentTarget.contains(e.relatedTarget)
    );
  return {
    onMouseEnter: () => onHold("hover", true),
    onMouseLeave: () => onHold("hover", false),
    onFocus: () => onHold("focus", true),
    onBlur: (e: FocusEvent<HTMLElement>) => {
      if (leaving(e)) onHold("focus", false);
    },
  };
}

/** `Confirmed 3 changes to WO-1042` + `Undo`, as the Conflict Inbox's own toast. */
export function ProposalUndoToast({
  text,
  onUndo,
  onHold,
}: {
  text: string;
  onUndo: () => void;
  onHold: (hold: Hold, on: boolean) => void;
}) {
  return (
    <div
      className="shell-toast-region inbox-toast-region ap-undo-region"
      role="status"
      aria-live="polite"
    >
      <div className="shell-toast" data-theme="dark" {...holdHandlers(onHold)}>
        <Icon id="check-circle" size={16} />
        <span>{text}</span>
        <button type="button" className="shell-toast-action" onClick={onUndo}>
          {conflictsCopy.undo}
        </button>
      </div>
    </div>
  );
}
